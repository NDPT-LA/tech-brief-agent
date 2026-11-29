"""Watch a run live: Server-Sent Events from the run's event log, on localhost.

`heist run --live` starts this next to the job. Every crew member's heist-mcp
process writes events to runs/<day>/heist.db; this server tails that table
(read-only) and streams each new row to the site, which plays it as it comes.

  GET /state              {"running", "day", "events"}
  GET /events?after=N     text/event-stream: `heist` events (the event, as the
                          replay file has it), then one `end` event when the run is over
"""

from __future__ import annotations

import json
import sqlite3
import threading
import time
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path
from typing import Any
from urllib.parse import parse_qs, urlparse

POLL_S = 0.3
PING_S = 15.0


def read_events(db: Path, after: int) -> list[dict[str, Any]]:
    """Events with seq > after, read-only (works while the crew is writing: WAL)."""
    if not db.exists():
        return []
    conn = sqlite3.connect(f"file:{db}?mode=ro", uri=True, timeout=5)
    try:
        rows = conn.execute("SELECT seq, t, crew, action, data FROM events WHERE seq > ? ORDER BY seq",
                            (after,)).fetchall()
    except sqlite3.OperationalError:  # the schema is not there yet
        return []
    finally:
        conn.close()
    return [{"seq": seq, "t": t, "crew": crew, "action": action, **json.loads(data)}
            for seq, t, crew, action, data in rows]


class LiveServer:
    def __init__(self, db: Path, day: str, port: int = 8787, host: str = "127.0.0.1"):
        self.db, self.day = db, day
        self.running = False
        self.t0: float | None = None
        live = self

        class Handler(BaseHTTPRequestHandler):
            def log_message(self, *args: Any) -> None:  # quiet
                pass

            def _head(self, status: int, ctype: str) -> None:
                self.send_response(status)
                self.send_header("Content-Type", ctype)
                self.send_header("Cache-Control", "no-cache")
                self.send_header("Access-Control-Allow-Origin", "*")  # bound to localhost only
                self.end_headers()

            def do_GET(self) -> None:
                url = urlparse(self.path)
                if url.path == "/state":
                    body = json.dumps({"running": live.running, "day": live.day,
                                       "events": len(read_events(live.db, 0))}).encode()
                    self._head(200, "application/json")
                    self.wfile.write(body)
                elif url.path == "/events":
                    after = int((parse_qs(url.query).get("after") or ["0"])[0] or 0)
                    self._head(200, "text/event-stream")
                    live.stream(self.wfile, after)
                else:
                    self._head(404, "text/plain")

        self.httpd = ThreadingHTTPServer((host, port), Handler)
        self.httpd.daemon_threads = True
        self.url = f"http://{host}:{self.httpd.server_address[1]}"
        self._thread = threading.Thread(target=self.httpd.serve_forever, name="live", daemon=True)

    def start(self) -> LiveServer:
        self.running = True
        self._thread.start()
        return self

    def finish(self) -> None:
        self.running = False

    def close(self) -> None:
        self.httpd.shutdown()
        self.httpd.server_close()

    def stream(self, out: Any, after: int) -> None:
        last_ping = time.monotonic()
        try:
            while True:
                events = read_events(self.db, after)
                for e in events:
                    if self.t0 is None:
                        self.t0 = e["t"]
                    payload = {**e, "t": round(e["t"] - self.t0, 2)}
                    out.write(f"event: heist\nid: {e['seq']}\ndata: {json.dumps(payload, ensure_ascii=False)}\n\n"
                              .encode())
                    after = e["seq"]
                if events:
                    out.flush()
                elif not self.running:
                    out.write(f"event: end\ndata: {json.dumps({'day': self.day})}\n\n".encode())
                    out.flush()
                    return
                elif time.monotonic() - last_ping > PING_S:
                    out.write(b": ping\n\n")
                    out.flush()
                    last_ping = time.monotonic()
                time.sleep(POLL_S)
        except (BrokenPipeError, ConnectionResetError):
            return  # the viewer left
