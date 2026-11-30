"""The whole night end to end, offline: a local HTTP server stands in for the
official site, scripted fake models stand in for the LLMs, and the tools run in
real heist-mcp and build-mcp processes over stdio through harness's MCP client."""

import http.server
import json
import threading
from datetime import UTC, datetime, timedelta
from email.utils import format_datetime
from pathlib import Path
from types import SimpleNamespace as NS

import pytest
from harness.providers.anthropic import AnthropicConfig, AnthropicProvider
from harness.sensitivity import Level

from heist.orchestrator import Settings, run_heist
from heist.store import loot_id


# -- a scripted stand-in for anthropic.Anthropic().beta.messages -----------------------
def tool_use(i, name, args, server="heist"):
    return NS(type="tool_use", id=f"t{i}", name=f"mcp__{server}__{name}", input=args)


def post(i, sender, to, text):
    return tool_use(i, "post_message", {"channel": f"inbox-{to}", "sender": sender, "text": text}, "comms")


def read_inbox(i, me, after=0):
    return tool_use(i, "read_messages", {"channel": f"inbox-{me}", "after": after}, "comms")


def resp(stop, *content):
    usage = NS(input_tokens=10, output_tokens=5, cache_read_input_tokens=0, cache_creation_input_tokens=0)
    return NS(stop_reason=stop, content=list(content), usage=usage)


class FakeStream:
    def __init__(self, m):
        self.m = m

    def __enter__(self):
        return self

    def __exit__(self, *a):
        return False

    def __iter__(self):
        return iter(())

    def get_final_message(self):
        return self.m


class FakeClient:
    def __init__(self, *responses):
        self.responses = list(responses)
        self.requests = []

    def create(self, **kw):
        self.requests.append(kw)
        return self.responses.pop(0)

    def stream(self, **kw):
        return FakeStream(self.create(**kw))


def done(text="done"):
    return resp("end_turn", NS(type="text", text=text))


# -- a fake official site --------------------------------------------------------
@pytest.fixture
def site():
    pub = format_datetime(datetime.now(UTC) - timedelta(hours=3), usegmt=True)
    feed = f"""<?xml version="1.0"?><rss version="2.0"><channel><title>Lab</title>
<item><title>Lab releases M-9</title><link>{{base}}/news/m9</link><pubDate>{pub}</pubDate>
<description>A new model with 2M context.</description></item>
<item><title>Customer story</title><link>{{base}}/news/customer</link><pubDate>{pub}</pubDate>
<description>Acme uses us.</description></item></channel></rss>"""

    class H(http.server.BaseHTTPRequestHandler):
        def do_GET(self):
            base = f"http://127.0.0.1:{self.server.server_port}"
            body = feed.replace("{base}", base) if self.path == "/rss" else "<html><article>ok</article></html>"
            self.send_response(200)
            self.send_header("Content-Type", "application/rss+xml" if self.path == "/rss" else "text/html")
            self.end_headers()
            self.wfile.write(body.encode())

        def log_message(self, *a):
            pass

    srv = http.server.ThreadingHTTPServer(("127.0.0.1", 0), H)
    threading.Thread(target=srv.serve_forever, daemon=True).start()
    yield f"http://127.0.0.1:{srv.server_port}"
    srv.shutdown()


BUILD_MCP = Path(__file__).resolve().parents[1] / "vendor" / "build-mcp"
needs_build_mcp = pytest.mark.skipif(not (BUILD_MCP / ".venv" / "bin" / "python").exists(),
                                     reason="build-mcp not synced (uv sync --project vendor/build-mcp)")


def settings(tmp_path, site, messaging):
    targets = tmp_path / "targets.toml"
    targets.write_text(f'''[[target]]
id = "lab"
label = "Lab"
crew = "kitsu"
kind = "feed"
url = "{site}/rss"
domains = ["127.0.0.1"]
''')
    return Settings(targets=str(targets), data_dir=str(tmp_path / "data"), runs_dir=str(tmp_path / "runs"),
                    site_data_dir=str(tmp_path / "site"), providers={"fast": {}, "editor": {}},
                    messaging=messaging, build_mcp_dir=str(BUILD_MCP), parallel=4)


def run_scripted(s, scripts, **kw):
    from heist.crew import CREW

    for m in CREW:  # members without a script just report back
        scripts.setdefault(m.id, [done("nothing to do")])
    clients = {k: FakeClient(*v) for k, v in scripts.items()}

    def make_provider(member):
        return AnthropicProvider(clients[member.id], AnthropicConfig(), clearance=Level.RESTRICTED)

    brief = run_heist(s, "2026-11-29", make_provider=make_provider, **kw)
    # every scripted turn was used: no member stopped early, errored or was woken up for nothing
    assert {k: c.responses for k, c in clients.items()} == {k: [] for k in clients}
    return brief, clients


