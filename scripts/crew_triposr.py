"""Turn the crew's standees into 3D figurines on this computer with TripoSR (MIT): free, no GPU quota.

Setup, once (Python 3.11; the first run downloads the stabilityai/TripoSR weights, 1.7 GB):
  git clone https://github.com/VAST-AI-Research/TripoSR ~/TripoSR
  uv venv ~/TripoSR/.venv --python 3.11
  uv pip install --python ~/TripoSR/.venv torch omegaconf==2.3.0 einops==0.7.0 transformers==4.35.0 \\
      huggingface-hub==0.17.3 "trimesh>=4.4" PyMCubes scipy "rembg[cpu]" imageio pillow
Run, from the repo root (CPU is enough: about a minute per member):
  ~/TripoSR/.venv/bin/python scripts/crew_triposr.py --triposr ~/TripoSR [ids...]

Input: the member's standee, web/public/models/sprites/<id>.png (crew_free.py sprite).
Output: web/public/models/<id>.glb, coloured per vertex, listed in the manifest with "source": "triposr".
TRELLIS.2 (crew_free.py model <id>) makes sharper, textured models when the free quota allows; they replace these.
"""

from __future__ import annotations

import argparse
import sys
import time
import tomllib
import types
from pathlib import Path

import numpy as np
from PIL import Image

sys.path.insert(0, str(Path(__file__).resolve().parent))
from crew_free import CONFIG, ROOT, SITE, optimise, publish

WORK = ROOT / "runs" / "crew-triposr"


def board(member: str) -> Image.Image:
    """The standee on TripoSR's grey, filling 85% of a square: what TripoSR's own preprocessing makes."""
    sprite = Image.open(SITE / "sprites" / f"{member}.png").convert("RGBA")
    sprite = sprite.crop(sprite.getchannel("A").getbbox())
    side = round(max(sprite.size) / .85)
    square = Image.new("RGBA", (side, side))
    square.paste(sprite, ((side - sprite.width) // 2, (side - sprite.height) // 2))
    rgba = np.asarray(square.resize((512, 512), Image.LANCZOS), dtype=np.float32) / 255
    rgb = rgba[..., :3] * rgba[..., 3:] + (1 - rgba[..., 3:]) * .5
    return Image.fromarray(np.round(rgb * 255).astype(np.uint8))


def mcubes_shim() -> None:
    """TripoSR imports torchmcubes, a C++/CUDA build; PyMCubes does the same job on any machine."""
    try:
        import torchmcubes  # noqa: F401
    except ImportError:
        import mcubes
        import torch

        def marching_cubes(level, threshold):  # torchmcubes' contract: vertices as (z, y, x)
            vertices, faces = mcubes.marching_cubes(level.detach().cpu().numpy(), threshold)
            return (torch.from_numpy(vertices[:, ::-1].astype(np.float32)),
                    torch.from_numpy(faces.astype(np.int64)))

        shim = types.ModuleType("torchmcubes")
        shim.marching_cubes = marching_cubes
        sys.modules["torchmcubes"] = shim


def load(triposr: Path, weights: str, device: str):
    mcubes_shim()
    sys.path.insert(0, str(triposr))
    from tsr.system import TSR

    model = TSR.from_pretrained(weights, config_name="config.yaml", weight_name="model.ckpt")
    model.renderer.set_chunk_size(8192)
    return model.to(device)


def figurine(model, image: Image.Image, resolution: int, device: str):
    import torch
    import trimesh

    with torch.no_grad():
        codes = model([image], device=device)
    mesh = model.extract_mesh(codes, True, resolution=resolution)[0]
    turn = trimesh.transformations.rotation_matrix
    mesh.apply_transform(turn(-np.pi / 2, [1, 0, 0]))  # TripoSR's frame -> glTF's: Y up...
    mesh.apply_transform(turn(-np.pi / 2, [0, 1, 0]))  # ...and the face toward +Z
    trimesh.smoothing.filter_taubin(mesh, iterations=6)  # smooths the marching-cubes steps, keeps the volume
    if mesh.volume < 0:
        mesh.invert()  # normals out
    # TripoSR predicts image colours (sRGB); glTF vertex colours are linear, or the figure renders washed out
    srgb = mesh.visual.vertex_colors[:, :3] / 255
    linear = np.where(srgb <= .04045, srgb / 12.92, ((srgb + .055) / 1.055) ** 2.4)
    mesh.visual.vertex_colors = np.column_stack([np.round(linear * 255), np.full(len(linear), 255)]).astype(np.uint8)
    return mesh


def main() -> None:
    p = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    p.add_argument("ids", nargs="*", help="members (default: every member with a standee)")
    p.add_argument("--triposr", type=Path, required=True, help="the TripoSR checkout")
    p.add_argument("--weights", default="stabilityai/TripoSR", help="a model id, or a local snapshot folder")
    p.add_argument("--resolution", type=int, default=320, help="marching-cubes grid: detail against file size")
    p.add_argument("--device", default="cpu")
    args = p.parse_args()
    crew = tomllib.loads(CONFIG.read_text(encoding="utf-8"))["crew"]
    ids = args.ids or [m for m in crew if (SITE / "sprites" / f"{m}.png").exists()]
    unknown = [m for m in ids if m not in crew]
    if unknown:
        sys.exit(f"unknown member(s) {unknown}")
    missing = [m for m in ids if not (SITE / "sprites" / f"{m}.png").exists()]
    if missing:
        sys.exit(f"no standee yet for {missing}: run crew_free.py concept and sprite first")
    model = load(args.triposr, args.weights, args.device)
    WORK.mkdir(parents=True, exist_ok=True)
    for member in ids:
        start = time.monotonic()
        image = board(member)
        image.save(WORK / f"{member}-input.png")
        mesh = figurine(model, image, args.resolution, args.device)
        raw = WORK / f"{member}.glb"
        mesh.export(raw, include_normals=True)
        optimise(raw, SITE / f"{member}.glb")
        publish(member, model="triposr")
        print(f"  {member}: {SITE / f'{member}.glb'} ({len(mesh.faces):,} triangles, "
              f"{time.monotonic() - start:.0f}s)", flush=True)


if __name__ == "__main__":
    main()
