# Crew models

How the crew's look is made, for free: concept art → a paper standee on the site right away → a 3D figurine
made on your own computer, which replaces the standee.

The designs are the crew's own. Use other people's art only as a mood reference, never as an input or a
design: a downloaded image or model has an owner.

## Pipeline (no cost)

| Step | Tool | Licence | Where it runs | Output |
| --- | --- | --- | --- | --- |
| Concept art | [FLUX.1-schnell](https://huggingface.co/spaces/black-forest-labs/FLUX.1-schnell) | Apache-2.0 | Hugging Face ZeroGPU (free quota) | `assets/crew/concepts/<id>.png` |
| Cut-out | [rembg](https://github.com/danielgatis/rembg) (`isnet-general-use`) | MIT | locally / in Actions | `web/public/models/sprites/<id>.png` + portrait `web/src/assets/chibi-<id>.webp` |
| 3D model | [TripoSR](https://github.com/VAST-AI-Research/TripoSR) | MIT | locally, on the CPU (~20 s a member) | `web/public/models/<id>.glb` |
| 3D model, sharper (optional) | [TRELLIS.2](https://huggingface.co/spaces/microsoft/TRELLIS.2) | MIT | Hugging Face ZeroGPU (free quota) | replaces `web/public/models/<id>.glb` |

```bash
# HF_TOKEN in .env: a free Hugging Face account, Settings → Access Tokens → Read
uv run --with gradio_client --with truststore --with pillow python scripts/crew_free.py concept noir
uv run --with pillow --with "rembg[cpu]" python scripts/crew_free.py sprite noir
~/TripoSR/.venv/bin/python scripts/crew_triposr.py --triposr ~/TripoSR noir   # setup: see the script's docstring
npm --prefix web run dev   # then look at it: /gallery.html?only=noir (&heading=180 for the back, &turn=1 to spin,
                           # &bones=1 for its puppet skeleton, &pace=.3 to walk it, &action=approve to cheer)
```

- The free GPU quota covers a few images a day; when it runs out (`ZeroGPU runs limit`), try again the next
  day. The **crew models** workflow (`.github/workflows/crew-models.yml`, started by hand, needs the `HF_TOKEN`
  repository secret) makes the missing concepts and standees, commits them and redeploys the site. The 3D
  model is made locally so it can be checked before it goes up.
- Anything held in front of the face is fused into it by TripoSR: keep props at the chest or lower in the brief.
- Once the TripoSR weights are cached, `HF_HUB_OFFLINE=1` runs it without the network.
- TripoSR turns the standee into a figure coloured per vertex: soft, toy-like, and it guesses the back.
  `crew_free.py model <id>` swaps in a TRELLIS.2 model (textured, sharper) when the quota allows; look at it
  in the gallery and set `"yaw"` in the manifest if it doesn't face the camera.
- Prompts live in `scripts/crew_models.toml` (shared style + one brief per member). Don't let brand logos
  into the art: name the object "unbranded" in the brief and regenerate with another `--seed` if one slips in.
- `web/public/models/manifest.json` lists what exists per member: `sprite` (standee), `file` (GLB) and its
  `source` (`triposr` / `trellis`). A member with a model is drawn in 3D; with only a sprite, as a paper
  standee; with neither, as the procedural chibi.
- A model without a skeleton (a figurine) gets a puppet's skeleton on the site (`web/src/stage/puppet.ts`),
  read from its shape: hips from the gap between the legs, an arm wherever a hand hangs apart from the body,
  the neck under the head. Its legs step, its arms swing (gently: an image-to-3D arm is fused to its side), its
  head nods, and the whole toy still hops and spins. A hand holding something in front keeps its arm still;
  legs hidden by a cape or a long coat keep the old hop. `"puppet": false` in the manifest turns it off.

## Your own models

Any `.glb` works too (Blender, VRoid → glTF, an image-to-3D tool): put it in `web/public/models/<id>.glb`,
add `"file": "<id>.glb"` to the member's manifest entry. Rigged models with clips named `idle`, `walk`,
`run`, `type`, `cheer`, `angry`, `talk`, `sit` are animated by those clips; set `"yaw"` (degrees) if the
model doesn't face +Z. Use meshopt compression if you compress (Draco is not supported).

## The crew

Their prompts are in `scripts/crew_models.toml`: `[style].concept` wraps each member's `brief`. The signature
colour is the one the site uses for the member (neon accents, eyes).

| id | Name · role | Signature |
| --- | --- | --- |
| `kitsu` | KITSU · lab infiltrator | `#ff4fa3` |
| `doc` | DOC · paper thief | `#ffb347` |
| `patch` | PATCH · code pickpocket | `#7dff5a` |
| `ghost` | GHOST · netrunner | `#3ff2ff` |
| `lens` | LENS · optics thief | `#c7a3ff` |
| `riot` | RIOT · street informant | `#ff9d3b` |
| `wire` | WIRE · wiretapper | `#8ad0ff` |
| `moth` | MOTH · fence | `#9b6bff` |
| `vega` | VEGA · fixer (leader) | `#ff3b4f` |
| `noir` | NOIR · inspector (auditor) | `#f5e6c8` |
