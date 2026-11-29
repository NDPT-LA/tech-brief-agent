from heist.sources import (
    Target,
    parse_article,
    parse_arxiv,
    parse_feed,
    parse_github_releases,
    parse_hf_papers,
    parse_html_index,
)

RSS = """<?xml version="1.0"?><rss version="2.0"><channel><title>Lab</title>
<item><title>New model &amp; API</title><link>https://lab.example/news/new-model</link>
<pubDate>Fri, 27 Nov 2026 10:00:00 GMT</pubDate><description><![CDATA[<p>We release <b>M-2</b>.</p>]]></description></item>
<item><title>No link</title></item>
</channel></rss>"""

ARXIV = """<?xml version="1.0" encoding="UTF-8"?><feed xmlns="http://www.w3.org/2005/Atom">
<entry><id>http://arxiv.org/abs/2611.00001v2</id><link href="http://arxiv.org/abs/2611.00001v2" rel="alternate"/>
<title>Better RAG</title><published>2026-11-26T01:00:00Z</published><summary>We improve retrieval.</summary></entry>
</feed>"""


def test_parse_feed():
    items = parse_feed(RSS)
    assert len(items) == 1
    c = items[0]
    assert c.title == "New model & API"
    assert c.url == "https://lab.example/news/new-model"
    assert c.published == "2026-11-27T10:00:00+00:00"
    assert c.snippet == "We release M-2 ."


def test_parse_arxiv_drops_version_and_uses_https():
    [c] = parse_arxiv(ARXIV)
    assert c.url == "https://arxiv.org/abs/2611.00001"
    assert c.title == "Better RAG"


def test_parse_hf_papers():
    [c] = parse_hf_papers([{"paper": {"id": "2611.1", "title": "T", "summary": "long", "ai_summary": "short",
                                      "submittedOnDailyAt": "2026-11-27T00:00:00.000Z", "upvotes": 9}}])
    assert c.url == "https://huggingface.co/papers/2611.1"
    assert c.snippet == "short"
    assert c.published == "2026-11-27T00:00:00+00:00"
    assert c.extra["upvotes"] == 9


def test_parse_github_releases():
    data = [
        {"name": "v1.2.0", "tag_name": "v1.2.0", "html_url": "https://github.com/o/r/releases/tag/v1.2.0",
         "published_at": "2026-11-27T00:00:00Z", "body": "## Features\n- x", "prerelease": False},
        {"name": "draft", "draft": True, "html_url": "https://github.com/o/r/releases/tag/d"},
        {"name": "r 2.0.0-rc1", "tag_name": "2.0.0-rc1", "html_url": "https://github.com/o/r/releases/tag/rc",
         "published_at": "2026-11-27T00:00:00Z", "body": "", "prerelease": True},
    ]
    items = parse_github_releases(data, "o/r")
    assert [c.title for c in items] == ["o/r v1.2.0", "r 2.0.0-rc1"]
    assert items[1].extra["prerelease"] is True


def test_parse_html_index_keeps_longest_title_and_matches_pattern():
    page = """<a href="/news/big-launch"><img/></a><a href="/news/big-launch">Big <b>launch</b> today</a>
              <a href="/careers/x">Jobs</a><a href="https://other.example/news/y">Y</a>"""
    items = parse_html_index(page, "https://lab.example/news", r"^/news/[a-z0-9-]+$")
    assert [(c.url, c.title) for c in items] == [("https://lab.example/news/big-launch", "Big launch today")]


def test_parse_article_meta():
    page = """<html><head><meta property="og:title" content="Hello &amp; welcome">
    <meta name="description" content="Desc"><meta property="article:published_time" content="2026-11-27T08:00:00Z">
    <script>var x = 1;</script></head><body><nav>menu</nav><article><h1>Hello</h1><p>Body text.</p></article></body></html>"""
    a = parse_article(page)
    assert a["title"] == "Hello & welcome"
    assert a["description"] == "Desc"
    assert a["published"] == "2026-11-27T08:00:00+00:00"
    assert a["text"] == "Hello Body text."


def test_target_allows_subdomains_only_of_listed_domains():
    t = Target("x", "X", "kitsu", "feed", ["openai.com"])
    assert t.allows("https://openai.com/a")
    assert t.allows("https://cdn.openai.com/a")
    assert not t.allows("https://notopenai.com/a")
    assert not t.allows("https://openai.com.evil.example/a")
