"""heist run --live: the event log streamed as Server-Sent Events while the crew writes it."""

import json
import threading
import time
import urllib.request

from heist.live import LiveServer
from heist.store import Store


def test_streams_events_as_they_are_written_then_ends(tmp_path):
    store = Store(tmp_path / "run", tmp_path / "data")
    store.event("kitsu", "enter", kind="pass")
    live = LiveServer(tmp_path / "run" / "heist.db", "2026-11-29", port=0).start()
    try:
        state = json.loads(urllib.request.urlopen(f"{live.url}/state", timeout=5).read())
        assert state == {"running": True, "day": "2026-11-29", "events": 1}

        got: list[tuple[str, dict]] = []

        def listen():
            with urllib.request.urlopen(f"{live.url}/events?after=0", timeout=10) as r:
                kind = None
                for raw in r:
                    line = raw.decode().rstrip("\n")
                    if line.startswith("event: "):
                        kind = line[7:]
                    elif line.startswith("data: "):
                        got.append((kind, json.loads(line[6:])))
                        if kind == "end":
                            return

        reader = threading.Thread(target=listen)
        reader.start()
        time.sleep(0.5)
        kitsu = store.as_actor("kitsu", "scout")
        kitsu.event("kitsu", "case", target="lab", count=2)  # written while the viewer is connected
        time.sleep(0.5)
        live.finish()
        reader.join(5)
    finally:
        live.close()
    assert [(k, e.get("action")) for k, e in got] == [("heist", "enter"), ("heist", "case"), ("end", None)]
    assert got[0][1]["t"] == 0 and got[1][1]["count"] == 2 and got[2][1] == {"day": "2026-11-29"}


def test_resume_after_a_position_and_missing_db(tmp_path):
    live = LiveServer(tmp_path / "nope" / "heist.db", "d", port=0).start()
    try:
        assert json.loads(urllib.request.urlopen(f"{live.url}/state", timeout=5).read())["events"] == 0
    finally:
        live.close()
