"""The whole job end to end, offline: a local HTTP server stands in for the
official site, scripted fake models stand in for Claude, and the tools run in
real heist-mcp processes over stdio through harness's MCP client."""

import http.server
import json
import threading
from datetime import UTC, datetime, timedelta
from email.utils import format_datetime
from types import SimpleNamespace as NS

import pytest
from harness.providers.anthropic import AnthropicConfig, AnthropicProvider
from harness.sensitivity import Level

from heist.orchestrator import Settings, run_heist
from heist.store import loot_id


# -- a scripted stand-in for anthropic.Anthropic().beta.messages -----------------------
def tool_use(i, name, args):
    return NS(type="tool_use", id=f"t{i}", name=f"mcp__heist__{name}", input=args)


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


def test_full_job(tmp_path, site):
    targets = tmp_path / "targets.toml"
    targets.write_text(f'''[[target]]
id = "lab"
label = "Lab"
crew = "kitsu"
kind = "feed"
url = "{site}/rss"
domains = ["127.0.0.1"]
''')
    s = Settings(targets=str(targets), data_dir=str(tmp_path / "data"), runs_dir=str(tmp_path / "runs"),
                 site_data_dir=str(tmp_path / "site"), providers={"fast": {}, "editor": {}})
    m9 = loot_id(f"{site}/news/m9")
    customer = loot_id(f"{site}/news/customer")
    entry = {"loot_id": m9, "headline": "Lab ra mắt M-9", "summary": "M-9 có context 2M token.",
             "why_it_matters": "RAG dài hơn.", "topic": "LLM"}
    scripts = {
        "kitsu": [resp("tool_use", tool_use(1, "list_targets", {})),
                  resp("tool_use", tool_use(2, "case_target", {"target_id": "lab"})),
                  resp("tool_use", tool_use(3, "stash_loot", {
                      "item_id": m9, "headline": "Lab ra mắt M-9", "summary": "Model mới, context 2M.",
                      "topics": ["LLM"], "score": 5, "why": "lớn"})),
                  done("cased 2, stashed 1")],

        "moth": [resp("tool_use", tool_use(1, "verify_loot", {"item_id": m9})),
                 # one turn, several calls: the batching the prompts ask for
                 resp("tool_use", tool_use(2, "clear_loot", {"item_id": m9}),
                      tool_use(3, "drop_loot", {"item_id": customer, "reason": "marketing"})),
                 done("cleared 1")],
        "vega": [resp("tool_use", tool_use(2, "publish_brief", {
                     "title": "M-9 lên sàn", "tldr": ["Lab ra mắt M-9"], "entries": [entry],
                     "fixer_note": "Hàng sạch."})),
                 done("published")],
    }
    from heist.crew import CREW

    for m in CREW:  # scouts without targets in this test just report back
        scripts.setdefault(m.id, [done("no targets")])
    clients = {k: FakeClient(*v) for k, v in scripts.items()}

    def make_provider(member):
        return AnthropicProvider(clients[member.id], AnthropicConfig(), clearance=Level.RESTRICTED)

    brief = run_heist(s, "2026-11-29", make_provider=make_provider)

    # every scripted turn was used: no member stopped early or errored
    assert {k: c.responses for k, c in clients.items()} == {k: [] for k in clients}
    # each member saw only its own role's tools
    tools_of = {k: sorted(t["name"].removeprefix("mcp__heist__") for t in c.requests[0]["tools"])
                for k, c in clients.items()}
    assert tools_of["kitsu"] == ["case_target", "list_targets", "read_article", "stash_loot"]
    assert "publish_brief" not in tools_of["moth"] and tools_of["vega"] == ["list_loot", "publish_brief",
                                                                            "read_article"]

    # the fence and the fixer get their loot inline, in the task: no listing turn
    first_task = {k: str(c.requests[0]["messages"][0]) for k, c in clients.items()}
    assert m9 in first_task["moth"] and m9 in first_task["vega"]
    assert "lab: Lab (feed)" in first_task["kitsu"]

    assert brief.title == "M-9 lên sàn"
    assert [i.url for i in brief.items] == [f"{site}/news/m9"]
    site_dir = tmp_path / "site"
    assert json.loads((site_dir / "briefs" / "latest.json").read_text())["title"] == "M-9 lên sàn"
    assert json.loads((site_dir / "index.json").read_text()) == [
        {"date": "2026-11-29", "title": "M-9 lên sàn", "count": 1}]
    actions = [(e["crew"], e["action"]) for e in json.loads((site_dir / "heists" / "2026-11-29.json").read_text())]
    assert ("kitsu", "grab") in actions and ("moth", "clear") in actions and ("vega", "publish") in actions
    # the fence may only drop stashed loot: dropping an item no scout stashed is refused, and nothing moves
    assert ("moth", "drop") not in actions
    assert "only stashed items can be dropped" in str(clients["moth"].requests[2]["messages"])
    assert actions[-1] == ("vega", "exit")
    crew = {m["id"]: m for m in json.loads((site_dir / "crew.json").read_text())}
    assert crew["kitsu"]["targets"] == [{"id": "lab", "label": "Lab", "kind": "feed", "tier": "official"}]
    assert crew["vega"]["role"] == "fixer" and crew["vega"]["color"].startswith("#")
    seen = json.loads((tmp_path / "data" / "seen.json").read_text())["urls"]
    assert set(seen) == {f"{site}/news/m9", f"{site}/news/customer"}
