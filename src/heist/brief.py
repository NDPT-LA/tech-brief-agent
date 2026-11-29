"""The daily brief: what the fixer writes, and what the site reads."""

from __future__ import annotations

from typing import Literal

from pydantic import BaseModel, Field

Topic = Literal["LLM", "Agents", "RAG", "MCP", "ML", "Deep Learning", "Vision", "Multimodal", "Research", "Infra",
                "Tooling", "Safety", "Industry"]
TOPICS: tuple[str, ...] = Topic.__args__  # type: ignore[attr-defined]


class BriefEntry(BaseModel):
    """One story, as the fixer writes it. Links come from the loot, never from the model."""

    loot_id: str = Field(description="id from list_loot (status cleared)")
    headline: str = Field(max_length=160)
    summary: str = Field(max_length=900, description="2-4 sentences: what happened, concretely")
    why_it_matters: str = Field(max_length=400, description="1-2 sentences for AI engineers")
    topic: Topic


class BriefItem(BriefEntry):
    url: str
    source: str  # target label, e.g. "OpenAI"
    target: str  # target id
    crew: str  # who lifted it
    tier: str = "official"  # official | community | press
    published: str | None = None
    score: int | None = None


class BriefStats(BaseModel):
    targets: int = 0
    cased: int = 0
    stashed: int = 0
    cleared: int = 0
    dropped: int = 0
    cost_usd: float | None = None


class Brief(BaseModel):
    date: str
    generated_at: str
    language: str = "vi"
    title: str
    tldr: list[str]
    items: list[BriefItem]
    fixer_note: str = ""
    stats: BriefStats = BriefStats()
    sample: bool = False  # demo data for the site, not a real run
