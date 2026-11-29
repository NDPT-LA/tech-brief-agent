# Crew models

How the crew's look is made, for free: concept art → paper standees on the site right away → 3D models a
little each day, which replace the standees as they arrive.

The designs are the crew's own. Use other people's art only as a mood reference, never as an input or a
design: a downloaded image or model has an owner.

## Pipeline (no cost)

| Step | Tool | Licence | Where it runs | Output |
| --- | --- | --- | --- | --- |
| Concept art | [FLUX.1-schnell](https://huggingface.co/spaces/black-forest-labs/FLUX.1-schnell) | Apache-2.0 | Hugging Face ZeroGPU (free quota) | `assets/crew/concepts/<id>.png` |
| Cut-out | [rembg](https://github.com/danielgatis/rembg) (`isnet-general-use`) | MIT | locally / in Actions | `web/public/models/sprites/<id>.png` + portrait `web/src/assets/chibi-<id>.webp` |
| 3D model | [TRELLIS.2](https://huggingface.co/spaces/microsoft/TRELLIS.2) | MIT | Hugging Face ZeroGPU (free quota) | `web/public/models/<id>.glb` |

```bash
# HF_TOKEN in .env: a free Hugging Face account, Settings → Access Tokens → Read
uv run --with gradio_client --with truststore --with pillow python scripts/crew_free.py concept kitsu
uv run --with pillow --with "rembg[cpu]" python scripts/crew_free.py sprite kitsu
uv run --with gradio_client --with truststore python scripts/crew_free.py model kitsu
```

- The free GPU quota covers roughly one or two models a day. The **crew models** workflow
  (`.github/workflows/crew-models.yml`, daily, needs the `HF_TOKEN` repository secret) does the next steps
  that fit, commits them and redeploys the site.
- Prompts live in `scripts/crew_models.toml` (shared style + one brief per member). Don't let brand logos
  into the art: name the object "unbranded" in the brief and regenerate with another `--seed` if one slips in.
- `web/public/models/manifest.json` lists what exists per member: `sprite` (standee), `file` (GLB). A member
  with a model is drawn in 3D (as a figurine: toy-like hops and tilts, no rig needed); with only a sprite,
  as a paper standee; with neither, as the procedural chibi.

## Your own models

Any `.glb` works too (Blender, VRoid → glTF, an image-to-3D tool): put it in `web/public/models/<id>.glb`,
add `"file": "<id>.glb"` to the member's manifest entry. Rigged models with clips named `idle`, `walk`,
`run`, `type`, `cheer`, `angry`, `talk`, `sit` are animated by those clips; set `"yaw"` (degrees) if the
model doesn't face +Z. Use meshopt compression if you compress (Draco is not supported).

## Shared style (prefix every prompt with this)

> Chibi 3D character, about 2.5 heads tall, big head, small body, cute anime face with large glossy eyes and simple small mouth, soft hand-painted / cel-shaded textures, clean readable silhouette, cyberpunk night-city streetwear with small glowing neon accents, chunky sneakers or boots, full body, front view, standing in A-pose with arms slightly away from the body, plain neutral background, game-ready character, original design.

Negative (if the tool takes one): *realistic proportions, photorealistic skin, text, logos, watermark, extra limbs, weapons, guns, existing franchise characters*.

## The crew

Signature colour = the colour the site uses for the member (neon accents, eyes).

| id | Name · role | Brief (append to the shared style) |
| --- | --- | --- |
| `kitsu` | KITSU · lab infiltrator | Young woman, long bright pink hair in two low twin-tails with a fringe, **fox-ear shaped tech visor-headset** with cyan glowing strips, magenta cropped racer jacket with high collar, dark shorts over black leggings, purple boots. Confident grin. Signature **#ff4fa3**, accents cyan. |
| `doc` | DOC · paper thief | Older man, swept-back silver-white hair and a big white moustache, rectangular amber-glowing reading glasses, long ochre field coat with many pockets full of paper scrolls and data cards, holds a tablet. Kind, curious face. Signature **#ffb347**. |
| `patch` | PATCH · code pickpocket | Short energetic teen, fluffy lime-green curly hair, green utility jacket with tool pouches, a chunky wrist computer on one arm, fingerless gloves, teal boots. Mischievous smile. Signature **#7dff5a**. |
| `ghost` | GHOST · netrunner | Tall, calm, face mostly hidden by a **dark hood and a wide glowing cyan visor** across the eyes, navy padded shell jacket with cable details, small backpack deck with antenna. Mysterious. Signature **#3ff2ff**. |
| `lens` | LENS · optics thief | Petite, short white-silver hair, **round binocular goggles** with blue lenses on the forehead or eyes, pale blue flight jacket, a small drone hovering on the shoulder (or a camera rig). Curious, wide-eyed. Signature **#c7a3ff**. |
| `riot` | RIOT · street informant | Lively, messy short orange-blonde hair swept to one side, oversized orange bomber jacket covered in patches and stickers, holds a phone, earbuds. Loud cheerful expression. Signature **#ff9d3b**. |
| `wire` | WIRE · wiretapper | Sharp-dressed, dark hair with a side part and one ear covered by a sleek headphone, teal slim suit jacket over a dark turtleneck, a slim recorder / mic clipped on the lapel. Cool, observant. Signature **#8ad0ff**. |
| `moth` | MOTH · fence | Soft-spoken appraiser, long lavender hair with blunt fringe, flowing purple mantle-cape over a fitted outfit, a **jeweller's loupe** on a chain, gloves. Gentle half-smile. Signature **#9b6bff**. |
| `vega` | VEGA · fixer (leader) | Charismatic boss, dark slicked hair with a few loose strands, long crimson trench coat with high collar and gold buttons, a small earpiece, holographic notebook in hand. Determined, slightly smug. Signature **#ff3b4f**. |
| `noir` | NOIR · inspector (auditor) | Meticulous detective, dark hair under a **soft-brim detective hat**, pale lilac inspector coat with belt, a brass **monocle with a glass lens** (not covering the whole eye), magnifying glass. Serious, one raised brow. Signature **#f5e6c8**. |
