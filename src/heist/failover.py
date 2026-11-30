"""Failover across models: when one runs out of quota, the next one takes over.

Free tiers have small daily quotas per model (Gemini: ~20 requests a day). A
`Failover` wraps several harness providers and looks like one. On a daily-quota
429, or a model the endpoint does not serve (403/404), it marks that provider
spent for the rest of the run (for every crew member: the set is shared) and
retries the same request on the next one. A per-minute 429 just waits.

Its `id` is always the provider that answered, so harness keeps provider-only
data (e.g. Gemini thought signatures) with the model that produced it. A model
that answered keeps the conversation: going back to an earlier one would send it
tool calls it did not make. When a switch does happen mid-conversation, Gemini
needs a stand-in for the signatures it cannot have (`sign_foreign_calls`).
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


# Gemini 3 refuses (400) a tool call in the history without a thought signature. harness replays signatures only
# to the model that made them, so calls made by another model get the value Google documents for such histories:
# https://docs.cloud.google.com/vertex-ai/generative-ai/docs/thought-signatures
STAND_IN = {"google": {"thought_signature": "skip_thought_signature_validator"}}


def sign_foreign_calls(provider: Any) -> Any:
    """Make a Gemini provider (harness's OpenAI-compatible one) accept tool calls another model made."""
    render = provider.render

    def signed(system: str, transcript: list) -> list[dict[str, Any]]:
        messages = render(system, transcript)
        for msg in messages:
            calls = msg.get("tool_calls") or []
            if calls and not any(c.get("extra_content") for c in calls):
                calls[0]["extra_content"] = STAND_IN  # of parallel calls, only the first one carries a signature
        return messages

    provider.render = signed
    return provider


def _foreign(provider: Any, transcript: list) -> bool:
    """Whether the conversation holds tool calls that another model made."""
    return any(getattr(m, "tool_calls", None) and getattr(m, "raw_provider", None) not in (None, provider.id)
               for m in transcript)


def _status(exc: BaseException) -> int | None:
    s = getattr(exc, "status_code", None)
    return s if isinstance(s, int) else None


def classify(exc: BaseException) -> str:
    """What to do about a failed request:
    'minute' wait and retry the same provider; 'spent' drop the provider for the night;
    'flaky' try the next provider for this request only; 'other' re-raise."""
    status = _status(exc)
    name = type(exc).__name__
    text = str(exc).lower().replace("_", " ")
    squashed = text.replace(" ", "")
    if status == 429 or name == "RateLimitError":
        daily = any(k in squashed for k in ("perday", "tokensperday", "requestsperday", "(rpd)", "(tpd)", "daily"))
        minute = any(k in squashed for k in ("perminute", "(rpm)", "(tpm)", "persecond", "(rps)"))
        return "minute" if minute and not daily else "spent"
    if status in (401, 402, 403, 404, 413) or name in ("NotFoundError", "PermissionDeniedError", "AuthenticationError"):
        return "spent"  # bad key, no plan/credit, model renamed or not on this tier, request above its token limit
    if name in ("APIConnectionError", "ConnectError", "ConnectTimeout"):
        return "spent"  # nothing listening (e.g. a local server that is not running)
    if (status is not None and (status >= 500 or status == 408)) or name in ("InternalServerError", "APITimeoutError"):
        return "flaky"  # overloaded or timed out: another provider may answer this one
    if status == 400 and any(k in text for k in ("tool call", "tool use failed", "function call", "parse")):
        return "flaky"  # the model produced a malformed tool call
    return "other"


class Failover:
    def __init__(self, providers: list[Any], *, on_switch: Callable[[str, str, str], None] | None = None,
                 minute_waits: int = 3, overload_waits: int = 2, wait_s: float = 20.0,
                 sleep: Callable[[float], None] = time.sleep):
        if not providers:
            raise ValueError("Failover needs at least one provider")
        self.providers = providers
        self.on_switch = on_switch
        self.minute_waits = minute_waits
        self.overload_waits = overload_waits  # times to wait when every model left is overloaded
        self.wait_s = wait_s
        self._sleep = sleep
        self._answered: Any = None  # the provider that answered the last request

    def _pick(self, skip: set[str] = frozenset()) -> Any:  # type: ignore[assignment]
        a = self._answered  # it has the conversation: stay with it
        with _lock:
            for p in ([a] if a is not None else []) + self.providers:
                if p.id not in SPENT and p.id not in skip:
                    return p
        raise AllSpent("every model in the chain is out of quota or unavailable: "
                       + ", ".join(f"{p.id} ({p.model})" for p in self.providers))

    @property
    def current(self) -> Any:
        a = self._answered
        return a if a is not None and a.id not in SPENT else self._pick()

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
        waits = overloads = 0
        skip: set[str] = set()  # providers that failed this request only (overloaded, a malformed tool call)
        overloaded: set[str] = set()  # those of them worth another try in a while
        last: Exception | None = None
        while True:
            try:
                p = self._pick(skip)
            except AllSpent as spent:
                if overloaded and overloads < self.overload_waits:
                    overloads += 1
                    self._sleep(self.wait_s * overloads)
                    skip -= overloaded
                    overloaded.clear()
                    continue
                if last is not None:
                    raise AllSpent(f"{spent}; last error: {type(last).__name__}: {str(last)[:200]}") from last
                raise
            throttle(p.id, self._sleep)
            try:
                turn = p.complete(system, tools, transcript, on_delta)
                self._answered = p
                return turn
            except Exception as exc:
                kind = classify(exc)
                if kind == "other" and _status(exc) == 400 and _foreign(p, transcript):
                    kind = "flaky"  # it may not take another model's tool calls; whoever made them will
                if kind == "minute" and waits < self.minute_waits:
                    waits += 1
                    self._sleep(self.wait_s * waits)
                    continue
                if kind == "other":
                    raise
                last, waits = exc, 0
                if kind == "flaky":
                    skip.add(p.id)
                    if _status(exc) != 400:
                        overloaded.add(p.id)
                else:
                    with _lock:
                        SPENT.add(p.id)
                nxt = next((q for q in self.providers if q.id not in SPENT and q.id not in skip), None)
                if self.on_switch:
                    scope = " for this request" if kind == "flaky" else ""
                    self.on_switch(p.id, (nxt.id if nxt else "-") + scope, f"{type(exc).__name__}: {str(exc)[:160]}")

    def cost(self, usage: Any) -> float | None:
        return self.current.cost(usage)

    def count_tokens(self, system: str, tools: list, transcript: list) -> int | None:
        return self.current.count_tokens(system, tools, transcript)

    def __getattr__(self, name: str) -> Any:  # prices, context_window, quality, ...
        if name.startswith("_") or name in ("providers", "on_switch", "minute_waits", "overload_waits", "wait_s"):
            raise AttributeError(name)
        return getattr(self.current, name)
