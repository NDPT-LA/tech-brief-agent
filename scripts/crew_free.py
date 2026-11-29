"""Make the crew's 3D models for free, with open models on Hugging Face Spaces (ZeroGPU).

  uv run --with gradio_client --with truststore python scripts/crew_free.py concept [ids...] [--seed N]
      a concept image per member with FLUX.1-schnell (Apache-2.0): assets/crew/concepts/<id>.png
  uv run --with pillow --with "rembg[cpu]" python scripts/crew_free.py sprite [ids...]
      the concept cut out (rembg, offline): a paper standee for the site and the member's portrait
  uv run --with gradio_client --with truststore python scripts/crew_free.py model [ids...] [--seed N]
      the concept turned into a textured 3D model with TRELLIS.2 (MIT): web/public/models/<id>.glb + manifest
  ... crew_free.py daily
      the next steps that fit today's free quota: missing concepts (and their standees), then models

Prompts: scripts/crew_models.toml (the member briefs). Set HF_TOKEN in .env (a free Hugging Face account,
read token) for a usable daily GPU quota; without it the anonymous quota covers about one model a day.
Models come out as static figurines: the site animates them as toys (hops, bobs, tilts), no rig needed.
Until a member has a model, the site shows the standee.
"""

from __future__ import annotations

import argparse
import contextlib
import json
import os
import shutil
import subprocess
import sys
import tomllib
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
CONFIG = ROOT / "scripts" / "crew_models.toml"
CONCEPTS = ROOT / "assets" / "crew" / "concepts"
SITE = ROOT / "web" / "public" / "models"
WORK = ROOT / "runs" / "crew-free"
CREDIT = ("Crew concept art made with FLUX.1-schnell (Apache-2.0) from the prompts in scripts/crew_models.toml, "
          "cut out with rembg; 3D models made from it with Microsoft TRELLIS.2 (MIT).")
PORTRAITS = ROOT / "web" / "src" / "assets"



CONCEPT_STYLE = ("3D render of a single chibi vinyl toy figure, full body, front view, centered, standing straight "
                 "with arms slightly away from the body, plain light grey background, soft studio lighting, cute "
                 "stylised character, about 2.5 heads tall with a big round head and large expressive eyes. {brief} "
                 "Cyberpunk streetwear. Matte painted finish, clean silhouette, no text, no logo.")


def load_dotenv() -> None:
    env = ROOT / ".env"
    if env.exists():
        for line in env.read_text().splitlines():
            line = line.split("#", 1)[0].strip()
            if "=" in line and line.split("=", 1)[1].strip():
                key, value = line.split("=", 1)
                os.environ.setdefault(key.strip(), value.strip())


def client(space: str):
    import truststore  # the OS trust store: works behind TLS-inspecting proxies

    truststore.inject_into_ssl()
    from gradio_client import Client

    return Client(space, token=os.environ.get("HF_TOKEN") or None, verbose=False)


def concept(member: str, brief: str, seed: int) -> Path:
    from PIL import Image

    flux = client("black-forest-labs/FLUX.1-schnell")
    image, _ = flux.predict(prompt=CONCEPT_STYLE.format(brief=" ".join(brief.split())), seed=seed,
                            randomize_seed=False, width=768, height=1024, num_inference_steps=4, api_name="/infer")
    path = image["path"] if isinstance(image, dict) else image
    CONCEPTS.mkdir(parents=True, exist_ok=True)
    out = CONCEPTS / f"{member}.png"
    Image.open(path).convert("RGB").save(out)
    return out


def optimise(src: Path, dst: Path) -> None:
    dst.parent.mkdir(parents=True, exist_ok=True)
    cmd = ["npx", "--yes", "@gltf-transform/cli", "optimize", str(src), str(dst),
           "--compress", "meshopt", "--texture-compress", "webp", "--texture-size", "1024"]
    try:
        subprocess.run(cmd, check=True, capture_output=True, text=True, timeout=600, cwd=ROOT / "web")
    except (subprocess.CalledProcessError, FileNotFoundError, subprocess.TimeoutExpired) as exc:
        detail = str(getattr(exc, "stderr", "") or exc).strip()[-160:]
        print(f"    optimise skipped ({detail}); publishing the original")
        shutil.copyfile(src, dst)


