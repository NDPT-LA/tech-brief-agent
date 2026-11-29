"""Credentials for a run's message channels, using build-mcp's own access store.

Runs with build-mcp's interpreter and modules (vendor/build-mcp on sys.path),
not with this project's: heist.comms starts it as a subprocess.

  issue:  stdin {"db": path, "ttl": seconds, "members": [{"name", "kind", "grants": {channel: [perm, ...]}}]}
          stdout {name: {"credential_id", "token"}}
  revoke: stdin {"db": path, "credential_ids": [...]}
"""

from __future__ import annotations

import json
import sys
from contextlib import closing
from pathlib import Path


def main() -> None:
    from access import AccessStore, Permission
    from database import Database

    command = sys.argv[1]
    spec = json.load(sys.stdin)
    with closing(Database(Path(spec["db"]))) as database:
        store = AccessStore(database)
        if command == "issue":
            out = {}
            for m in spec["members"]:
                cred = store.issue(m["name"], m.get("kind", "agent"), ttl_seconds=spec.get("ttl"))
                for channel, perms in m["grants"].items():
                    granted = Permission(0)
                    for p in perms:
                        granted |= Permission[p.upper()]
                    store.grant(cred.id, channel, granted)
                out[m["name"]] = {"credential_id": cred.id, "token": cred.token}
            json.dump(out, sys.stdout)
        elif command == "revoke":
            for cid in spec["credential_ids"]:
                store.revoke_token(cid)
        else:
            raise SystemExit(f"unknown command {command!r}")


if __name__ == "__main__":
    main()
