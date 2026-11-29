# tech-brief-agent · NIGHT LINE

**A crew of agents that lifts the day's AI news from official sources and posts it as a daily brief, replayed as a 3D chibi heist at a cyberpunk train station.**

Every morning, seven scouts work 85 sources: the labs and model makers, research blogs, arXiv, Hugging Face Daily Papers, GitHub releases of the frameworks and MCP SDKs, computer-vision projects, community signals (Hacker News, Hugging Face trending, respected practitioners' blogs and newsletters) and the tech press. A fence verifies and dedupes what they bring back, and a fixer writes the brief. The site shows the brief on a station board and replays the night's job, event by event, on a 3D night-train platform.

Every source has a tier. **Official** sources (the maker itself) are ground truth. **Community** and **press** items are leads, taken only when they carry real news or a substantial analysis. When the same story arrives from several places, the fence keeps the most primary source.

Topics: LLMs, agents and agent harnesses, RAG, MCP, ML, deep learning, computer vision and multimodal, research, inference infra and tooling, industry.

## How it works

```text
                     cron 06:00 (UTC+7) · GitHub Actions · heist run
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

- **A crew, not a chain of prompts.** Each activation is a fresh [harness](https://github.com/NDPT-LA/harness) agent with its own context, role, tools and permissions. The agents never share a transcript; they share the store and talk over [build-mcp](https://github.com/NDPT-LA/build-mcp) inboxes. The orchestrator only wakes up whoever has work: mail, loot to check, a draft to write or to audit.
- **Feedback loops.** VEGA sends scouts on follow-ups (the paper behind a release, the community's reaction, the official source behind a press report); their finds go through MOTH like any loot. NOIR audits every draft against what the loot and the articles say; VEGA answers with a new version, and entries still flagged at the end stay off the board.
- **Fetching is code, judging is the model.** Fetchers return links exactly as the source published them. `publish_brief` takes loot ids and fills in each URL, source and date from the store, so a model cannot invent a link.
- **Memory across days.** `data/seen.json` (committed) records every URL already cased, so a story is reported once. Pages and feeds without dates are "seeded" on the first visit.
- **The replay is the real event log.** Tool calls and messages append events (`case`, `grab`, `verify`, `clear`, `draft`, `flag`, `approve`, `message`, `publish`, …). The site animates them.

## Models and quotas

Each role has a **chain of providers** in [`heist.toml`](heist.toml). Providers without an API key are skipped. The scouts' chain is rotated per scout, so they start on different providers and no single free quota carries the night. Each provider is paced to its `rpm`, shared by every member using it. When a provider runs out of its daily quota (429), is not served (401/403/404) or cannot take a request (413), the next one in the chain takes over for the rest of the night ([`failover.py`](src/heist/failover.py)). The auditor starts on a different model family than the fixer, so the check is a second opinion. Budgets in `[budget]` cap each member's tokens for the night.

Free options as of late 2026 (from third-party trackers; check each console for your account's limits):

| Provider | Key | Free tier | Used for |
| --- | --- | --- | --- |
| Gemini | `GEMINI_API_KEY` | ~20 requests/day per Flash model, ~500 for Flash-Lite | every role (Flash-Lite carries the night) |
| Mistral | `MISTRAL_API_KEY` | Free mode no longer includes API access (402) as of late 2026; needs billing | off by default |
| Groq | `GROQ_API_KEY` | ~1000 requests/day, but ~8k tokens/minute: only small requests fit | scouts' fallback |
| Claude | `ANTHROPIC_API_KEY` | paid | end of every chain |

A night takes roughly 40–50 requests: three per scout, a few per round for the fence, fixer and auditor, and a few for follow-ups.

## The crew

|   | Role | Beat | Sources |
| --- | --- | --- | --- |
| **KITSU** | lab infiltrator | labs and model makers | OpenAI, Anthropic, Google DeepMind, Google AI, Google for Developers, Meta AI, Mistral, Qwen, Apple ML Research, Cohere, Ai2, Stability AI, Together AI |
| **DOC** | paper thief | research | HF Daily Papers, arXiv (RAG, agents), Google Research, Microsoft Research, BAIR, Amazon Science |
| **PATCH** | code pickpocket | training, serving, RAG stacks | Hugging Face blog, PyTorch (+ blog), transformers, vLLM, SGLang, Ollama, TRL, PEFT, Unsloth, diffusers, scikit-learn, LlamaIndex, LangGraph, Haystack, DSPy, Qdrant (+ blog), Weaviate, Pinecone |
| **GHOST** | netrunner | MCP, agents, coding agents | MCP spec, SDKs, registry and blog, OpenAI Agents SDK, Pydantic AI, CrewAI, Claude Code, Codex CLI, Gemini CLI, Cursor, Cline, OpenHands, LangChain blog, GitHub Blog AI, Copilot changelog |
| **LENS** | optics thief | computer vision | Ultralytics (releases + blog), Roboflow (supervision + blog), torchvision, arXiv cs.CV |
| **RIOT** | street informant | community *(community tier)* | Hacker News (≥150 points), HF trending models, Simon Willison, Latent Space, Interconnects, Import AI, Sebastian Raschka, Lilian Weng, Andrej Karpathy, Chip Huyen, Eugene Yan, Hamel Husain, Jay Alammar, The Gradient |
| **WIRE** | wiretapper | industry *(press tier + company blogs)* | TechCrunch AI, The Verge AI, Ars Technica AI, MIT Technology Review, NVIDIA, AWS ML, Microsoft AI, Databricks |
| **MOTH** | fence | verification | checks domain + HTTP status, dedupes (official > press > community), drops low-value items |
| **VEGA** | fixer | editor | drafts the brief (title, TL;DR, entries, sign-off), sends scouts on follow-ups, revises after the audit |
| **NOIR** | inspector | auditor | checks every draft against the loot and the articles; flags what does not hold up, or approves |

Not included: Reddit (blocks unauthenticated clients, including GitHub's runners), X/Twitter (no open API), and sites without a feed or a parseable index (x.ai, OpenCV, The Batch).

The WebGL replay animates the chibi crew through the train car. Exploration mode lets you walk through the car and platform with WASD or by tapping the ground, and drag to rotate the camera. Each run also writes [`web/public/data/crew.json`](web/public/data/crew.json): every member with its role, colour and sources, for the site.

## Access control

Every crew member gets only what its role needs, enforced in layers, so that one failing layer is caught by the next:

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

Over stdio the orchestrator spawns every server itself, so the tokens guard against other processes and mistakes rather than code running as the same user. They are ready for an HTTP transport, where they would travel in an `Authorization` header.

## Run it locally

Requires Python 3.11+, [uv](https://docs.astral.sh/uv/) and Node 20+.

```bash
git submodule update --init      # vendor/build-mcp: the crew's message channels
uv sync && uv sync --project vendor/build-mcp
cp .env.example .env            # add the keys you have (all optional; see Models and quotas)

uv run heist targets            # list the sources
uv run heist case openai        # fetch one source, no model, nothing stored
uv run heist run                # the whole job → web/public/data/
uv run heist run --ignore-seen  # re-report everything in the window (testing)

cd web && npm install && npm run dev
```

### Watch a night live

```bash
uv run heist run --live            # terminal 1: the night, streamed on http://127.0.0.1:8787
cd web && npm run dev              # terminal 2: open the site on localhost
```

On localhost the site looks for a live run first. While one is going on, the replay turns into a live view: each event plays as the crew writes it (the scene speeds up to catch up when many arrive at once), and the brief goes on the board when the night ends. [`live.py`](src/heist/live.py) tails the run's event log read-only and serves it as Server-Sent Events, on localhost only. `?live=PORT` picks another port.

Models and limits are set in [`heist.toml`](heist.toml). Providers use harness's format, so any Anthropic model works, as does any OpenAI-compatible endpoint (Ollama, Gemini, OpenRouter, …). Sources are listed in [`targets.toml`](targets.toml).


## Deploy (GitHub Actions)

1. Add the repository secrets you have: `GEMINI_API_KEY`, `MISTRAL_API_KEY`, `GROQ_API_KEY`, `ANTHROPIC_API_KEY` (each optional).
2. Settings → Pages → Source: **GitHub Actions**.
3. `daily heist` runs at 06:00 Vietnam time (or manually from the Actions tab). It commits the brief and `seen.json`, then deploys the site. `pages` redeploys whenever `web/` changes.

## Project layout

```text
src/heist/
  sources.py       fetchers + parsers (feed, arxiv, hf_papers, github_releases, html_index, hn, hf_trending),
                   follow-up search (arxiv, hf_papers, hn, github)
  store.py         per-run SQLite (loot + events), seen.json
  mcp_server.py    HeistTools (logic) + heist-mcp server (role-filtered tools)
  crew.py          crew, roles, system prompts
  orchestrator.py  first pass, event-driven rounds, provider chains, export to the site
  comms.py         crew inboxes over build-mcp: grants, servers, reading as the orchestrator
  comms_admin.py   issues/revokes build-mcp credentials (runs in build-mcp's environment)
  failover.py      switch models when one runs out of quota
  budget.py        token budget per crew member
  auth.py          per-run crew tokens for heist-mcp
  brief.py         brief schema (pydantic), shared with the site
  cli.py           heist run [--live] | targets | case
  live.py          Server-Sent Events of a running night, for the site (localhost)
vendor/build-mcp/  git submodule: NDPT-LA/build-mcp, the message channels
web/               Vite + TypeScript + three.js site: 3D station replay of the night, station board
tests/             offline tests, including the whole job over real MCP stdio with scripted models
```

## Tests

```bash
uv run pytest -q
```

`tests/test_pipeline.py` runs a whole night offline. A local HTTP server stands in for an official site, scripted fake clients stand in for the models, and the tools run in real `heist-mcp` and `build-mcp` processes through harness's MCP client: a scout stashes, the fence clears, the fixer drafts and sends a scout on a follow-up, the auditor flags, the scout answers, the fixer revises and the auditor approves. `tests/test_security.py` attacks each access-control layer directly.

## License

MIT
