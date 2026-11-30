"""Crew messaging over build-mcp (NDPT-LA/build-mcp, vendored in vendor/build-mcp).

Every member has a channel `inbox-<id>`. Each member's agent connects to its
own build-mcp process (stdio) with a token issued for this run: it may read
only its own inbox and post only to the inboxes its role may write to
(CAN_MESSAGE), and build-mcp checks that the sender matches the token. The
orchestrator holds a read-only token on every inbox, to see who has mail and
to replay the conversation on the site. Tokens expire on their own and are
revoked when the run ends.
"""

from __future__ import annotations

import json
import os
import subprocess
import sys
from pathlib import Path
from typing import Any

from harness.mcp_client import MCPManager, MCPServerConfig

from heist.crew import CrewMember

# Who may message whom, by role.
CAN_MESSAGE: dict[str, tuple[str, ...]] = {
    "scout": ("scout", "fence", "fixer"),  # answers, cross-tips between scouts, notes for the fence and fixer
    "fence": ("scout", "fixer"),  # questions about loot
    "fixer": ("scout", "fence", "auditor"),  # dispatches follow-ups, replies to the audit
    "auditor": ("fixer",),  # findings on the draft
}
ORCHESTRATOR = "heist-orchestrator"
ADMIN = Path(__file__).with_name("comms_admin.py")


def inbox(member_id: str) -> str:
    return f"inbox-{member_id}"


def recipients(member: CrewMember, crew: list[CrewMember]) -> list[str]:
    return [m.id for m in crew if m.id != member.id and m.role in CAN_MESSAGE.get(member.role, ())]


class CommsUnavailable(RuntimeError):
    pass


class Comms:
    def __init__(self, build_dir: str | Path, run_dir: Path, crew: list[CrewMember]):
        self.build_dir = Path(build_dir).resolve()
        self.python = self.build_dir / ".venv" / "bin" / "python"
        if not (self.build_dir / "server.py").exists() or not self.python.exists():
            raise CommsUnavailable(f"build-mcp not found or not synced in {self.build_dir} "
                                   "(git submodule update --init && uv sync --project vendor/build-mcp)")
        self.db = (run_dir / "comms.sqlite3").resolve()
        self.crew = crew
        self.creds: dict[str, dict[str, str]] = {}
        self.cursor: dict[str, int] = {m.id: 0 for m in crew}  # last position the member was shown
        self._mgr: MCPManager | None = None

    def _admin(self, command: str, spec: dict[str, Any]) -> Any:
        env = {k: v for k, v in os.environ.items() if k in ("PATH", "HOME", "LANG")}
        env["PYTHONPATH"] = str(self.build_dir)
        proc = subprocess.run([str(self.python), str(ADMIN), command], input=json.dumps(spec), env=env,
                              capture_output=True, text=True, timeout=120, check=False)
        if proc.returncode:
            raise CommsUnavailable(f"build-mcp admin {command} failed: {proc.stderr.strip()[-400:]}")
        return json.loads(proc.stdout) if proc.stdout.strip() else None

    # -- lifecycle ------------------------------------------------------------------------
    def setup(self, ttl_seconds: int = 4 * 3600) -> None:
        members = [{"name": m.id, "kind": "agent",
                    "grants": {inbox(m.id): ["read"], **{inbox(r): ["post"] for r in recipients(m, self.crew)}}}
                   for m in self.crew]
        members.append({"name": ORCHESTRATOR, "kind": "user", "grants": {inbox(m.id): ["read"] for m in self.crew}})
        self.creds = self._admin("issue", {"db": str(self.db), "ttl": ttl_seconds, "members": members})
        self._mgr = MCPManager()
        self._mgr.connect(self.server_config(ORCHESTRATOR))

    def close(self) -> None:
        if self._mgr:
            self._mgr.close()
            self._mgr = None
        if self.creds:
            self._admin("revoke", {"db": str(self.db), "credential_ids": [c["credential_id"]
                                                                        for c in self.creds.values()]})

    def server_config(self, name: str) -> MCPServerConfig:
        env = {k: v for k, v in os.environ.items() if k in ("PATH", "HOME", "LANG")}
        env["BUILD_MCP_TOKEN"] = self.creds[name]["token"]
        return MCPServerConfig(name="comms", command=str(self.python),
                               args=[str(self.build_dir / "server.py"), "--db", str(self.db)], env=env,
                               cwd=str(self.build_dir), timeout=60)

    # -- reading, as the orchestrator ----------------------------------------------------------
    def read(self, member_id: str, after: int = 0) -> list[dict[str, Any]]:
        assert self._mgr, "setup() first"
        out = self._mgr.call("comms", "read_messages", {"channel": inbox(member_id), "after": after})
        if out.is_error:
            raise CommsUnavailable(out.content)
        return [{**m, "position": after + i + 1} for i, m in enumerate(parse_messages(out.content))]

    def unread(self, member_id: str) -> list[dict[str, Any]]:
        return self.read(member_id, self.cursor[member_id])

    def mark_shown(self, member_id: str, position: int) -> None:
        self.cursor[member_id] = max(self.cursor[member_id], position)


def parse_messages(content: str) -> list[dict[str, Any]]:
    """read_messages comes back as JSON: a list, {"result": [...]}, or one object per message, one after
    the other and each over several lines (MCP sends a list as one text block per element)."""
    content = content.strip()
    if not content or content == "(no content)":
        return []
    decoder, pos, out = json.JSONDecoder(), 0, []
    while pos < len(content):
        data, pos = decoder.raw_decode(content, pos)
        while pos < len(content) and content[pos].isspace():
            pos += 1
        if isinstance(data, dict):
            data = data.get("result", [data])
        out += [m for m in data if isinstance(m, dict)] if isinstance(data, list) else []
    return out


if __name__ == "__main__":  # smoke test: python -m heist.comms
    import tempfile

    from heist.crew import CREW

    c = Comms(sys.argv[1] if len(sys.argv) > 1 else "vendor/build-mcp", Path(tempfile.mkdtemp()), list(CREW))
    c.setup()
    print(c.unread("vega"))
    c.close()
