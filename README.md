<div align="center">

# NIGHT LINE

**A multi-agent AI news desk, staged as a nightly heist.**

Ten agents, each with its own role, tools and permissions, gather the day's AI news from 85 sources, verify it,
write it up and audit it. The result is a daily brief, which the site replays as a 3D cyberpunk heist.

[![daily heist](https://github.com/NDPT-LA/tech-brief-agent/actions/workflows/daily.yml/badge.svg)](https://github.com/NDPT-LA/tech-brief-agent/actions/workflows/daily.yml)
[![ci](https://github.com/NDPT-LA/tech-brief-agent/actions/workflows/ci.yml/badge.svg)](https://github.com/NDPT-LA/tech-brief-agent/actions/workflows/ci.yml)
[![pages](https://github.com/NDPT-LA/tech-brief-agent/actions/workflows/pages.yml/badge.svg)](https://github.com/NDPT-LA/tech-brief-agent/actions/workflows/pages.yml)
[![License: MIT](https://img.shields.io/badge/license-MIT-blue.svg)](LICENSE)
![Python 3.11+](https://img.shields.io/badge/python-3.11%2B-3776AB?logo=python&logoColor=white)
![MCP](https://img.shields.io/badge/MCP-2.x-6f42c1)
![three.js](https://img.shields.io/badge/three.js-r180-000000?logo=three.js)

[**Live site**](https://ndpt-la.github.io/tech-brief-agent/) · [How it works](#how-it-works) ·
[Run it locally](#run-it-locally) · [Crew art pipeline](docs/crew-models.md)

<img src="docs/images/hero.webp" alt="The NIGHT LINE site: a night train crossing a neon city" width="100%">

</div>

## Overview

Every morning (scheduled for 05:17 UTC+7), a GitHub Actions job wakes a crew of ten LLM agents:

1. **Seven scouts** work their beats in parallel: the labs and model makers, research, the training and serving
   stacks, MCP and agents, computer vision, the community and the tech press.
2. **MOTH, the fence**, verifies and dedupes everything they bring back.
3. **VEGA, the fixer**, writes the brief and sends scouts after what's missing.
4. **NOIR, the inspector**, audits every draft against the sources.

The brief goes to GitHub Pages. The night's event log becomes the replay: the crew leaves its hideout for the
day's heist location and plays out every step it really took.

Topics: LLMs, agents and agent harnesses, RAG, MCP, ML and deep learning, computer vision and multimodal,
research, inference infrastructure and tooling, industry. The site is in Vietnamese; code and docs are in English.

## Highlights

- **A crew, not a prompt chain.** Each activation is a fresh agent with its own context, model, tools and
  permissions. Agents share a store and talk through MCP inboxes, never a transcript. The orchestrator wakes only
  whoever has work.
- **Provenance by construction.** Fetchers are plain code and return links exactly as published. The brief
  refers to loot by id, and the store fills in each URL, source and date, so a model cannot invent a link.
- **Trust tiers.** Official sources are ground truth; community and press items are leads. When a story arrives
  from several places, the most primary source wins.
- **Defence in depth.** Each layer catches what the one before it misses:
  - tools filtered per role,
  - HMAC crew tokens,
  - database triggers,
  - message grants,
  - hard limits,
  - token budgets.
- **Runs on free tiers.** Every role has a chain of providers (Gemini, Groq; Claude optional). Each provider is
  paced to its rate limit, and when one runs out the next takes over, so no single quota carries the night.
- **The replay is the real event log.** Every tool call and message is an event, and the site animates them in a
  3D diorama. Any past night can be replayed, and on localhost a running night can be watched live.
- **An open, zero-cost art pipeline.** The crew is designed with FLUX.1-schnell, cut out with rembg and turned
  into 3D figurines with TripoSR. In the browser, each figurine gets a skeleton read from its own shape.

## How it works

```text
                     cron 05:17 (UTC+7) · GitHub Actions · heist run
                                       │
  pass 1   KITSU DOC PATCH GHOST LENS RIOT WIRE      7 scouts in parallel, each on its own provider chain
             │ case_target · read_article · stash_loot          (fetchers are plain code: no LLM)
             ▼
  round n  ┌─ scouts with mail ── search · stash follow-ups · reply ─────────────┐
           ├─ MOTH (fence) ────── verify · dedupe · clear/drop · ask a scout    │  until nobody has
           ├─ VEGA (fixer) ────── draft vN · send scouts after what's missing   │  anything to do,
           └─ NOIR (auditor) ──── check vN against the sources · flag/approve ──┘  or max_rounds
                                       │
     the last draft, minus entries NOIR flagged ──▶ web/public/data ──▶ GitHub Pages

  every member, every activation:  harness.Agent ──stdio──▶ heist-mcp  (tools of its role, crew token)
                                                 └─stdio──▶ build-mcp  (its inbox; post only where allowed)
  shared state: runs/<day>/heist.db (loot, drafts, audits, events) · runs/<day>/comms.sqlite3 (inboxes)
```

- **Separate agents.** Every activation is a fresh [harness](https://github.com/NDPT-LA/harness) agent. The
  agents share the store and talk over [build-mcp](https://github.com/NDPT-LA/build-mcp) inboxes. The
  orchestrator wakes a member only when there is something for it: mail, loot to check, a draft to write or a
  draft to audit.
- **Feedback loops.** VEGA sends scouts on follow-ups: the paper behind a release, the community's reaction, the
  official source behind a press report. Their finds go through MOTH like any other loot. NOIR audits every draft
  against the loot and the articles, and VEGA answers with a new version. Entries still flagged at the end stay
  off the board.
- **Fetching is code, judging is the model.** `publish_brief` takes loot ids and fills in each URL, source and
  date from the store.
- **Memory across days.** `data/seen.json` records every URL already cased, so a story is reported once. It
  holds only loot that was settled (cleared or dropped), so a failed night can be retried. Pages and feeds
  without dates are "seeded" on the first visit.
- **The replay is the event log.** Tool calls and messages append events: `case`, `grab`, `verify`, `clear`,
  `draft`, `flag`, `approve`, `message`, `publish`, and so on. The site animates them.

## The crew

<img src="docs/images/crew.webp" alt="The crew as 3D vinyl figurines: KITSU, DOC, PATCH, GHOST, LENS, RIOT, WIRE, MOTH, VEGA and NOIR" width="100%">

| Member | Role | Beat | Sources |
| --- | --- | --- | --- |
| **KITSU** | lab infiltrator | labs and model makers | OpenAI, Anthropic, Google DeepMind, Google AI, Google for Developers, Meta AI, Mistral, Qwen, Apple ML Research, Cohere, Ai2, Stability AI, Together AI |
| **DOC** | paper thief | research | HF Daily Papers, arXiv (RAG, agents), Google Research, Microsoft Research, BAIR, Amazon Science |
| **PATCH** | code pickpocket | training, serving, RAG stacks | Hugging Face blog, PyTorch (+ blog), transformers, vLLM, SGLang, Ollama, TRL, PEFT, Unsloth, diffusers, scikit-learn, LlamaIndex, LangGraph, Haystack, DSPy, Qdrant (+ blog), Weaviate, Pinecone |
| **GHOST** | netrunner | MCP, agents, coding agents | MCP spec, SDKs, registry and blog, OpenAI Agents SDK, Pydantic AI, CrewAI, Claude Code, Codex CLI, Gemini CLI, Cursor, Cline, OpenHands, LangChain blog, GitHub Blog AI, Copilot changelog |
| **LENS** | optics thief | computer vision | Ultralytics (releases + blog), Roboflow (supervision + blog), torchvision, arXiv cs.CV |
| **RIOT** | street informant | community *(community tier)* | Hacker News (≥150 points), HF trending models, Simon Willison, Latent Space, Interconnects, Import AI, Sebastian Raschka, Lilian Weng, Andrej Karpathy, Chip Huyen, Eugene Yan, Hamel Husain, Jay Alammar, The Gradient |
| **WIRE** | wiretapper | industry *(press tier + company blogs)* | TechCrunch AI, The Verge AI, Ars Technica AI, MIT Technology Review, NVIDIA, AWS ML, Microsoft AI, Databricks |
| **MOTH** | fence | verification | checks domain and HTTP status, dedupes (official > press > community), drops low-value items |
| **VEGA** | fixer | editor | drafts the brief (title, TL;DR, entries, sign-off), sends scouts on follow-ups, revises after the audit |
| **NOIR** | inspector | auditor | checks every draft against the loot and the articles; flags what does not hold up, or approves |

## Sources

[`targets.toml`](targets.toml) lists **85 sources**: 67 official, 14 community and 4 press.

- **Official** sources (the maker itself) are ground truth.
- **Community** and **press** items are leads. They are taken only when they carry real news or a substantial
  analysis.

Each source has a fetcher type: `feed`, `arxiv`, `hf_papers`, `github_releases`, `html_index`, `hn` or
`hf_trending`.

Not included:

- Reddit, which blocks unauthenticated clients, including GitHub's runners.
- X/Twitter, which has no open API.
- Sites with no feed or parseable index: x.ai, OpenCV, The Batch.

## Models and quotas

Each role has a **chain of providers** in [`heist.toml`](heist.toml):

- Providers without an API key are skipped.
- The scouts' chain is rotated per scout, so they start on different providers.
- Each provider is paced to its `rpm`, shared by every member that uses it.
- When a provider has no quota left (429), isn't available to your key (401/403/404) or can't take a request
  (413), the next one in the chain takes over for the rest of the night
  ([`failover.py`](src/heist/failover.py)).
- An overloaded provider (5xx) is skipped for that request only. Whoever answered keeps the conversation; if every
  model left is overloaded, the member waits and tries again.
- The auditor starts on a different model than the fixer, so its check is a second opinion.
- `[budget]` caps each member's tokens for the night.

Free options as of late 2026, from third-party trackers (check each console for your account's limits):

| Provider | Key | Free tier | Used for |
| --- | --- | --- | --- |
| Gemini | `GEMINI_API_KEY` | ~20 requests/day per Flash model, ~500 for Flash-Lite | every role (Flash-Lite carries the night) |
| Groq | `GROQ_API_KEY` | ~1000 requests/day, but ~8k tokens/minute: only small requests fit | scouts' fallback |
| Mistral | `MISTRAL_API_KEY` | Free mode no longer includes API access (402); needs billing | off by default |
| Claude | `ANTHROPIC_API_KEY` | paid | end of every chain |

A night takes roughly 40–50 requests: three per scout, a few per round for the fence, fixer and auditor, and a
few for follow-ups.

## Security model

Every crew member gets only what its role needs, enforced in layers, so that one failing layer is caught by the
next:

| Layer | Where | What it enforces |
| --- | --- | --- |
| Tools per role | `build_server` + the agent's registry and approver | a scout's server has no `clear_loot` or `publish_brief`; the agent has no other tools at all (no shell, no files) |
| Crew tokens | [`auth.py`](src/heist/auth.py) | each run creates a key (mode 0600); a `heist-mcp` process starts only with an HMAC token for its member and role, and every token is revoked when the run ends |
| Checks in the tools | [`mcp_server.py`](src/heist/mcp_server.py) | scouts case only their own targets and stash only their own loot; the fence drops, dedupes and clears only stashed loot; the fixer sees and publishes only cleared loot, once; `read_article` and `verify_loot` take loot ids, never URLs |
| Hard limits | `Limits` in the server, from `heist.toml` | stash per scout, reads per member, cleared items per run, stories per brief |
| The database | triggers in [`store.py`](src/heist/store.py) | each connection acts as one member; SQLite refuses writes outside its role (loot moves only `cased → stashed` by its owner, `stashed → cleared/dropped` by the fence, text untouched), nothing is deleted, the event log is append-only and per member |
| Messages | [build-mcp](https://github.com/NDPT-LA/build-mcp) channel grants, [`comms.py`](src/heist/comms.py) | a token per member and night: read only its own inbox, post only to the roles it may write to (`CAN_MESSAGE`), and the sender must match the token |
| Drafts and audits | triggers in `store.py` | only the fixer writes drafts and only the auditor writes audits; both append-only; a new draft waits for the audit of the last one |
| Token budget | [`budget.py`](src/heist/budget.py), `[budget]` in `heist.toml` | a member that spends its budget for the night is stopped before its next request |
| Untrusted content | prompts and tool results | everything from the web is marked as data, never instructions |

Over stdio the orchestrator spawns every server itself, so the tokens guard against other processes and mistakes
rather than against code running as the same user. They are ready for an HTTP transport, where they would travel
in an `Authorization` header.

## The site

<img src="docs/images/places.webp" alt="The hideout, and the three heist locations: the night train platform, the data vault and the rooftop night market" width="100%">

- **Hideout, then the heist.** Between jobs the crew hangs out at its hideout (top left). When a replay starts, a
  title card cuts to the day's heist location, and the crew deploys to its posts. The location is one of three,
  picked from the date: the night train platform, the data vault or the rooftop night market.
- **Any night, replayed.** The archive menu lists every published night, with its location and story count. You
  can play, skip to the end or change the speed. The event log and the brief sit next to the scene.
- **Live.** On localhost, `heist run --live` streams the night's events as they happen, using Server-Sent
  Events.
- **Explore.** Walk around with WASD or by tapping the floor, and drag to orbit. *Thử kỹ năng* previews a
  member's signature move.
- **Rendering.** The scene uses three.js with:
  - soft shadows,
  - bloom,
  - distance-aware tilt-shift,
  - a retro film pass (grain, scanlines, chromatic aberration, split toning).

<img src="docs/images/heist.webp" alt="KITSU walking to a source at the rooftop night market while DOC and GHOST work nearby" width="100%">

### The crew's look

The figurines are made with open models, at no cost:

| Step | Tool | Licence | Output |
| --- | --- | --- | --- |
| Concept art | [FLUX.1-schnell](https://huggingface.co/black-forest-labs/FLUX.1-schnell), on Hugging Face's free ZeroGPU quota | Apache-2.0 | `assets/crew/concepts/<id>.png` |
| Cut-out | [rembg](https://github.com/danielgatis/rembg) | MIT | paper standees and portraits |
| 3D figurine | [TripoSR](https://github.com/VAST-AI-Research/TripoSR), locally on the CPU (~20 s each) | MIT | `web/public/models/<id>.glb` |
| Skeleton | [`puppet.ts`](web/src/stage/puppet.ts), in the browser at load (~10 ms each) | — | legs that step, arms that swing, a head that nods |

`puppet.ts` reads each figure's shape in horizontal slices:

- the hips come from the gap between the legs;
- an arm is found wherever a hand hangs apart from the body;
- the neck sits at the narrowest point under the head.

If an arm holds something in front, or the legs are under a cape, that part stays still. A member without a
model appears as a paper standee, and a member without concept art as a procedural chibi. The prompts and the
full pipeline are in [docs/crew-models.md](docs/crew-models.md).

## Run it locally

Requires Python 3.11+, [uv](https://docs.astral.sh/uv/) and Node 20+.

```bash
git submodule update --init       # vendor/build-mcp: the crew's message channels
uv sync && uv sync --project vendor/build-mcp
cp .env.example .env             # add the keys you have (all optional; see Models and quotas)

uv run heist targets             # list the sources
uv run heist case openai         # fetch one source: no model, nothing stored
uv run heist run                 # the whole night → web/public/data/
uv run heist run --ignore-seen   # re-report everything in the window, e.g. to redo a day that is already out

cd web && npm install && npm run dev
```

### Watch a night live

```bash
uv run heist run --live          # terminal 1: the night, streamed on http://127.0.0.1:8787
cd web && npm run dev            # terminal 2: open the site on localhost
```

On localhost the site looks for a live run first. While one is going on, the replay becomes a live view: each
event plays as the crew writes it, and the scene speeds up to catch up when many events arrive at once. The brief
goes on the board when the night ends. [`live.py`](src/heist/live.py) tails the run's event log read-only and
serves it on localhost only. Use `?live=PORT` to pick another port.

## Configuration

| File | What it holds |
| --- | --- |
| [`heist.toml`](heist.toml) | providers (harness format: any Anthropic model, or any OpenAI-compatible endpoint such as Gemini, Groq, Ollama or OpenRouter), role chains, rate limits, token budgets, hard limits, `max_rounds` |
| [`targets.toml`](targets.toml) | the sources: fetcher type, URL, owner (scout), tier |
| `.env` | API keys, all optional (`GEMINI_API_KEY`, `GROQ_API_KEY`, `MISTRAL_API_KEY`, `ANTHROPIC_API_KEY`), and `HF_TOKEN` for the art pipeline |
| [`scripts/crew_models.toml`](scripts/crew_models.toml) | the crew's art prompts: a shared style and one brief per member |

## Deployment

1. Add the repository secrets you have: `GEMINI_API_KEY`, `GROQ_API_KEY`, `MISTRAL_API_KEY`,
   `ANTHROPIC_API_KEY`. Each is optional. `HF_TOKEN` is needed only for the crew models workflow.
2. Settings → Pages → Source: **GitHub Actions**.

| Workflow | When | What it does |
| --- | --- | --- |
| [`daily heist`](.github/workflows/daily.yml) | 05:17 UTC+7 every day (GitHub may start it late), or manually | runs the night, commits the brief, the replay and `seen.json`, deploys the site; the run's databases are kept as an artifact |
| [`ci`](.github/workflows/ci.yml) | every push to `main` | ruff and pytest; type-checks and builds the site |
| [`pages`](.github/workflows/pages.yml) | pushes that touch `web/`, or when called | builds and deploys the site |
| [`crew models`](.github/workflows/crew-models.yml) | manually | makes missing concept art and standees on the free GPU quota |

## Project layout

```text
src/heist/              the crew (Python)
  orchestrator.py       first pass, event-driven rounds, provider chains, export to the site
  crew.py               members, roles, system prompts
  mcp_server.py         heist-mcp: the tools, filtered per role, with their checks and limits
  store.py              per-run SQLite (loot, drafts, audits, events) guarded by role triggers; seen.json
  sources.py            fetchers and parsers; follow-up search (arXiv, HF papers, HN, GitHub)
  comms.py              crew inboxes over build-mcp: grants, servers, reading as the orchestrator
  comms_admin.py        issues and revokes build-mcp credentials (runs in build-mcp's environment)
  failover.py           provider chains: pacing, quota detection, failover
  budget.py             token budget per member
  auth.py               per-run HMAC crew tokens
  brief.py              the brief's schema (pydantic), shared with the site
  live.py               Server-Sent Events of a running night (localhost)
  cli.py                heist run [--live] | targets | case
web/                    the site: Vite + TypeScript + three.js
  src/main.ts           the page: archive, replay controls, live mode
  src/scene.ts          phases (hideout → title card → heist → wrap) and the event choreography
  src/board.ts          the brief as a station board
  src/stage/            the 3D stage: renderer and post-processing, places, crew models, puppet skeletons,
                        procedural chibi fallback
  public/data/          published briefs, replays, archive index, crew.json
  public/models/        crew figurines (GLB), standees, manifest.json
scripts/                the crew art pipeline (crew_free.py, crew_triposr.py, crew_models.toml)
assets/crew/concepts/   concept art: the source of the standees and figurines
vendor/build-mcp/       git submodule: NDPT-LA/build-mcp, the message channels
tests/                  offline tests, including a whole night over real MCP stdio with scripted models
docs/                   crew-models.md, README images
```

## Testing

```bash
uv run pytest -q
```

[`tests/test_pipeline.py`](tests/test_pipeline.py) runs a whole night offline:

- a local HTTP server stands in for an official site;
- scripted fake clients stand in for the models;
- the tools run in real `heist-mcp` and `build-mcp` processes, through harness's MCP client.

In that night, a scout stashes, the fence clears, and the fixer drafts and sends a scout on a follow-up. The
auditor flags, the scout answers, the fixer revises and the auditor approves.
[`tests/test_security.py`](tests/test_security.py) attacks each access-control layer directly. CI also
type-checks and builds the site.

## Credits

- Agent runtime: [harness](https://github.com/NDPT-LA/harness). Message channels:
  [build-mcp](https://github.com/NDPT-LA/build-mcp).
- Concept art: [FLUX.1-schnell](https://huggingface.co/black-forest-labs/FLUX.1-schnell) by Black Forest Labs
  (Apache-2.0).
- 3D figurines: [TripoSR](https://github.com/VAST-AI-Research/TripoSR) by Stability AI and Tripo AI (MIT);
  optionally [TRELLIS.2](https://huggingface.co/spaces/microsoft/TRELLIS.2) by Microsoft (MIT).
- Cut-outs: [rembg](https://github.com/danielgatis/rembg) (MIT).
- Rendering: [three.js](https://threejs.org) (MIT).
- Fonts: Be Vietnam Pro and Space Mono (SIL Open Font License).
- The crew's designs are original to this project, and the night-train banner is the author's own.

## License

[MIT](LICENSE) © NDPT-LA. Third-party models and tools keep their own licences (see [Credits](#credits)).
