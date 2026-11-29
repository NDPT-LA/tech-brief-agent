"""State of one heist (a run) and what the crew remembers across runs.

- run_dir/heist.db   SQLite: the loot of this run and the event log. Several
                     MCP server processes (one per crew member) share it.
- data_dir/seen.json URLs already cased on earlier runs, and which index-page
                     targets were seeded. Only the orchestrator writes it.
"""

from __future__ import annotations

import hashlib
import json
import sqlite3
import threading
import time
from collections.abc import Iterable
from datetime import UTC, datetime, timedelta
from pathlib import Path
from typing import Any

from heist.sources import Candidate

# Loot status: cased (seen by a scout) -> stashed (scout wants it in the brief)
#   -> cleared (fence verified it) | dropped (fence or scout threw it away).
# seeded: memorised on a target's first run, never reported.
STATUSES = ("seeded", "cased", "stashed", "cleared", "dropped")

SCHEMA = """
CREATE TABLE IF NOT EXISTS loot (
    id TEXT PRIMARY KEY,
    url TEXT UNIQUE NOT NULL,
    target TEXT NOT NULL,
    crew TEXT NOT NULL,
    title TEXT NOT NULL,
    published TEXT,
    snippet TEXT NOT NULL DEFAULT '',
    status TEXT NOT NULL,
    headline TEXT,
    summary TEXT,
    topics TEXT,
    score INTEGER,
    why TEXT,
    note TEXT,
    dup_of TEXT,
    updated REAL NOT NULL
);
CREATE TABLE IF NOT EXISTS events (
    seq INTEGER PRIMARY KEY AUTOINCREMENT,
    t REAL NOT NULL,
    crew TEXT NOT NULL,
    action TEXT NOT NULL,
    data TEXT NOT NULL
);
CREATE TABLE IF NOT EXISTS seeded (target TEXT PRIMARY KEY);
"""


class _Locked:
    """`execute`/`executescript` on a shared connection, one thread at a time."""

    def __init__(self, conn: sqlite3.Connection, lock: threading.RLock):
        self.conn, self.lock = conn, lock

    def execute(self, sql: str, params: Iterable[Any] = ()) -> _Rows:
        with self.lock:
            cur = self.conn.execute(sql, tuple(params))
            return _Rows(cur.fetchall(), cur.rowcount)

    def executescript(self, sql: str) -> None:
        with self.lock:
            self.conn.executescript(sql)


class _Rows:
    def __init__(self, rows: list[sqlite3.Row], rowcount: int):
        self.rows, self.rowcount = rows, rowcount

    def fetchall(self) -> list[sqlite3.Row]:
        return self.rows

    def fetchone(self) -> sqlite3.Row | None:
        return self.rows[0] if self.rows else None

    def __iter__(self):
        return iter(self.rows)


def loot_id(url: str) -> str:
    return hashlib.sha1(url.encode()).hexdigest()[:10]


class Seen:
    """URLs the crew has already cased, with the date first seen."""

    def __init__(self, path: Path, keep_days: int = 120):
        self.path = path
        self.keep_days = keep_days
        data = json.loads(path.read_text(encoding="utf-8")) if path.exists() else {}
        self.urls: dict[str, str] = data.get("urls", {})
        self.targets: set[str] = set(data.get("seeded_targets", []))

    def __contains__(self, url: str) -> bool:
        return url in self.urls

    def add(self, urls: Iterable[str], day: str) -> None:
        for u in urls:
            self.urls.setdefault(u, day)

    def save(self, today: str) -> None:
        cutoff = (datetime.fromisoformat(today) - timedelta(days=self.keep_days)).date().isoformat()
        self.urls = {u: d for u, d in self.urls.items() if d >= cutoff}
        self.path.parent.mkdir(parents=True, exist_ok=True)
        body = {"seeded_targets": sorted(self.targets), "urls": dict(sorted(self.urls.items()))}
        self.path.write_text(json.dumps(body, indent=1, ensure_ascii=False) + "\n", encoding="utf-8")