def entry(lid, summary):
    return {"loot_id": lid, "headline": "Lab ra mắt M-9", "summary": summary, "why_it_matters": "RAG dài hơn.",
            "topic": "LLM"}


def scout_and_fence(site):
    m9, customer = loot_id(f"{site}/news/m9"), loot_id(f"{site}/news/customer")
    return m9, {
        "kitsu": [resp("tool_use", tool_use(1, "case_target", {"target_id": "lab"})),
                  resp("tool_use", tool_use(2, "stash_loot", {
                      "item_id": m9, "headline": "Lab ra mắt M-9", "summary": "Model mới, context 2M.",
                      "topics": ["LLM"], "score": 5, "why": "lớn"})),
                  done("cased 2, stashed 1")],
        "moth": [resp("tool_use", tool_use(1, "verify_loot", {"item_id": m9})),
                 # one turn, several calls; dropping loot nobody stashed is refused
                 resp("tool_use", tool_use(2, "clear_loot", {"item_id": m9}),
                      tool_use(3, "drop_loot", {"item_id": customer, "reason": "marketing"})),
                 done("cleared 1")],
    }


@needs_build_mcp
def test_a_night_with_messages_follow_ups_and_an_audit(tmp_path, site):
    s = settings(tmp_path, site, messaging=True)
    m9, scripts = scout_and_fence(site)
    scripts |= {
        # round 1: first draft, and a follow-up request to DOC in the same turn
        "vega": [resp("tool_use", tool_use(1, "publish_brief", {
                     "title": "M-9 lên sàn", "tldr": ["Lab ra mắt M-9"], "entries": [entry(m9, "Context 20M.")],
                     "fixer_note": "Hàng sạch."}),
                     post(2, "vega", "doc", f"Find the paper behind M-9 [{m9}]")),
                 done("draft v1, asked doc"),
                 # round 2: a new version that answers the finding
                 resp("tool_use", tool_use(3, "publish_brief", {
                     "title": "M-9 lên sàn", "tldr": ["Lab ra mắt M-9"], "entries": [entry(m9, "Context 2M.")],
                     "fixer_note": "Hàng sạch."})),
                 done("draft v2")],
        "noir": [resp("tool_use", tool_use(1, "flag_entry", {"loot_id": m9, "problem": "the source says 2M",
                                                             "suggestion": "Context 2M."})),
                 done("1 finding"),
                 resp("tool_use", tool_use(2, "approve_draft", {"note": "holds up"})),
                 done("approved")],
        # pass 1 (no targets), then round 2: reads its inbox and answers VEGA
        "doc": [done("no targets"),
                resp("tool_use", read_inbox(1, "doc"), post(2, "doc", "vega", "No paper yet; only the blog post."),
                     post(3, "doc", "vega", "No code either.")),  # two messages wait in VEGA's inbox
                done("answered")],
    }
    brief, clients = run_scripted(s, scripts)

    assert brief.title == "M-9 lên sàn" and [i.summary for i in brief.items] == ["Context 2M."]
    assert brief.audit.status == "approved" and brief.audit.version == 2
    assert (brief.stats.rounds, brief.stats.drafts, brief.stats.messages) == (2, 2, 3)

    def tools_of(member, n=0):
        return sorted(t["name"] for t in clients[member].requests[n]["tools"])

    assert tools_of("noir") == ["mcp__comms__post_message", "mcp__comms__read_messages", "mcp__heist__approve_draft",
                                "mcp__heist__flag_entry", "mcp__heist__read_article", "mcp__heist__read_draft"]
    assert "mcp__heist__search" in tools_of("kitsu") and "mcp__heist__publish_brief" not in tools_of("kitsu")
    # what each activation was told: the loot, the draft, the findings, where to read new mail
    task_of = {k: [str(r["messages"][0]) for r in c.requests] for k, c in clients.items()}
    assert m9 in task_of["moth"][0] and m9 in task_of["vega"][0]
    assert "the source says 2M" in task_of["vega"][2] and "Context 20M." in task_of["vega"][2]
    assert "inbox-doc" in task_of["doc"][1] and "after=0)" in task_of["doc"][1]
    assert "Context 20M." in task_of["noir"][0]
    # the conversation is in the replay
    events = json.loads((tmp_path / "site" / "heists" / "2026-11-29.json").read_text())
    msgs = [(e["crew"], e["to"]) for e in events if e["action"] == "message"]
    assert msgs == [("vega", "doc"), ("doc", "vega"), ("doc", "vega")]
    actions = [(e["crew"], e["action"]) for e in events]
    for expected in [("kitsu", "grab"), ("moth", "clear"), ("vega", "draft"), ("noir", "flag"), ("noir", "approve"),
                     ("vega", "publish")]:
        assert expected in actions
    assert ("moth", "drop") not in actions  # the illegal drop was refused
    seen = json.loads((tmp_path / "data" / "seen.json").read_text())["urls"]
    assert set(seen) == {f"{site}/news/m9", f"{site}/news/customer"}
    crew = {m["id"]: m for m in json.loads((tmp_path / "site" / "crew.json").read_text())}
    assert crew["noir"]["role"] == "auditor" and crew["kitsu"]["targets"][0]["id"] == "lab"


