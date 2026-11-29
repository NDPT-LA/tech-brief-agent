"""Fetchers: plain code that turns an official source into candidate items.

No LLM here. Every fetcher returns `Candidate`s with the link exactly as the
source published it, so nothing downstream can invent a URL.
"""

from __future__ import annotations

import html
import os
import re
import ssl
import tomllib
from dataclasses import dataclass, field
from datetime import UTC, datetime
from pathlib import Path
from typing import Any
from urllib.parse import quote, urljoin, urlparse

import feedparser
import httpx
import truststore

USER_AGENT = "tech-brief-agent/0.1 (+https://github.com/NDPT-LA/tech-brief-agent)"
TIMEOUT = 20.0


@dataclass
class Target:
    id: str
    label: str
    crew: str
    kind: str
    domains: list[str]
    url: str | None = None
    query: str | None = None
    repo: str | None = None
    pattern: str | None = None

    def allows(self, url: str) -> bool:
        host = (urlparse(url).hostname or "").lower()
        return any(host == d or host.endswith("." + d) for d in self.domains)


@dataclass
class Candidate:
    url: str
    title: str
    published: str | None = None  # ISO 8601 (UTC) or None when the source has no dates
    snippet: str = ""
    extra: dict[str, Any] = field(default_factory=dict)


def load_targets(path: str | Path = "targets.toml") -> list[Target]:
    data = tomllib.loads(Path(path).read_text(encoding="utf-8"))
    targets = [Target(**t) for t in data.get("target", [])]
    ids = [t.id for t in targets]
    dup = {i for i in ids if ids.count(i) > 1}
    if dup:
        raise ValueError(f"duplicate target id(s): {sorted(dup)}")
    return targets


# -- helpers -----------------------------------------------------------------

_TAG = re.compile(r"<[^>]+>")
_WS = re.compile(r"\s+")


def clean_text(s: str | None, limit: int | None = None) -> str:
    text = _WS.sub(" ", html.unescape(_TAG.sub(" ", s or ""))).strip()
    if limit and len(text) > limit:
        text = text[: limit - 1].rstrip() + "…"
    return text


def _iso(struct_or_str: Any) -> str | None:
    if not struct_or_str:
        return None
    if isinstance(struct_or_str, str):
        try:
            dt = datetime.fromisoformat(struct_or_str.replace("Z", "+00:00"))
        except ValueError:
            return None
    else:  # time.struct_time from feedparser (always UTC)
        dt = datetime(*struct_or_str[:6], tzinfo=UTC)
    if dt.tzinfo is None:
        dt = dt.replace(tzinfo=UTC)
    return dt.astimezone(UTC).isoformat(timespec="seconds")


# The OS trust store: works behind TLS-inspecting proxies and on CI alike.
_SSL = truststore.SSLContext(ssl.PROTOCOL_TLS_CLIENT)


def _client() -> httpx.Client:
    headers = {"User-Agent": USER_AGENT}
    return httpx.Client(headers=headers, timeout=TIMEOUT, follow_redirects=True, verify=_SSL)


def _get(url: str, headers: dict[str, str] | None = None) -> httpx.Response:
    with _client() as c:
        r = c.get(url, headers=headers or {})
        r.raise_for_status()
        return r


# -- parsers (pure: text in, candidates out; tested offline) -------------------


def parse_feed(text: str | bytes) -> list[Candidate]:
    feed = feedparser.parse(text)
    out = []
    for e in feed.entries:
        link = e.get("link")
        if not link:
            continue
        published = _iso(e.get("published_parsed") or e.get("updated_parsed"))
        summary = e.get("summary") or (e.get("content") or [{}])[0].get("value", "")
        out.append(Candidate(link, clean_text(e.get("title"), 200), published, clean_text(summary, 600)))
    return out


def parse_arxiv(text: str | bytes) -> list[Candidate]:
    out = []
    for c in parse_feed(text):
        # arXiv links /abs/<id>v<n>; drop the version so a revision is not a new item
        c.url = re.sub(r"v\d+$", "", c.url.replace("http://", "https://"))
        out.append(c)
    return out


def parse_hf_papers(data: list[dict[str, Any]]) -> list[Candidate]:
    out = []
    for e in data:
        p = e.get("paper") or {}
        pid = p.get("id")
        if not pid:
            continue
        snippet = p.get("ai_summary") or p.get("summary") or ""
        out.append(Candidate(
            f"https://huggingface.co/papers/{pid}",
            clean_text(p.get("title") or e.get("title"), 200),
            _iso(p.get("submittedOnDailyAt") or e.get("publishedAt") or p.get("publishedAt")),
            clean_text(snippet, 600),
            {"upvotes": p.get("upvotes", 0), "arxiv": f"https://arxiv.org/abs/{pid}"},
        ))
    return out


