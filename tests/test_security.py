"""Each access-control layer, attacked directly."""

import sqlite3
import subprocess
import sys
from types import SimpleNamespace as NS

import pytest

from heist import auth
from heist.budget import Budget, BudgetExceeded
from heist.mcp_server import HeistError, HeistTools, Limits, tools_from_env
from heist.sources import Candidate, Target
from heist.store import AccessDenied, Store, loot_id

TARGETS = [
    Target("lab", "Lab", "kitsu", "feed", ["lab.example"], url="https://lab.example/rss"),
    Target("repo", "Repo", "patch", "github_releases", ["github.com"], repo="o/r"),
]
ITEMS = {
    "lab": [Candidate(f"https://lab.example/{i}", f"Item {i}", None, "s") for i in range(5)],
    "repo": [Candidate("https://github.com/o/r/releases/tag/v1", "v1", None, "s")],
}
A, B = loot_id("https://lab.example/0"), loot_id("https://lab.example/1")
R = loot_id("https://github.com/o/r/releases/tag/v1")


def tools(store, crew, **limits):
    return HeistTools(crew, store, TARGETS, limits=Limits(**limits), fetch=lambda t: list(ITEMS[t.id]),
                      read=lambda url: {"title": "", "description": "", "published": None, "text": "body"})


@pytest.fixture
def store(tmp_path):
    s = Store(tmp_path / "run", tmp_path / "data")
    s.seen.targets |= {"lab", "repo"}  # undated test items: skip first-visit seeding
    return s


def stash(t, lid, score=4):
    return t.stash_loot(lid, "H", "S", ["LLM"], score, "W")


# -- layer: the database refuses writes the actor may not make -----------------------

def test_orchestrator_cannot_touch_loot(store):
    tools(store, "kitsu").case_target("lab")
    with pytest.raises(AccessDenied):
        store.update(A, status="cleared")
    with pytest.raises(AccessDenied):
        store.case("kitsu", "lab", [Candidate("https://lab.example/x", "x")])


def test_scout_cannot_move_another_scouts_loot_even_bypassing_the_tools(store):
    tools(store, "kitsu").case_target("lab")
    patch = store.as_actor("patch", "scout")
    with pytest.raises(AccessDenied):
        patch.update(A, status="stashed", headline="mine now")
    with pytest.raises(AccessDenied):  # nor insert loot in someone else's name
        patch.case("kitsu", "lab", [Candidate("https://lab.example/y", "y")])


def test_scout_cannot_skip_the_fence(store):
    tools(store, "kitsu").case_target("lab")
    with pytest.raises(AccessDenied):
        store.as_actor("kitsu", "scout").update(A, status="cleared")


def test_fence_cannot_rewrite_the_scouts_text_or_clear_unstashed_loot(store):
    k = tools(store, "kitsu")
    k.case_target("lab")
    stash(k, A)
    fence = store.as_actor("moth", "fence")
    with pytest.raises(AccessDenied):
        fence.update(A, status="cleared", headline="rewritten")
    with pytest.raises(AccessDenied):
        fence.update(B, status="cleared")  # B is only cased
    fence.update(A, status="cleared", note="ok")  # the allowed move


def test_fixer_cannot_write_loot_and_nobody_deletes(store):
    k = tools(store, "kitsu")
    k.case_target("lab")
    with pytest.raises(AccessDenied):
        store.as_actor("vega", "fixer").update(A, status="dropped")
    with pytest.raises(AccessDenied):
        store.as_actor("moth", "fence").db.execute("DELETE FROM loot WHERE id=?", (A,))


def test_event_log_is_per_member_and_append_only(store):
    kitsu = store.as_actor("kitsu", "scout")
    kitsu.event("kitsu", "case")
    with pytest.raises(AccessDenied):
        kitsu.event("vega", "publish")  # forging another member's event
    with pytest.raises(AccessDenied):
        store.event("kitsu", "grab")  # the orchestrator only writes enter/exit
    store.event("kitsu", "enter")
    with pytest.raises(AccessDenied):
        kitsu.db.execute("DELETE FROM events")
    with pytest.raises(AccessDenied):
        kitsu.db.execute("UPDATE events SET crew='ghost'")


def test_a_connection_without_an_actor_cannot_write(store):
    raw = sqlite3.connect(store.run_dir / "heist.db")
    with pytest.raises(sqlite3.OperationalError, match="heist_role"):
        raw.execute("INSERT INTO events (t, crew, action, data) VALUES (0, 'x', 'enter', '{}')")


