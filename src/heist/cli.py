"""heist: run the job, or poke at targets without any model.

  heist run [--day YYYY-MM-DD] [--config heist.toml] [--ignore-seen]
  heist targets
  heist case <target-id> [--hours 48]       fetch one target, no LLM, nothing stored
"""

from __future__ import annotations

import argparse
import json
import sys
from datetime import UTC, datetime, timedelta
from pathlib import Path

from harness.dotenv import load_dotenv


def published_stories(site_data_dir: str, day: str) -> int:
    """How many stories the day's brief already has (0: none yet, or a quiet night worth another try)."""
    path = Path(site_data_dir) / "briefs" / f"{day}.json"
    return len(json.loads(path.read_text(encoding="utf-8"))["items"]) if path.exists() else 0


def main(argv: list[str] | None = None) -> int:
    p = argparse.ArgumentParser(prog="heist", description="The crew that lifts the day's AI news.")
    sub = p.add_subparsers(dest="cmd", required=True)
    r = sub.add_parser("run", help="run tonight's job and publish the brief")
    r.add_argument("--day", help="date of the brief (default: today, UTC)")
    r.add_argument("--config", default="heist.toml")
    r.add_argument("--ignore-seen", action="store_true",
                   help="report again what data/seen.json holds, e.g. to redo a day")
    r.add_argument("--live", action="store_true",
                   help="stream the night to the site as it happens (open the site with `npm run dev` in web/)")
    r.add_argument("--live-port", type=int, default=8787)
    t = sub.add_parser("targets", help="list the targets")
    t.add_argument("--config", default="heist.toml")
    c = sub.add_parser("case", help="fetch one target without any model")
    c.add_argument("target")
    c.add_argument("--hours", type=float, default=48)
    c.add_argument("--config", default="heist.toml")
    args = p.parse_args(argv)

    load_dotenv()
    from heist.orchestrator import Settings, run_heist
    from heist.sources import fetch, load_targets

    s = Settings.load(args.config)
    if args.cmd == "run":
        from heist.orchestrator import NoKeys, check_keys

        try:
            check_keys(s)
        except NoKeys as exc:
            print(f"heist: {exc}", file=sys.stderr)
            return 2
        day = args.day or datetime.now(UTC).date().isoformat()
        stories = published_stories(s.site_data_dir, day)
        if stories and not args.ignore_seen:
            # its stories are in seen.json now: another night would replace them with the leftovers
            print(f"heist: the brief of {day} is out ({stories} stories); --ignore-seen redoes the whole night")
            return 0
        if not args.live:
            run_heist(s, day, args.ignore_seen)
            return 0
        import time

        from heist.live import LiveServer

        servers: list[LiveServer] = []

        def serve(run_dir, day):  # once the run's store exists
            servers.append(LiveServer(run_dir / "heist.db", day, args.live_port).start())
            print(f"[ live] streaming on {servers[0].url}/events — open the site with `npm run dev` in web/",
                  flush=True)

        try:
            run_heist(s, day, args.ignore_seen, on_start=serve)
        finally:
            if servers:
                servers[0].finish()
                time.sleep(3)  # let open viewers read the last events and the end signal
                servers[0].close()
        return 0
    targets = load_targets(s.targets)
    if args.cmd == "targets":
        for tg in targets:
            print(f"{tg.crew:>6}  {tg.id:16} {tg.kind:16} {tg.label}")
        return 0
    tg = next((x for x in targets if x.id == args.target), None)
    if tg is None:
        print(f"unknown target {args.target!r}", file=sys.stderr)
        return 2
    cutoff = (datetime.now(UTC) - timedelta(hours=args.hours)).isoformat(timespec="seconds")
    for cand in fetch(tg):
        mark = "NEW" if cand.published is None or cand.published >= cutoff else "   "
        print(f"{mark} {cand.published or '-':25} {cand.title[:90]}\n    {cand.url}")
    return 0


if __name__ == "__main__":
    sys.exit(main())
