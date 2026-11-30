"""State of one heist (a run) and what the crew remembers across runs.

- run_dir/heist.db   SQLite: the loot of this run and the event log. Several
                     MCP server processes (one per crew member) share it.
- data_dir/seen.json URLs already cased on earlier runs, and which index-page
                     targets were seeded. Only the orchestrator writes it.

Access control lives in the database too, not only in the tools: every
connection is opened as an actor (a crew member and its role, or the
orchestrator), and triggers refuse any write that actor may not make. A bug
in a tool cannot move loot it does not own or skip a step of the pipeline.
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
CREATE TABLE IF NOT EXISTS drafts (
    version INTEGER PRIMARY KEY,
    t REAL NOT NULL,
    crew TEXT NOT NULL,
    title TEXT NOT NULL,
    items TEXT NOT NULL,          -- JSON list of loot ids
    cleared_seen INTEGER NOT NULL -- cleared loot when it was written (new loot triggers a revision)
);
CREATE TABLE IF NOT EXISTS audits (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    t REAL NOT NULL,
    crew TEXT NOT NULL,
    version INTEGER NOT NULL,
    verdict TEXT NOT NULL CHECK (verdict IN ('flag', 'approve')),
    loot_id TEXT,
    problem TEXT,
    suggestion TEXT
);

-- Guards. heist_actor() and heist_role() are defined per connection (Store);
-- a connection without them cannot write at all.
CREATE TRIGGER IF NOT EXISTS loot_insert_guard BEFORE INSERT ON loot
WHEN NOT (heist_role() = 'scout' AND NEW.crew = heist_actor() AND NEW.status IN ('cased', 'seeded'))
BEGIN SELECT RAISE(ABORT, 'access denied: only a scout adds loot, as itself, cased or seeded'); END;

CREATE TRIGGER IF NOT EXISTS loot_update_guard BEFORE UPDATE ON loot
WHEN NEW.id IS NOT OLD.id OR NEW.url IS NOT OLD.url OR NEW.target IS NOT OLD.target OR NEW.crew IS NOT OLD.crew
  OR NEW.title IS NOT OLD.title OR NEW.published IS NOT OLD.published OR NEW.snippet IS NOT OLD.snippet
  OR NOT (
    (heist_role() = 'scout' AND OLD.crew = heist_actor() AND OLD.status = 'cased' AND NEW.status = 'stashed')
    OR (heist_role() = 'fence' AND OLD.status = 'stashed' AND NEW.status IN ('cleared', 'dropped')
        AND NEW.headline IS OLD.headline AND NEW.summary IS OLD.summary AND NEW.topics IS OLD.topics
        AND NEW.score IS OLD.score AND NEW.why IS OLD.why))
BEGIN SELECT RAISE(ABORT, 'access denied: this change to the loot is not allowed for this role'); END;

CREATE TRIGGER IF NOT EXISTS loot_delete_guard BEFORE DELETE ON loot
BEGIN SELECT RAISE(ABORT, 'access denied: loot is never deleted'); END;

CREATE TRIGGER IF NOT EXISTS seeded_guard BEFORE INSERT ON seeded
WHEN heist_role() != 'scout'
BEGIN SELECT RAISE(ABORT, 'access denied: only scouts seed targets'); END;

CREATE TRIGGER IF NOT EXISTS drafts_insert_guard BEFORE INSERT ON drafts
WHEN NOT (heist_role() = 'fixer' AND NEW.crew = heist_actor())
BEGIN SELECT RAISE(ABORT, 'access denied: only the fixer writes drafts'); END;

CREATE TRIGGER IF NOT EXISTS drafts_change_guard BEFORE UPDATE ON drafts
BEGIN SELECT RAISE(ABORT, 'access denied: drafts are never rewritten; publish a new version'); END;

CREATE TRIGGER IF NOT EXISTS drafts_delete_guard BEFORE DELETE ON drafts
BEGIN SELECT RAISE(ABORT, 'access denied: drafts are never deleted'); END;

CREATE TRIGGER IF NOT EXISTS audits_insert_guard BEFORE INSERT ON audits
WHEN NOT (heist_role() = 'auditor' AND NEW.crew = heist_actor())
BEGIN SELECT RAISE(ABORT, 'access denied: only the auditor writes audits'); END;

CREATE TRIGGER IF NOT EXISTS audits_change_guard BEFORE UPDATE ON audits
BEGIN SELECT RAISE(ABORT, 'access denied: audits are append-only'); END;

CREATE TRIGGER IF NOT EXISTS audits_delete_guard BEFORE DELETE ON audits
BEGIN SELECT RAISE(ABORT, 'access denied: audits are append-only'); END;

CREATE TRIGGER IF NOT EXISTS events_insert_guard BEFORE INSERT ON events
WHEN NOT ((heist_role() = 'orchestrator' AND NEW.action IN ('enter', 'exit', 'message', 'publish'))
          OR (heist_role() != 'orchestrator' AND NEW.crew = heist_actor()))
BEGIN SELECT RAISE(ABORT, 'access denied: a crew member writes only its own events'); END;

CREATE TRIGGER IF NOT EXISTS events_update_guard BEFORE UPDATE ON events
BEGIN SELECT RAISE(ABORT, 'access denied: the event log is append-only'); END;

CREATE TRIGGER IF NOT EXISTS events_delete_guard BEFORE DELETE ON events
BEGIN SELECT RAISE(ABORT, 'access denied: the event log is append-only'); END;
"""