# -- layer: tools check status, ownership and limits ------------------------------------

def test_stash_limit(store):
    k = tools(store, "kitsu", max_stash=2)
    k.case_target("lab")
    stash(k, A)
    stash(k, B)
    with pytest.raises(HeistError, match="stash limit"):
        stash(k, loot_id("https://lab.example/2"))


def test_read_limit_and_read_scope(store):
    k = tools(store, "kitsu", max_reads=1)
    k.case_target("lab")
    tools(store, "patch").case_target("repo")
    k.read_article(A)
    with pytest.raises(HeistError, match="read limit"):
        k.read_article(B)
    with pytest.raises(HeistError, match="not yours"):
        tools(store, "kitsu").read_article(R)  # cased by patch
    with pytest.raises(HeistError, match="not yours"):
        tools(store, "vega").read_article(A)  # the fixer only reads cleared loot


def test_fence_drops_only_stashed_and_duplicates_sanely(store):
    k = tools(store, "kitsu")
    k.case_target("lab")
    stash(k, A)
    stash(k, B)
    fence = tools(store, "moth")
    with pytest.raises(HeistError, match="only stashed"):
        fence.drop_loot(loot_id("https://lab.example/3"), "cased, never stashed")
    with pytest.raises(HeistError, match="itself"):
        fence.mark_duplicate(A, A)
    fence.clear_loot(A)
    with pytest.raises(HeistError, match="only stashed"):
        fence.drop_loot(A, "already cleared")
    fence.mark_duplicate(B, A)
    with pytest.raises(HeistError, match="keep a stashed or cleared"):
        fence.mark_duplicate(A, B)  # B is dropped now


def test_clear_limit_and_brief_limits(store):
    k = tools(store, "kitsu")
    k.case_target("lab")
    ids = [loot_id(f"https://lab.example/{i}") for i in range(3)]
    for lid in ids:
        stash(k, lid)
    fence = tools(store, "moth", max_clear=2)
    fence.clear_loot(ids[0])
    fence.clear_loot(ids[1])
    with pytest.raises(HeistError, match="clear limit"):
        fence.clear_loot(ids[2])
    entry = {"headline": "H", "summary": "S", "why_it_matters": "W", "topic": "LLM"}
    fixer = tools(store, "vega", max_items=1)
    with pytest.raises(HeistError, match="at most 1"):
        fixer.publish_brief("T", ["a"], [{**entry, "loot_id": ids[0]}, {**entry, "loot_id": ids[1]}])
    fixer.publish_brief("T", ["a"], [{**entry, "loot_id": ids[0]}])
    with pytest.raises(HeistError, match="still with the auditor"):  # no new version before the audit
        fixer.publish_brief("T2", ["a"], [{**entry, "loot_id": ids[1]}])


def test_draft_versions_and_audit_rules(store):
    k = tools(store, "kitsu")
    k.case_target("lab")
    stash(k, A)
    stash(k, B)
    fence = tools(store, "moth")
    fence.clear_loot(A)
    fence.clear_loot(B)
    entry = {"headline": "H", "summary": "S", "why_it_matters": "W", "topic": "LLM"}
    fixer, noir = tools(store, "vega", max_drafts=2), tools(store, "noir")
    with pytest.raises(HeistError, match="no draft"):
        noir.approve_draft()
    fixer.publish_brief("T", ["a"], [{**entry, "loot_id": A}])
    with pytest.raises(HeistError, match="not in draft v1"):
        noir.flag_entry(B, "not even in the draft")
    noir.flag_entry(A, "the number is wrong", "say 2M, not 20M")
    with pytest.raises(HeistError, match="has findings"):
        noir.approve_draft()
    fixer.publish_brief("T", ["a"], [{**entry, "loot_id": A}, {**entry, "loot_id": B}])  # v2 answers the finding
    noir.approve_draft("holds up")
    with pytest.raises(HeistError, match="already approved"):
        noir.flag_entry(A, "late")
    with pytest.raises(HeistError, match="2 versions is the limit"):
        fixer.publish_brief("T", ["a"], [{**entry, "loot_id": A}])
    # the database refuses drafts and audits from the wrong actor, and rewrites
    with pytest.raises(AccessDenied):
        store.as_actor("moth", "fence").add_draft("forged", [A])
    with pytest.raises(AccessDenied):
        store.as_actor("vega", "fixer").add_audit(2, "approve")
    with pytest.raises(AccessDenied):
        store.as_actor("noir", "auditor").db.execute("DELETE FROM audits")