def test_a_night_without_messaging_still_drafts_and_audits(tmp_path, site):
    s = settings(tmp_path, site, messaging=False)
    m9, scripts = scout_and_fence(site)
    scripts |= {
        "vega": [resp("tool_use", tool_use(1, "publish_brief", {
                     "title": "M-9", "tldr": ["M-9"], "entries": [entry(m9, "Context 2M.")]})),
                 done("draft v1")],
        "noir": [resp("tool_use", tool_use(1, "flag_entry", {"loot_id": m9, "problem": "unsupported claim"})),
                 done("1 finding"),
                 ],
        # VEGA is woken up for the finding but has no drafts left in this test: see max_drafts below
    }
    s.max_drafts = 1
    brief, clients = run_scripted(s, scripts)
    # the auditor's veto: the flagged entry stays off the board
    assert brief.items == [] and brief.audit.status == "flagged" and brief.title == "Đêm yên ắng"
    assert brief.audit.findings[0].problem == "unsupported claim"
    assert not any("comms" in t["name"] for t in clients["kitsu"].requests[0]["tools"])


def test_ignore_seen_reports_again_but_keeps_the_memory(tmp_path, site):
    s = settings(tmp_path, site, messaging=False)
    old = {"https://elsewhere.example/old": "2026-11-20", f"{site}/news/m9": "2026-11-20"}
    seen = tmp_path / "data" / "seen.json"
    seen.parent.mkdir()
    seen.write_text(json.dumps({"seeded_targets": ["idx"], "urls": old}))
    m9, scripts = scout_and_fence(site)
    scripts["vega"] = [resp("tool_use", tool_use(1, "publish_brief", {
                           "title": "M-9", "tldr": ["M-9"], "entries": [entry(m9, "Context 2M.")]})),
                       done("draft v1")]
    s.max_drafts = 1
    brief, _ = run_scripted(s, scripts, ignore_seen=True)
    assert [i.url for i in brief.items] == [f"{site}/news/m9"]  # reported again
    after = json.loads(seen.read_text())
    assert old.items() <= after["urls"].items() and after["seeded_targets"] == ["idx"]


def test_the_fence_is_not_woken_again_for_loot_it_left_undecided(tmp_path, site):
    s = settings(tmp_path, site, messaging=False)
    m9, customer = loot_id(f"{site}/news/m9"), loot_id(f"{site}/news/customer")

    def stash(n, lid):
        return tool_use(n, "stash_loot", {"item_id": lid, "headline": "h", "summary": "s", "topics": ["LLM"],
                                          "score": 4, "why": "w"})

    scripts = {
        "kitsu": [resp("tool_use", tool_use(1, "case_target", {"target_id": "lab"})),
                  resp("tool_use", stash(2, m9), stash(3, customer)), done("stashed 2")],
        "moth": [resp("tool_use", tool_use(1, "clear_loot", {"item_id": m9})), done("cleared 1")],  # and no word on the other
        "vega": [resp("tool_use", tool_use(1, "publish_brief", {"title": "M-9", "tldr": ["M-9"],
                                                                "entries": [entry(m9, "Context 2M.")]})),
                 done("draft v1")],
        "noir": [resp("tool_use", tool_use(1, "approve_draft", {"note": "ok"})), done("approved")],
    }
    brief, clients = run_scripted(s, scripts)
    assert brief.stats.rounds == 1 and [i.url for i in brief.items] == [f"{site}/news/m9"]
    assert "room for 18 more" in str(clients["moth"].requests[0]["messages"][0])
    # undecided is not settled: it comes back tomorrow
    assert set(json.loads((tmp_path / "data" / "seen.json").read_text())["urls"]) == {f"{site}/news/m9"}


@needs_build_mcp
def test_an_unreadable_inbox_does_not_sink_the_night(tmp_path, site, monkeypatch, capsys):
    from heist.comms import Comms

    def broken(self, member_id, after=0):
        raise ValueError("not JSON")

    monkeypatch.setattr(Comms, "read", broken)
    m9, scripts = scout_and_fence(site)
    scripts["vega"] = [resp("tool_use", tool_use(1, "publish_brief", {"title": "M-9", "tldr": ["M-9"],
                                                                      "entries": [entry(m9, "Context 2M.")]})),
                       done("draft v1")]
    scripts["noir"] = [resp("tool_use", tool_use(1, "approve_draft", {"note": "ok"})), done("approved")]
    brief, _ = run_scripted(settings(tmp_path, site, messaging=True), scripts)
    assert brief.audit.status == "approved" and len(brief.items) == 1
    assert "could not read inbox-vega: ValueError: not JSON" in capsys.readouterr().out