ROLES = ("scout", "fence", "fixer", "auditor", "orchestrator")


class AccessDenied(Exception):
    """A write the database refused for this actor."""


class _Locked:
    """`execute`/`executescript` on a shared connection, one thread at a time."""

    def __init__(self, conn: sqlite3.Connection, lock: threading.RLock):
        self.conn, self.lock = conn, lock

    def execute(self, sql: str, params: Iterable[Any] = ()) -> _Rows:
        with self.lock:
            try:
                cur = self.conn.execute(sql, tuple(params))
            except sqlite3.DatabaseError as exc:
                if "access denied" in str(exc):
                    raise AccessDenied(str(exc)) from None
                raise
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
    def __init__(self, run_dir: str | Path, data_dir: str | Path, *, actor: str = "orchestrator",
                 role: str = "orchestrator", seen: Seen | None = None):
        if role not in ROLES:
            raise ValueError(f"unknown role {role!r}")
        self.run_dir = Path(run_dir)
        self.data_dir = Path(data_dir)
        self.run_dir.mkdir(parents=True, exist_ok=True)
        self.actor, self.role = actor, role
        self.seen = seen or Seen(self.data_dir / "seen.json")
        # MCP servers run sync tools on worker threads: one connection, serialised by a lock.
        self._lock = threading.RLock()
        self._conn = sqlite3.connect(self.run_dir / "heist.db", timeout=30, isolation_level=None,
                                     check_same_thread=False)
        self._conn.row_factory = sqlite3.Row
        self._conn.create_function("heist_actor", 0, lambda: actor, deterministic=True)
        self._conn.create_function("heist_role", 0, lambda: role, deterministic=True)
        self.db = _Locked(self._conn, self._lock)
        self.db.execute("PRAGMA journal_mode=WAL")
        self.db.executescript(SCHEMA)

    def as_actor(self, actor: str, role: str) -> Store:
        """The same run, through a connection that acts as `actor`."""
        return Store(self.run_dir, self.data_dir, actor=actor, role=role, seen=self.seen)

    # -- events ------------------------------------------------------------------
    def event(self, crew: str, action: str, **data: Any) -> None:
        self.db.execute("INSERT INTO events (t, crew, action, data) VALUES (?, ?, ?, ?)",
                        (time.time(), crew, action, json.dumps(data, ensure_ascii=False)))

    def count_events(self, crew: str, action: str) -> int:
        row = self.db.execute("SELECT COUNT(*) AS n FROM events WHERE crew=? AND action=?", (crew, action)).fetchone()
        return int(row["n"]) if row else 0

    def events(self) -> list[dict[str, Any]]:
        rows = self.db.execute("SELECT * FROM events ORDER BY seq").fetchall()
        return [{"seq": r["seq"], "t": r["t"], "crew": r["crew"], "action": r["action"], **json.loads(r["data"])}
                for r in rows]

    # -- casing --------------------------------------------------------------------
    def is_seeded(self, target: str) -> bool:
        if target in self.seen.targets:
            return True
        return self.db.execute("SELECT 1 FROM seeded WHERE target=?", (target,)).fetchone() is not None

    def is_known(self, url: str) -> bool:
        """Cased on an earlier run, or already in this run's loot."""
        return url in self.seen or \
            self.db.execute("SELECT 1 FROM loot WHERE id=?", (loot_id(url),)).fetchone() is not None

    def case(self, crew: str, target: str, candidates: list[Candidate], *, seed: bool = False,
             ignore_seen: bool = False, limit: int | None = None) -> list[dict]:
        """Record candidates the crew has not seen before (this run, or earlier runs unless ignore_seen).

        At most `limit` are recorded. The rest leave no trace, so they come back on a later run:
        loot is what a scout was shown, and only that may be remembered as seen.
        """
        new: list[dict] = []
        now = time.time()
        for c in candidates:
            if limit is not None and len(new) >= limit:
                break
            if c.url in self.seen and not ignore_seen:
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

    # -- drafts and audits ---------------------------------------------------------------
    def add_draft(self, title: str, items: list[str]) -> int:
        with self._lock:
            version = self.draft_count() + 1
            self.db.execute("INSERT INTO drafts (version, t, crew, title, items, cleared_seen) "
                            "VALUES (?, ?, ?, ?, ?, ?)",
                            (version, time.time(), self.actor, title, json.dumps(items), len(self.list("cleared"))))
        return version

    def draft_count(self) -> int:
        row = self.db.execute("SELECT COUNT(*) AS n FROM drafts").fetchone()
        return int(row["n"]) if row else 0

    def latest_draft(self) -> dict[str, Any] | None:
        row = self.db.execute("SELECT * FROM drafts ORDER BY version DESC LIMIT 1").fetchone()
        return {**dict(row), "items": json.loads(row["items"])} if row else None

    def add_audit(self, version: int, verdict: str, loot_id: str | None = None, problem: str = "",
                  suggestion: str = "") -> None:
        self.db.execute("INSERT INTO audits (t, crew, version, verdict, loot_id, problem, suggestion) "
                        "VALUES (?, ?, ?, ?, ?, ?, ?)",
                        (time.time(), self.actor, version, verdict, loot_id, problem, suggestion))

    def audits(self, version: int) -> list[dict[str, Any]]:
        return [dict(r) for r in self.db.execute("SELECT * FROM audits WHERE version=? ORDER BY id", (version,))]

    # -- end of run --------------------------------------------------------------------
    def remember(self, day: str, unfinished: Iterable[str] = (), published: bool = True) -> None:
        """Mark what the crew settled this run as seen, so tomorrow's run skips it.

        Only what reached a decision is remembered: seeded and dropped loot, loot a
        scout looked at and passed over, and cleared loot if a brief went out.
        Loot still waiting for the fence (stashed), loot cased by a member that did
        not finish, and cleared loot of a night that published nothing come back.
        """
        skip = set(unfinished)

        def settled(r: Any) -> bool:
            if r["status"] in ("seeded", "dropped"):
                return True
            if r["status"] == "cased":
                return r["crew"] not in skip
            if r["status"] == "cleared":
                return published
            return False  # stashed: the fence never decided

        urls = [r["url"] for r in self.db.execute("SELECT url, status, crew FROM loot") if settled(r)]
        self.seen.add(urls, day)
        self.seen.targets |= {r["target"] for r in self.db.execute("SELECT target FROM seeded")}
        self.seen.save(day)


def today_utc() -> str:
    return datetime.now(UTC).date().isoformat()
