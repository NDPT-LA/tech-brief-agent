"""Crew tokens: a heist-mcp process serves a role only with a token for it.

The orchestrator creates a random key per run (run_dir/.run_key, mode 0600)
and gives each member's server a token: HMAC(key, "<run>:<crew>:<role>"). The
server recomputes it and refuses to start on a mismatch, so a process cannot
claim a crew member or a role it was not given. The key is deleted when the
run ends, which revokes every token.

Over stdio the orchestrator spawns each server itself, so this guards against
other processes and mistakes, not against code running as the same user with
access to the run directory. If the servers ever move to HTTP, the same token
goes in an Authorization header and `verify` is the check.
"""

from __future__ import annotations

import hashlib
import hmac
import os
import secrets
from pathlib import Path

KEY_FILE = ".run_key"


class BadToken(Exception):
    pass


def create_run_key(run_dir: Path) -> bytes:
    key = secrets.token_bytes(32)
    path = run_dir / KEY_FILE
    fd = os.open(path, os.O_WRONLY | os.O_CREAT | os.O_TRUNC, 0o600)
    with os.fdopen(fd, "wb") as f:
        f.write(key)
    return key


def revoke(run_dir: Path) -> None:
    (run_dir / KEY_FILE).unlink(missing_ok=True)


def issue(key: bytes, run: str, crew: str, role: str) -> str:
    return hmac.new(key, f"{run}:{crew}:{role}".encode(), hashlib.sha256).hexdigest()


def verify(run_dir: Path, crew: str, role: str, token: str | None) -> None:
    path = run_dir / KEY_FILE
    if not path.exists():
        raise BadToken("no run key: the run is over or was never started by the orchestrator")
    expected = issue(path.read_bytes(), run_dir.name, crew, role)
    if not token or not hmac.compare_digest(expected, token):
        raise BadToken(f"invalid token for {crew} ({role})")
