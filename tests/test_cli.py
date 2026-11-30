"""The command line: a day that is already out is not run over."""

import json

import pytest

from heist import cli, orchestrator


@pytest.fixture
def night(tmp_path, monkeypatch):
    runs = []
    monkeypatch.setattr(cli, "load_dotenv", lambda: None)
    monkeypatch.setattr(orchestrator, "check_keys", lambda s: None)
    monkeypatch.setattr(orchestrator, "run_heist", lambda s, day, ignore_seen, **kw: runs.append((day, ignore_seen)))
    config = tmp_path / "heist.toml"
    config.write_text(f'[run]\nsite_data_dir = "{tmp_path}"\n[roles]\nscout = "a"\nfence = "a"\nfixer = "a"\n'
                      'auditor = "a"\n[providers.a]\nmodel = "m"\n')
    (tmp_path / "briefs").mkdir()

    def run(day, *flags, items=None):
        if items is not None:
            (tmp_path / "briefs" / f"{day}.json").write_text(json.dumps({"items": items}))
        assert cli.main(["run", "--config", str(config), "--day", day, *flags]) == 0
        return runs

    return run


def test_a_published_day_is_kept(night, capsys):
    assert night("2026-11-30", items=[{}, {}]) == []
    assert "is out (2 stories)" in capsys.readouterr().out


def test_a_new_day_a_quiet_one_and_an_explicit_redo_run(night):
    assert night("2026-12-01") == [("2026-12-01", False)]
    assert night("2026-12-02", items=[])[1:] == [("2026-12-02", False)]
    assert night("2026-12-03", "--ignore-seen", items=[{}])[2:] == [("2026-12-03", True)]