def test_search_follow_up_is_limited_and_lands_as_own_loot(store):
    found = [Candidate("https://arxiv.org/abs/2611.1", "Paper", None, "abstract")]
    k = HeistTools("kitsu", store, TARGETS, limits=Limits(max_searches=1), fetch=lambda t: [],
                   search=lambda source, q: list(found))
    assert "Paper" in k.search("arxiv", "the paper behind M-9")
    item = store.get(loot_id("https://arxiv.org/abs/2611.1"))
    assert item["crew"] == "kitsu" and item["target"] == "search-arxiv" and item["status"] == "cased"
    with pytest.raises(HeistError, match="search limit"):
        k.search("hn", "reaction")
    with pytest.raises(HeistError, match="source must be"):
        HeistTools("doc", store, TARGETS, fetch=lambda t: []).search("reddit", "x")


# -- layer: crew tokens ---------------------------------------------------------------------

def test_tokens_bind_run_member_and_role(tmp_path):
    run = tmp_path / "2026-11-29"
    run.mkdir()
    key = auth.create_run_key(run)
    assert (run / auth.KEY_FILE).stat().st_mode & 0o777 == 0o600
    token = auth.issue(key, run.name, "kitsu", "scout")
    auth.verify(run, "kitsu", "scout", token)
    for crew, role, tok in [("vega", "fixer", token), ("kitsu", "fence", token), ("kitsu", "scout", "x" * 64),
                            ("kitsu", "scout", None)]:
        with pytest.raises(auth.BadToken):
            auth.verify(run, crew, role, tok)
    auth.revoke(run)
    with pytest.raises(auth.BadToken, match="no run key"):
        auth.verify(run, "kitsu", "scout", token)


def test_server_refuses_to_start_with_a_bad_token(tmp_path, monkeypatch):
    run = tmp_path / "2026-11-29"
    run.mkdir()
    key = auth.create_run_key(run)
    env = {"HEIST_CREW": "vega", "HEIST_RUN_DIR": str(run), "HEIST_DATA_DIR": str(tmp_path / "data"),
           "HEIST_TOKEN": auth.issue(key, run.name, "kitsu", "scout")}  # a scout's token, claiming the fixer
    for k, v in env.items():
        monkeypatch.setenv(k, v)
    with pytest.raises(auth.BadToken):
        tools_from_env()
    proc = subprocess.run([sys.executable, "-m", "heist.mcp_server"], env={**env, "PATH": "/usr/bin:/bin"},
                          capture_output=True, text=True, timeout=60, stdin=subprocess.DEVNULL)
    assert proc.returncode == 3 and "refused to start" in proc.stderr


# -- layer: token budget -----------------------------------------------------------------------

def test_budget_stops_a_member_after_its_tokens():
    usage = NS(input_tokens=600, output_tokens=100, cache_read_input_tokens=0, cache_creation_input_tokens=0)

    class P:
        id, model, clearance = "p", "m", 3

        def complete(self, *a, **k):
            return NS(usage=usage)

    b = Budget(P(), 1000, who="kitsu")
    b.complete("s", [], [])
    b.complete("s", [], [])  # 700 < 1000: allowed, ends at 1400
    with pytest.raises(BudgetExceeded, match="kitsu used 1400 of its 1000"):
        b.complete("s", [], [])


def test_limits_hold_under_parallel_calls(store):
    import time
    from concurrent.futures import ThreadPoolExecutor

    def slow_read(url):
        time.sleep(0.05)  # the network call happens outside the lock
        return {"title": "", "description": "", "published": None, "text": "body"}

    k = HeistTools("kitsu", store, TARGETS, limits=Limits(max_reads=2), fetch=lambda t: list(ITEMS[t.id]),
                   read=slow_read)
    k.case_target("lab")
    ids = [loot_id(f"https://lab.example/{i}") for i in range(5)] * 2

    def read(lid):
        try:
            k.read_article(lid)
            return True
        except HeistError:
            return False

    with ThreadPoolExecutor(8) as ex:
        ok = list(ex.map(read, ids))
    assert sum(ok) == 2