class Store:
    def __init__(self, run_dir: str | Path, data_dir: str | Path):
        self.run_dir = Path(run_dir)
        self.run_dir.mkdir(parents=True, exist_ok=True)
        self.seen = Seen(Path(data_dir) / "seen.json")
        # MCP servers run sync tools on worker threads: one connection, serialised by a lock.
        self._lock = threading.RLock()
        self._conn = sqlite3.connect(self.run_dir / "heist.db", timeout=30, isolation_level=None,
                                     check_same_thread=False)
        self._conn.row_factory = sqlite3.Row
        self.db = _Locked(self._conn, self._lock)
        self.db.execute("PRAGMA journal_mode=WAL")
        self.db.executescript(SCHEMA)

    # -- events ------------------------------------------------------------------
    def event(self, crew: str, action: str, **data: Any) -> None:
        self.db.execute("INSERT INTO events (t, crew, action, data) VALUES (?, ?, ?, ?)",
                        (time.time(), crew, action, json.dumps(data, ensure_ascii=False)))

    def events(self) -> list[dict[str, Any]]:
        rows = self.db.execute("SELECT * FROM events ORDER BY seq").fetchall()
        return [{"seq": r["seq"], "t": r["t"], "crew": r["crew"], "action": r["action"], **json.loads(r["data"])}
                for r in rows]

    # -- casing --------------------------------------------------------------------
    def is_seeded(self, target: str) -> bool:
        if target in self.seen.targets:
            return True
        return self.db.execute("SELECT 1 FROM seeded WHERE target=?", (target,)).fetchone() is not None

    def case(self, crew: str, target: str, candidates: list[Candidate], *, seed: bool = False) -> list[dict]:
        """Record candidates the crew has not seen before; return the new ones."""
        new = []
        now = time.time()
        for c in candidates:
            if c.url in self.seen:
                continue
            lid = loot_id(c.url)
            cur = self.db.execute(
                "INSERT OR IGNORE INTO loot (id, url, target, crew, title, published, snippet, status, updated) "
                "VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)",
                (lid, c.url, target, crew, c.title, c.published, c.snippet, "seeded" if seed else "cased", now))
            if cur.rowcount:
                new.append(self.get(lid))
        if seed:
            self.db.execute("INSERT OR IGNORE INTO seeded (target) VALUES (?)", (target,))
        return new

    # -- loot ------------------------------------------------------------------------
    def get(self, lid: str) -> dict[str, Any]:
        row = self.db.execute("SELECT * FROM loot WHERE id=?", (lid,)).fetchone()
        if row is None:
            raise KeyError(lid)
        d = dict(row)
        d["topics"] = json.loads(d["topics"]) if d["topics"] else []
        return d

    def list(self, *statuses: str) -> list[dict[str, Any]]:
        q = "SELECT id FROM loot"
        if statuses:
            q += f" WHERE status IN ({','.join('?' * len(statuses))})"
        rows = self.db.execute(q + " ORDER BY COALESCE(score, 0) DESC, published DESC", statuses).fetchall()
        return [self.get(r["id"]) for r in rows]

    def update(self, lid: str, **fields: Any) -> dict[str, Any]:
        self.get(lid)  # KeyError if unknown
        if "status" in fields and fields["status"] not in STATUSES:
            raise ValueError(f"bad status {fields['status']!r}")
        if "topics" in fields:
            fields["topics"] = json.dumps(fields["topics"], ensure_ascii=False)
        fields["updated"] = time.time()
        cols = ", ".join(f"{k}=?" for k in fields)
        self.db.execute(f"UPDATE loot SET {cols} WHERE id=?", (*fields.values(), lid))
        return self.get(lid)

    # -- end of run --------------------------------------------------------------------
    def remember(self, day: str, unfinished: Iterable[str] = ()) -> None:
        """Mark what the crew handled this run as seen, so tomorrow's run skips it.

        Items still `cased` by a member that did not finish (an error, a quota,
        the turn limit) were never judged: they stay unseen and come back next run.
        """
        skip = set(unfinished)
        rows = self.db.execute("SELECT url, status, crew FROM loot")
        urls = [r["url"] for r in rows if not (r["status"] == "cased" and r["crew"] in skip)]
        self.seen.add(urls, day)
        self.seen.targets |= {r["target"] for r in self.db.execute("SELECT target FROM seeded")}
        self.seen.save(day)


def today_utc() -> str:
    return datetime.now(UTC).date().isoformat()
