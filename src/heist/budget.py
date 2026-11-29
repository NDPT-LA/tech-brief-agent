"""A token budget per crew member.

`Budget` wraps a harness provider (or a Failover) and counts the tokens of
every request: input (including cached), plus output. Once the member has used
its budget, the next request is refused with `BudgetExceeded`, so a looping
agent cannot burn the run's quota. Work already done (stashed loot) stays;
loot it cased but never judged is not marked seen and comes back next run.
"""

from __future__ import annotations

from typing import Any


class BudgetExceeded(RuntimeError):
    pass


def tokens(usage: Any) -> int:
    return (usage.input_tokens + usage.cache_read_input_tokens + usage.cache_creation_input_tokens
            + usage.output_tokens)


class Budget:
    def __init__(self, inner: Any, limit: int, *, who: str = "member", used: int = 0):
        """`used`: tokens the member already spent tonight (budgets hold across its activations)."""
        if limit <= 0:
            raise ValueError("budget must be positive")
        self.inner = inner
        self.limit = limit
        self.who = who
        self.used = used

    @property
    def id(self) -> str:
        return self.inner.id

    @property
    def model(self) -> str:
        return self.inner.model

    @property
    def clearance(self) -> Any:
        return self.inner.clearance

    def complete(self, system: str, tools: list, transcript: list, on_delta: Any = None) -> Any:
        if self.used >= self.limit:
            raise BudgetExceeded(f"{self.who} used {self.used} of its {self.limit} token budget")
        turn = self.inner.complete(system, tools, transcript, on_delta)
        self.used += tokens(turn.usage)
        return turn

    def cost(self, usage: Any) -> float | None:
        return self.inner.cost(usage)

    def count_tokens(self, system: str, tools: list, transcript: list) -> int | None:
        return self.inner.count_tokens(system, tools, transcript)

    def __getattr__(self, name: str) -> Any:
        if name.startswith("_") or name in ("inner", "limit", "who", "used"):
            raise AttributeError(name)
        return getattr(self.inner, name)