def model(member: str, seed: int) -> Path:
    src = CONCEPTS / f"{member}.png"
    if not src.exists():
        sys.exit(f"{member}: no concept yet; run `concept {member}` first")
    from gradio_client import handle_file

    trellis = client("microsoft/TRELLIS.2")
    with contextlib.suppress(Exception):  # older versions start the session on their own
        trellis.predict(api_name="/start_session")
    pre = trellis.predict(input=handle_file(str(src)), api_name="/preprocess_image")
    trellis.predict(image=handle_file(pre["path"] if isinstance(pre, dict) else pre), seed=seed,
                    resolution="1024", api_name="/image_to_3d")
    _, download = trellis.predict(decimation_target=30000, texture_size=1024, api_name="/extract_glb")
    WORK.mkdir(parents=True, exist_ok=True)
    raw = WORK / f"{member}.glb"
    shutil.copyfile(download if isinstance(download, str) else download["path"], raw)
    optimise(raw, SITE / f"{member}.glb")
    publish(member, model=True)
    return SITE / f"{member}.glb"


def sprite(member: str) -> Path:
    """Cut the concept out of its background: the standee, and a head-and-shoulders portrait for the crew cards."""
    from PIL import Image
    from rembg import new_session, remove

    src = CONCEPTS / f"{member}.png"
    if not src.exists():
        sys.exit(f"{member}: no concept yet; run `concept {member}` first")
    cut = remove(Image.open(src).convert("RGB"), session=new_session("isnet-general-use"), post_process_mask=True)
    cut = cut.crop(cut.getchannel("A").point(lambda a: 255 if a > 24 else 0).getbbox())
    pad = 6
    board = Image.new("RGBA", (cut.width + pad * 2, cut.height + pad * 2), (0, 0, 0, 0))
    board.paste(cut, (pad, pad))
    board = board.resize((round(board.width * 640 / board.height), 640), Image.LANCZOS)
    out = SITE / "sprites" / f"{member}.png"
    out.parent.mkdir(parents=True, exist_ok=True)
    board.save(out, optimize=True)
    side = min(board.width, int(board.height * .46))
    left = (board.width - side) // 2
    board.crop((left, 0, left + side, side)).resize((144, 144), Image.LANCZOS).save(
        PORTRAITS / f"chibi-{member}.webp", "WEBP", quality=88)
    publish(member, sprite=f"sprites/{member}.png")
    return out


def publish(member: str, *, sprite: str | None = None, model: bool = False) -> None:
    path = SITE / "manifest.json"
    manifest = json.loads(path.read_text()) if path.exists() else []
    if isinstance(manifest, list):
        manifest = {"version": 2, "models": [{"id": i} for i in manifest]}
    order = list(tomllib.loads(CONFIG.read_text())["crew"])
    entry = next((m for m in manifest["models"] if m["id"] == member), {"id": member})
    models = [m for m in manifest["models"] if m["id"] != member]
    if sprite:
        entry["sprite"] = sprite
    if model:  # the standee stays listed: the site falls back to it if the model fails to load
        entry.update({"file": f"{member}.glb", "figurine": True, "yaw": entry.get("yaw", 0)})
    models.append(entry)
    manifest["models"] = sorted(models, key=lambda m: order.index(m["id"]) if m["id"] in order else 99)
    manifest["credit"] = CREDIT
    path.write_text(json.dumps(manifest, indent=1, ensure_ascii=False) + "\n")
    (SITE / "CREDITS.md").write_text(f"# Crew models\n\n{CREDIT}\n")


def main() -> None:
    p = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    p.add_argument("command", choices=["concept", "sprite", "model", "daily"])
    p.add_argument("ids", nargs="*")
    p.add_argument("--seed", type=int, default=7)
    args = p.parse_args()
    load_dotenv()
    crew = tomllib.loads(CONFIG.read_text(encoding="utf-8"))["crew"]
    ids = args.ids or list(crew)
    unknown = [m for m in ids if m not in crew]
    if unknown:
        sys.exit(f"unknown member(s) {unknown}")
    if args.command == "daily":  # what today's free quota allows, in order: concepts, then models
        jobs = [("concept", m) for m in ids if not (CONCEPTS / f"{m}.png").exists()]
        jobs += [("model", m) for m in ids if not (SITE / f"{m}.glb").exists()]
    else:
        jobs = [(args.command, m) for m in ids]
    for command, member in jobs:
        try:
            if command == "concept":
                print(f"  {member}: {concept(member, crew[member]['brief'], args.seed)}", flush=True)
                if args.command == "daily":
                    print(f"  {member}: standee {sprite(member)}", flush=True)
            elif command == "sprite":
                print(f"  {member}: {sprite(member)}", flush=True)
            else:
                print(f"  {member}: {model(member, args.seed)}", flush=True)
        except Exception as exc:  # quota, a busy space: report and go on, or stop when the quota is spent
            message = str(exc)
            print(f"  {member}: {type(exc).__name__}: {message[:240]}", flush=True)
            if "quota" in message.lower() or "limit" in message.lower():
                print("  out of GPU quota for today; the rest waits for tomorrow", flush=True)
                break


if __name__ == "__main__":
    main()
