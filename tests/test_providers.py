"""Choosing providers: keys, chains, spreading the scouts, pacing."""

import pytest

from heist import failover
from heist.crew import BY_ID
from heist.orchestrator import NoKeys, Settings, chain_for, check_keys, has_key, settings_provider


def settings(**kw):
    providers = {
        "a": {"preset": "gemini", "model": "m-a", "rpm": 6},
        "b": {"type": "openai", "base_url": "https://b.example/v1", "api_key_env": "B_KEY", "model": "m-b"},
        "c": {"type": "anthropic", "model": "m-c"},
        "local": {"preset": "ollama", "model": "m-l"},
    }
    return Settings(providers=providers, roles={"scout": ["a", "b", "c"], "fence": "b", "fixer": "a",
                                                "auditor": ["b", "a"]}, **kw)


@pytest.fixture(autouse=True)
def clean(monkeypatch):
    for k in ("GEMINI_API_KEY", "B_KEY", "ANTHROPIC_API_KEY"):
        monkeypatch.delenv(k, raising=False)
    failover.RPM.clear()
    failover.SPENT.clear()
    yield
    failover.RPM.clear()


def test_has_key_reads_the_right_variable(monkeypatch):
    s = settings()
    assert not has_key(s.providers["a"]) and not has_key(s.providers["c"])
    assert has_key(s.providers["local"])  # local servers need no key
    monkeypatch.setenv("GEMINI_API_KEY", "x")
    monkeypatch.setenv("ANTHROPIC_API_KEY", "x")
    assert has_key(s.providers["a"]) and has_key(s.providers["c"])


def test_scouts_spread_over_the_usable_providers():
    s = settings()
    usable = {"a", "c"}  # b has no key
    starts = [chain_for(s, BY_ID[m], lambda p: p in usable)[0] for m in ("kitsu", "doc", "patch", "ghost")]
    assert starts == ["a", "c", "a", "c"]
    assert chain_for(settings(spread=False), BY_ID["doc"]) == ["a", "b", "c"]


def test_members_override_their_role():
    s = settings(members={"riot": ["c"]})
    assert chain_for(s, BY_ID["riot"]) == ["c"]


def test_factory_skips_providers_without_keys_and_sets_pacing(monkeypatch):
    monkeypatch.setenv("B_KEY", "x")
    s = settings()
    make = settings_provider(s)
    assert failover.RPM == {"a": 6.0}
    assert [p.id for p in make(BY_ID["noir"]).providers] == ["b"]  # a has no key
    with pytest.raises(RuntimeError, match="no provider for vega has an API key"):
        make(BY_ID["vega"])


def test_unknown_provider_or_member_in_config(tmp_path):
    bad = tmp_path / "h.toml"
    bad.write_text('[roles]\nscout = ["nope"]\n')
    with pytest.raises(ValueError, match="undefined provider"):
        Settings.load(bad)
    bad.write_text('[providers.a]\npreset = "gemini"\nmodel = "m"\n'
                   '[roles]\nscout = "a"\nfence = "a"\nfixer = "a"\nauditor = "a"\n[members]\nzed = "a"\n')
    with pytest.raises(ValueError, match="unknown crew member"):
        Settings.load(bad)


def test_throttle_spaces_requests_to_one_provider():
    failover.RPM["p"] = 60.0  # one per second
    slept = []
    failover.throttle("p", slept.append)
    failover.throttle("p", slept.append)
    failover.throttle("q", slept.append)  # unpaced provider: no wait
    assert len(slept) == 1 and 0.9 < slept[0] <= 1.0


def test_fallback_only_providers_stay_at_the_end():
    s = settings()
    s.providers["b"]["fallback_only"] = True
    chains = [chain_for(s, BY_ID[m]) for m in ("kitsu", "doc", "patch")]
    assert chains == [["a", "c", "b"], ["c", "a", "b"], ["a", "c", "b"]]


def test_check_keys_names_what_to_set(monkeypatch, tmp_path):
    s = settings()
    with pytest.raises(NoKeys, match=r"B_KEY.*GEMINI_API_KEY|GEMINI_API_KEY.*B_KEY"):
        check_keys(s)
    monkeypatch.setenv("GEMINI_API_KEY", "x")
    monkeypatch.setenv("B_KEY", "x")
    check_keys(s)  # every member now has a usable provider


def test_run_without_keys_touches_nothing(tmp_path, monkeypatch):
    from heist.orchestrator import run_heist

    s = settings(runs_dir=str(tmp_path / "runs"), site_data_dir=str(tmp_path / "site"))
    with pytest.raises(NoKeys):
        run_heist(s, "2026-11-29")
    assert not (tmp_path / "runs").exists() and not (tmp_path / "site").exists()


def test_only_gemini_providers_sign_foreign_tool_calls(monkeypatch):
    monkeypatch.setenv("GEMINI_API_KEY", "x")
    monkeypatch.setenv("B_KEY", "x")
    [b, a] = settings_provider(settings())(BY_ID["noir"]).providers
    assert (a.id, a.render.__name__) == ("a", "signed") and (b.id, b.render.__name__) == ("b", "render")
