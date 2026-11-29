# tech-brief-agent · NIGHT LINE

**A crew of agents that lifts the day's AI news from official sources and posts it as a daily brief, replayed as a pixel-art heist on a night train.**

Every morning, four scouts work 27 official sources (lab blogs, research blogs, arXiv, Hugging Face Daily Papers, GitHub releases of the frameworks and MCP SDKs). A fence verifies and dedupes what they bring back, and a fixer writes the brief. The site shows the brief on a station board and replays the night's job, event by event, inside a train car.

Topics: LLMs, agents and agent harnesses, RAG, MCP, ML, deep learning, research, inference infra and tooling.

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
| **KITSU** | lab infiltrator | frontier labs | OpenAI, Anthropic, Google DeepMind, Google AI, Meta AI, Mistral, Qwen |
| **DOC** | paper thief | research | HF Daily Papers, arXiv (RAG, agents), Google Research, Microsoft Research, BAIR |
| **PATCH** | code pickpocket | models & frameworks | Hugging Face blog, transformers, vLLM, Ollama, PyTorch, LlamaIndex, LangGraph |
| **GHOST** | netrunner | MCP & harnesses | MCP spec + Python/TS SDKs, Claude Code, Codex CLI, Gemini CLI, GitHub Blog AI |
| **MOTH** | fence | verification | checks domain + HTTP status, dedupes, drops low-value items |
| **VEGA** | fixer | editor | writes the brief: title, TL;DR, entries, sign-off |

The characters are original pixel designs. Their sprite grids live in [`web/src/sprites.json`](web/src/sprites.json).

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

By default the crew runs on **Gemini's free tier**: the scouts use `gemini-3.5-flash` and the fence and fixer use `gemini-3.8-flash`. The free tier allows about 20 requests per day per model, so the prompts make each member batch its tool calls (all `case_target` calls in one turn, all `stash_loot` calls in the next), and the fence and fixer get their loot inline in the task. A run takes about 20 requests, so one run a day fits. Each role has a **failover chain** in `[roles]`: when a model's daily quota runs out (429) or the model is not served (403/404), the next model in the chain takes over for the rest of the run, for every crew member ([`failover.py`](src/heist/failover.py)). Add more free models to the chains for more headroom. To use Claude instead, point `[roles]` at the `fast` / `editor` providers, set `parallel = 4` and add `ANTHROPIC_API_KEY`.

## Deploy (GitHub Actions)

1. Add the repository secret `GEMINI_API_KEY` (or `ANTHROPIC_API_KEY` with the Claude roles).
2. Settings → Pages → Source: **GitHub Actions**.
3. `daily heist` runs at 06:00 Vietnam time (or manually from the Actions tab). It commits the brief and `seen.json`, then deploys the site. `pages` redeploys whenever `web/` changes.

## Project layout

```text
src/heist/
  sources.py       fetchers + parsers (feed, arxiv, hf_papers, github_releases, html_index), article reader
  store.py         per-run SQLite (loot + events), seen.json
  mcp_server.py    HeistTools (logic) + heist-mcp server (role-filtered tools)
  crew.py          crew, roles, system prompts
  orchestrator.py  phases, harness agents, export to the site
  failover.py      switch models when one runs out of quota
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
