"""Failover across models: when one runs out of quota, the next one takes over.

Free tiers have small daily quotas per model (Gemini: ~20 requests a day). A
`Failover` wraps several harness providers and looks like one. On a daily-quota
429, or a model the endpoint does not serve (403/404), it marks that provider
spent for the rest of the run (for every crew member: the set is shared) and
retries the same request on the next one. A per-minute 429 just waits.

Its `id` is always the provider that answered, so harness keeps provider-only
data (e.g. Gemini thought signatures) with the model that produced it.
"""

from __future__ import annotations

import threading
import time
from collections.abc import Callable
from typing import Any

SPENT: set[str] = set()  # provider ids out of quota (or unavailable) for this run
RPM: dict[str, float] = {}  # provider id -> requests per minute to stay under (set from heist.toml `rpm`)
_last: dict[str, float] = {}  # provider id -> time of its last request
_lock = threading.Lock()


def throttle(provider_id: str, sleep: Callable[[float], None] = time.sleep) -> None:
    """Space requests to one provider (across all crew members) to stay under its per-minute limit."""
    rpm = RPM.get(provider_id)
    if not rpm:
        return
    gap = 60.0 / rpm
    with _lock:
        now = time.monotonic()
        start = max(now, _last.get(provider_id, 0.0) + gap)
        _last[provider_id] = start
    if start > now:
        sleep(start - now)


class AllSpent(RuntimeError):
    pass


def _status(exc: BaseException) -> int | None:
    s = getattr(exc, "status_code", None)
    return s if isinstance(s, int) else None


def classify(exc: BaseException) -> str:
    """'minute' (wait and retry), 'spent' (switch provider) or 'other' (re-raise)."""
    status = _status(exc)
    text = str(exc).lower().replace("_", " ")
    squashed = text.replace(" ", "")
    if status == 429 or type(exc).__name__ == "RateLimitError":
        daily = any(k in squashed for k in ("perday", "tokensperday", "requestsperday", "(rpd)", "(tpd)", "daily"))
        minute = any(k in squashed for k in ("perminute", "(rpm)", "(tpm)", "persecond", "(rps)"))
        return "minute" if minute and not daily else "spent"
    if status in (401, 402, 403, 404, 413) or type(exc).__name__ in (
            "NotFoundError", "PermissionDeniedError", "AuthenticationError"):
        return "spent"  # bad key, no credit, model renamed or not on this tier, request above its token limit
    if type(exc).__name__ in ("APIConnectionError", "ConnectError", "ConnectTimeout"):
        return "spent"  # nothing listening (e.g. a local server that is not running)
    return "other"


class Failover:
    def __init__(self, providers: list[Any], *, on_switch: Callable[[str, str, str], None] | None = None,
                 minute_waits: int = 3, wait_s: float = 20.0, sleep: Callable[[float], None] = time.sleep):
        if not providers:
            raise ValueError("Failover needs at least one provider")
        self.providers = providers
        self.on_switch = on_switch
        self.minute_waits = minute_waits
        self.wait_s = wait_s
        self._sleep = sleep

    @property
    def current(self) -> Any:
        with _lock:
            for p in self.providers:
                if p.id not in SPENT:
                    return p
        raise AllSpent("every model in the chain is out of quota or unavailable: "
                       + ", ".join(f"{p.id} ({p.model})" for p in self.providers))

    # Provider protocol --------------------------------------------------------------
    @property
    def id(self) -> str:
        return self.current.id

    @property
    def model(self) -> str:
        return self.current.model

    @property
    def clearance(self) -> Any:
        return min(p.clearance for p in self.providers)

    def complete(self, system: str, tools: list, transcript: list, on_delta: Any = None) -> Any:
        waits = 0
        while True:
            p = self.current
            throttle(p.id, self._sleep)
            try:
                return p.complete(system, tools, transcript, on_delta)
            except Exception as exc:
                kind = classify(exc)
                if kind == "minute" and waits < self.minute_waits:
                    waits += 1
                    self._sleep(self.wait_s * waits)
                    continue
                if kind == "other":
                    raise
                with _lock:
                    SPENT.add(p.id)
                waits = 0
                nxt = next((q for q in self.providers if q.id not in SPENT), None)
                if self.on_switch:
                    self.on_switch(p.id, nxt.id if nxt else "-", f"{type(exc).__name__}: {str(exc)[:160]}")

    def cost(self, usage: Any) -> float | None:
        return self.current.cost(usage)

    def count_tokens(self, system: str, tools: list, transcript: list) -> int | None:
        return self.current.count_tokens(system, tools, transcript)

    def __getattr__(self, name: str) -> Any:  # prices, context_window, quality, ...
        if name.startswith("_") or name in ("providers", "on_switch", "minute_waits", "wait_s"):
            raise AttributeError(name)
        return getattr(self.current, name)
