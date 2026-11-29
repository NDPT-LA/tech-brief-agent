# tech-brief-agent · NIGHT LINE

**A crew of agents that lifts the day's AI news from official sources and posts it as a daily brief, replayed as a pixel-art heist on a night train.**

Every morning, seven scouts work 85 sources: the labs and model makers, research blogs, arXiv, Hugging Face Daily Papers, GitHub releases of the frameworks and MCP SDKs, computer-vision projects, community signals (Hacker News, Hugging Face trending, respected practitioners' blogs and newsletters) and the tech press. A fence verifies and dedupes what they bring back, and a fixer writes the brief. The site shows the brief on a station board and replays the night's job, event by event, inside a train car.

Every source has a tier. **Official** sources (the maker itself) are ground truth. **Community** and **press** items are leads, taken only when they carry real news or a substantial analysis. When the same story arrives from several places, the fence keeps the most primary source.

Topics: LLMs, agents and agent harnesses, RAG, MCP, ML, deep learning, computer vision and multimodal, research, inference infra and tooling, industry.

## How it works

```text
             cron 06:00 (UTC+7) · GitHub Actions
                          │
                   heist run (orchestrator)
                          │
   ┌──────────────┬───────┴──────┬──────────────┐        phase 1: in parallel
 KITSU          DOC           PATCH          GHOST       harness.Agent ×4 (scout model)
 labs           research      frameworks     MCP/harness
   │              │              │              │
   └──── heist-mcp (one stdio process per member) ──┘    list_targets · case_target · read_article · stash_loot
                          │
                  runs/<day>/heist.db  ◀── fetchers (RSS/Atom, arXiv, HF, GitHub, index pages): plain code, no LLM
                          │
                        MOTH (fence)                     phase 2: verify_loot · mark_duplicate · drop_loot · clear_loot
                          │
                        VEGA (fixer)                     phase 3: publish_brief (editor model)
                          │
     web/public/data/briefs/<day>.json + heists/<day>.json ──▶ Vite site ──▶ GitHub Pages
```

- **Fetching is code, judging is the model.** Fetchers return links exactly as the source published them. `publish_brief` takes loot ids and fills in each URL, source and date from the store, so a model cannot invent a link.
- **Each member gets only its role's tools.** The orchestrator registers just those MCP tools in the member's [harness](https://github.com/NDPT-LA/harness) agent and refuses anything else. Every tool result from the web is marked as untrusted data in the prompts and results.
- **Memory across days.** `data/seen.json` (committed) records every URL already cased, so a story is reported once. Index pages without dates (Anthropic, Meta AI, Mistral) are "seeded" on the first visit: existing links are memorised, and only new ones are reported later.
- **The replay is the real event log.** Every tool call appends an event (`approach`, `case`, `grab`, `verify`, `drop`, `clear`, `publish`, …). The site animates those events.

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
| **VEGA** | fixer | editor | writes the brief: title, TL;DR, entries, sign-off |

Not included: Reddit (blocks unauthenticated clients, including GitHub's runners), X/Twitter (no open API), and sites without a feed or a parseable index (x.ai, OpenCV, The Batch).

The characters are original pixel designs. Each run also writes [`web/public/data/crew.json`](web/public/data/crew.json): every member with its role, colour and sources, for the site.

## Access control

Every crew member gets only what its role needs, enforced in layers, so that one failing layer is caught by the next:

| Layer | Where | What it enforces |
| --- | --- | --- |
| Tools per role | `build_server` + the agent's registry and approver | a scout's server has no `clear_loot` or `publish_brief`; the agent has no other tools at all (no shell, no files) |
| Crew tokens | [`auth.py`](src/heist/auth.py) | each run creates a key (mode 0600); a `heist-mcp` process starts only with an HMAC token for its member and role, and every token is revoked when the run ends |
| Checks in the tools | [`mcp_server.py`](src/heist/mcp_server.py) | scouts case only their own targets and stash only their own loot; the fence drops, dedupes and clears only stashed loot; the fixer sees and publishes only cleared loot, once; `read_article` and `verify_loot` take loot ids, never URLs |
| Hard limits | `Limits` in the server, from `heist.toml` | stash per scout, reads per member, cleared items per run, stories per brief |
| The database | triggers in [`store.py`](src/heist/store.py) | each connection acts as one member; SQLite refuses writes outside its role (loot moves only `cased → stashed` by its owner, `stashed → cleared/dropped` by the fence, text untouched), nothing is deleted, the event log is append-only and per member |
| Token budget | [`budget.py`](src/heist/budget.py), `[budget]` in `heist.toml` | a member that spends its budget is stopped before its next request |
| Untrusted content | prompts and tool results | everything from the web is marked as data, never instructions |

Over stdio the orchestrator spawns every server itself, so the tokens guard against other processes and mistakes rather than code running as the same user. They are ready for an HTTP transport, where they would travel in an `Authorization` header.

## Run it locally

Requires Python 3.11+, [uv](https://docs.astral.sh/uv/) and Node 20+.

```bash
uv sync
cp .env.example .env            # add GEMINI_API_KEY (free: aistudio.google.com/apikey)

uv run heist targets            # list the sources
uv run heist case openai        # fetch one source, no model, nothing stored
uv run heist run                # the whole job → web/public/data/
uv run heist run --ignore-seen  # re-report everything in the window (testing)

cd web && npm install && npm run dev
```

Models and limits are set in [`heist.toml`](heist.toml). Providers use harness's format, so any Anthropic model works, as does any OpenAI-compatible endpoint (Ollama, Gemini, OpenRouter, …). Sources are listed in [`targets.toml`](targets.toml).

By default the crew runs on **Gemini's free tier**: the scouts use `gemini-3.5-flash` and the fence and fixer use `gemini-3.8-flash`. The free tier allows about 20 requests per day per model, so the prompts make each member batch its tool calls (all `case_target` calls in one turn, all `stash_loot` calls in the next), and the fence and fixer get their loot inline in the task. A run takes about 25 requests (three per scout, five for the fence and fixer). Each role has a **failover chain** in `[roles]`: when a model's daily quota runs out (429) or the model is not served (403/404), the next model in the chain takes over for the rest of the run, for every crew member ([`failover.py`](src/heist/failover.py)). Add more free models to the chains for more headroom. To use Claude instead, point `[roles]` at the `fast` / `editor` providers, set `parallel = 4` and add `ANTHROPIC_API_KEY`.

## Deploy (GitHub Actions)

1. Add the repository secret `GEMINI_API_KEY` (or `ANTHROPIC_API_KEY` with the Claude roles).
2. Settings → Pages → Source: **GitHub Actions**.
3. `daily heist` runs at 06:00 Vietnam time (or manually from the Actions tab). It commits the brief and `seen.json`, then deploys the site. `pages` redeploys whenever `web/` changes.

## Project layout

```text
src/heist/
  sources.py       fetchers + parsers (feed, arxiv, hf_papers, github_releases, html_index, hn, hf_trending)
  store.py         per-run SQLite (loot + events), seen.json
  mcp_server.py    HeistTools (logic) + heist-mcp server (role-filtered tools)
  crew.py          crew, roles, system prompts
  orchestrator.py  phases, harness agents, export to the site
  failover.py      switch models when one runs out of quota
  budget.py        token budget per crew member
  auth.py          per-run crew tokens for heist-mcp
  brief.py         brief schema (pydantic), shared with the site
  cli.py           heist run | targets | case
web/               Vite + TypeScript site: train scene (canvas), station board
tests/             offline tests, including the whole job over real MCP stdio with scripted models
```

## Tests

```bash
uv run pytest -q
```

`tests/test_pipeline.py` runs the full job offline. A local HTTP server stands in for an official site, scripted fake clients stand in for Claude, and the tools run in real `heist-mcp` processes through harness's MCP client.

## License

MIT
