"""HeistTools without MCP or network: fetch and read are stubbed."""

import json
from datetime import UTC, datetime, timedelta

import pytest

from heist.mcp_server import MAX_SHOWN, HeistError, HeistTools
from heist.sources import Candidate, Target
from heist.store import Store, loot_id

NOW = datetime.now(UTC)


def iso(hours_ago):
    return (NOW - timedelta(hours=hours_ago)).isoformat(timespec="seconds")


TARGETS = [
    Target("lab", "Lab", "kitsu", "feed", ["lab.example"], url="https://lab.example/rss"),
    Target("idx", "Index", "kitsu", "html_index", ["idx.example"], url="https://idx.example/news", pattern="x"),
    Target("repo", "Repo", "patch", "github_releases", ["github.com"], repo="o/r"),
    Target("nodate", "No dates", "kitsu", "feed", ["nd.example"], url="https://nd.example/rss"),
    Target("trend", "Trending", "riot", "hf_trending", ["huggingface.co"], tier="community"),
]

FEEDS = {
    "lab": [Candidate("https://lab.example/a", "A", iso(2), "snippet a"),
            Candidate("https://lab.example/old", "Old", iso(200)),
            Candidate("https://evil.example/x", "Off-domain", iso(1))],
    "idx": [Candidate("https://idx.example/news/1", "One"), Candidate("https://idx.example/news/2", "Two")],
    "repo": [Candidate("https://github.com/o/r/releases/tag/v2-rc", "rc", iso(1), extra={"prerelease": True})],
    "nodate": [Candidate("https://nd.example/a", "A"), Candidate("https://nd.example/b", "B")],
    "trend": [Candidate("https://huggingface.co/org/m", "org/m (text-generation)")],
}


@pytest.fixture
def store(tmp_path):
    return Store(tmp_path / "run", tmp_path / "data")


def tools(store, crew="kitsu"):
    return HeistTools(crew, store, TARGETS, fetch=lambda t: list(FEEDS[t.id]),
                      read=lambda url: {"title": "T", "description": "", "published": None, "text": "body"})


def test_case_target_filters_old_off_domain_and_only_own_targets(store):
    k = tools(store)
    out = k.case_target("lab")
    assert "https://lab.example/a" not in out  # URLs are not shown, only ids
    data = json.loads(out.split("\n", 1)[1])
    assert [i["title"] for i in data["new_items"]] == ["A"]
    assert "nothing new" in k.case_target("lab")  # already cased this run
    with pytest.raises(HeistError):
        k.case_target("repo")  # patch's target


def test_prereleases_are_skipped(store):
    assert "nothing new" in tools(store, "patch").case_target("repo")


def test_html_index_is_seeded_on_first_visit(store, tmp_path):
    k = tools(store)
    assert "First visit" in k.case_target("idx")
    assert store.list("seeded") and not store.list("cased")
    store.remember("2026-11-29")
    # next run: the seeded links are known, a new one is reported
    store2 = Store(tmp_path / "run2", tmp_path / "data")
    FEEDS["idx"].append(Candidate("https://idx.example/news/3", "Three"))
    try:
        out = tools(store2).case_target("idx")
    finally:
        FEEDS["idx"].pop()
    assert '"Three"' in out and '"One"' not in out


def test_stash_clear_publish_flow(store):
    k = tools(store)
    k.case_target("lab")
    lid = loot_id("https://lab.example/a")
    k.stash_loot(lid, "Lab ra mắt A", "Tóm tắt.", ["LLM"], 4, "quan trọng")
    with pytest.raises(HeistError):
        k.stash_loot(lid, "again", "x", [], 4, "")

    fence = tools(store, "moth")
    assert lid in fence.list_loot("stashed")
    fence.clear_loot(lid)

    fixer = tools(store, "vega")
    with pytest.raises(HeistError):
        fixer.list_loot("stashed")
    entry = {"loot_id": lid, "headline": "H", "summary": "S", "why_it_matters": "W", "topic": "LLM"}
    with pytest.raises(HeistError, match="invalid entries"):
        fixer.publish_brief("T", ["a"], [{**entry, "topic": "Gossip"}])
    fixer.publish_brief("Đêm đầu tiên", ["a", "b"], [entry], "Xong việc.")
    brief = json.loads((store.run_dir / "drafts" / "v1.json").read_text())
    [item] = brief["items"]
    assert item["url"] == "https://lab.example/a"  # from the loot, not from the model
    assert item["source"] == "Lab" and item["crew"] == "kitsu" and item["score"] == 4
    assert item["tier"] == "official"
    actions = [e["action"] for e in store.events()]
    assert actions == ["approach", "case", "grab", "clear", "draft"]


def test_publish_refuses_uncleared_loot(store):
    k = tools(store)
    k.case_target("lab")
    lid = loot_id("https://lab.example/a")
    entry = {"loot_id": lid, "headline": "H", "summary": "S", "why_it_matters": "W", "topic": "LLM"}
    with pytest.raises(HeistError, match="only cleared"):
        tools(store, "vega").publish_brief("T", ["a"], [entry])


def test_fetch_failure_is_reported_not_raised(store):
    def boom(_t):
        raise OSError("down")

    k = HeistTools("kitsu", store, TARGETS, fetch=boom)
    assert "Could not reach Lab" in k.case_target("lab")
    assert store.events()[-1]["action"] == "bust"


def test_remember_skips_unjudged_items_of_unfinished_members(store, tmp_path):
    tools(store).case_target("lab")  # kitsu cases https://lab.example/a, then fails
    store.remember("2026-11-29", unfinished={"kitsu"})
    assert "https://lab.example/a" not in Store(tmp_path / "r2", tmp_path / "data").seen
    store.remember("2026-11-29")
    assert "https://lab.example/a" in Store(tmp_path / "r3", tmp_path / "data").seen


def test_undated_feed_is_seeded_but_trending_is_reported(store):
    assert "First visit" in tools(store).case_target("nodate")
    out = tools(store, "riot").case_target("trend")
    assert '"tier": "community"' in out and "org/m" in out


def test_items_beyond_the_shown_ones_come_back_next_run(store, tmp_path, monkeypatch):
    monkeypatch.setitem(FEEDS, "lab", [Candidate(f"https://lab.example/{i}", f"T{i}", iso(1))
                                       for i in range(MAX_SHOWN + 5)])
    out = tools(store).case_target("lab")
    assert "(5 more not shown" in out
    assert len(store.list("cased")) == MAX_SHOWN
    store.remember("2026-11-29")  # only what was shown
    out = tools(Store(tmp_path / "r2", tmp_path / "data")).case_target("lab")
    assert [i["title"] for i in json.loads(out.split("\n", 1)[1])["new_items"]] == \
        [f"T{i}" for i in range(MAX_SHOWN, MAX_SHOWN + 5)]


def test_only_settled_loot_is_remembered(store, tmp_path):
    k = tools(store)
    k.case_target("lab")  # lab/a is fresh; kitsu finishes
    lid = loot_id("https://lab.example/a")
    k.stash_loot(lid, "H", "S", ["LLM"], 4, "W")
    store.remember("2026-11-29")  # the fence never ran
    assert "https://lab.example/a" not in Store(tmp_path / "r2", tmp_path / "data").seen
    tools(store, "moth").clear_loot(lid)
    store.remember("2026-11-29", published=False)  # cleared, but no brief went out
    assert "https://lab.example/a" not in Store(tmp_path / "r3", tmp_path / "data").seen
    store.remember("2026-11-29", published=True)
    assert "https://lab.example/a" in Store(tmp_path / "r4", tmp_path / "data").seen