def parse_github_releases(data: list[dict[str, Any]], repo: str) -> list[Candidate]:
    out = []
    for r in data:
        if r.get("draft"):
            continue
        name = r.get("name") or r.get("tag_name") or ""
        title = f"{repo} {name}".strip() if repo.split("/")[-1].lower() not in name.lower() else name
        out.append(Candidate(
            r["html_url"],
            clean_text(title, 200),
            _iso(r.get("published_at") or r.get("created_at")),
            clean_text(r.get("body"), 1200),
            {"prerelease": bool(r.get("prerelease")), "tag": r.get("tag_name")},
        ))
    return out


_ANCHOR = re.compile(r"<a\b[^>]*?href=\"([^\"#?]+)[^\"]*\"[^>]*>(.*?)</a>", re.S | re.I)


def parse_html_index(text: str, base_url: str, pattern: str) -> list[Candidate]:
    rx = re.compile(pattern)
    seen: dict[str, Candidate] = {}
    for href, inner in _ANCHOR.findall(text):
        if not rx.search(href):
            continue
        url = urljoin(base_url, href).rstrip("/")
        title = clean_text(inner, 200)
        prev = seen.get(url)
        if prev is None or (len(title) > len(prev.title)):  # cards often link twice: image, then title
            seen[url] = Candidate(url, title or url.rsplit("/", 1)[-1].replace("-", " "))
    return list(seen.values())


# -- fetch ---------------------------------------------------------------------


def fetch(target: Target, max_items: int = 30) -> list[Candidate]:
    """Fetch a target's newest items (network)."""
    if target.kind == "feed":
        assert target.url, f"{target.id}: feed needs url"
        items = parse_feed(_get(target.url).content)
    elif target.kind == "arxiv":
        assert target.query, f"{target.id}: arxiv needs query"
        url = ("https://export.arxiv.org/api/query?search_query=" + quote(target.query)
               + f"&sortBy=submittedDate&sortOrder=descending&max_results={max_items}")
        items = parse_arxiv(_get(url).content)
    elif target.kind == "hf_papers":
        items = parse_hf_papers(_get("https://huggingface.co/api/daily_papers").json())
        items.sort(key=lambda c: int(c.extra.get("upvotes") or 0), reverse=True)
    elif target.kind == "github_releases":
        assert target.repo, f"{target.id}: github_releases needs repo"
        headers = {"Accept": "application/vnd.github+json"}
        token = os.environ.get("GITHUB_TOKEN") or os.environ.get("GH_TOKEN")
        if token:
            headers["Authorization"] = f"Bearer {token}"
        url = f"https://api.github.com/repos/{target.repo}/releases?per_page={min(max_items, 30)}"
        items = parse_github_releases(_get(url, headers).json(), target.repo)
    elif target.kind == "html_index":
        assert target.url and target.pattern, f"{target.id}: html_index needs url and pattern"
        items = parse_html_index(_get(target.url).text, target.url, target.pattern)
    else:
        raise ValueError(f"{target.id}: unknown kind {target.kind!r}")
    return items[:max_items] if target.kind != "html_index" else items


# -- article reader --------------------------------------------------------------

_META = re.compile(r"<meta\b[^>]*>", re.I)
_ATTR = re.compile(r"([a-zA-Z_:-]+)\s*=\s*(\"[^\"]*\"|'[^']*')")
_DROP = re.compile(r"<(script|style|noscript|svg|nav|footer|header)\b.*?</\1>", re.S | re.I)
_TIME = re.compile(r"<time\b[^>]*datetime=\"([^\"]+)\"", re.I)


def parse_article(text: str, limit: int = 4000) -> dict[str, Any]:
    meta: dict[str, str] = {}
    for tag in _META.findall(text):
        attrs = {k.lower(): v[1:-1] for k, v in _ATTR.findall(tag)}
        key = attrs.get("property") or attrs.get("name") or attrs.get("itemprop")
        if key and "content" in attrs and key.lower() not in meta:
            meta[key.lower()] = html.unescape(attrs["content"])
    published = (meta.get("article:published_time") or meta.get("datepublished")
                 or meta.get("citation_date") or meta.get("date"))
    if not published:
        m = _TIME.search(text)
        published = m.group(1) if m else None
    body = text
    m = re.search(r"<(article|main)\b.*?</\1>", text, re.S | re.I)
    if m:
        body = m.group(0)
    return {
        "title": clean_text(meta.get("og:title") or meta.get("twitter:title") or meta.get("citation_title")),
        "description": clean_text(meta.get("og:description") or meta.get("description"), 500),
        "published": _iso(published) or published,
        "text": clean_text(_DROP.sub(" ", body), limit),
    }


def read_article(url: str, limit: int = 4000) -> dict[str, Any]:
    r = _get(url)
    if "html" not in r.headers.get("content-type", "html"):
        return {"title": "", "description": "", "published": None, "text": clean_text(r.text, limit)}
    return parse_article(r.text, limit)
