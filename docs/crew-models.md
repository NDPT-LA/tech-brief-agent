# Crew models: briefs for AI 3D generation

How to make the crew's 3D models with an image-to-3D tool (Meshy, Tripo, Rodin, …) so they drop into the site.

The designs below are the crew's own. Use other people's art only as a mood reference, never as the input image or the design: a downloaded image or model has an owner.

## Workflow

1. **Concept image first.** Generate a front-view concept for each member from the shared style + the member's brief (any image model). Keep the ten in one style: same prompt prefix, same proportions. Regenerate until the face and silhouette read well at small size.
2. **Image → 3D.** Feed the concept to the 3D tool. Pick the stylised / cartoon option if there is one.
3. **Budget.** Remesh to **15k–25k triangles** and **one 1024–2048 px texture** (base colour; normal map optional). 200k-face models are far too heavy for ten characters on a web page.
4. **Rig + animate.** Use the tool's auto-rig (humanoid), or upload to Mixamo. Export these clips, named exactly:
   `idle`, `walk`, `run`, `interact` (reaching / picking something up), `type` (working at a terminal), `cheer`, `angry` (or a head shake), `sit` (lounging, for the hideout). Missing clips are fine: the site falls back to `idle`.
5. **Export** binary glTF (`.glb`), Y-up, facing +Z. Size and position don't matter: the site scales the model to the crew's height and stands it on the floor. Use meshopt compression (`gltfpack -cc`) if you compress; Draco is not supported.
6. **Drop in** `web/public/models/<id>.glb` (`kitsu.glb`, `doc.glb`, …) and add the id to `web/public/models/manifest.json` (`["kitsu", "doc"]`). A member without a model keeps the procedural one. Materials are cel/satin-shaded to match the stage; textures are kept.
7. **Licence.** Check the tool's terms for the plan you used: many free tiers publish under CC BY (credit required) or keep rights for themselves. Put the credit line in `web/public/models/CREDITS.md`.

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

## Checklist before dropping a model in

- [ ] facing +Z, humanoid rig
- [ ] 15k–25k triangles, one texture ≤ 2048 px, file ≤ 3 MB
- [ ] clips named as above (at least `idle` and `walk`)
- [ ] licence allows a public repository; credit added to `CREDITS.md`
- [ ] id added to `web/public/models/manifest.json`
