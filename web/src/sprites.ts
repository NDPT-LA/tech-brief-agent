// Pixel chibi sprites, composed from the grids in sprites.json.
import data from "./sprites.json";

export type Pose = "idle" | "grab" | "cheer";
export type Legs = "stand" | "stride";

interface Spec {
  hair: string;
  eyes: string;
  pal: Record<string, string>;
}

type HairDef = { sides: boolean; rows: string[] };

export const [SPRITE_W, SPRITE_H] = data.size as [number, number];

export const CREW_INFO: Record<string, { name: string; title: string; color: string }> = {
  kitsu: { name: "KITSU", title: "lab infiltrator", color: "#ff4fa3" },
  doc: { name: "DOC", title: "paper thief", color: "#ffb347" },
  patch: { name: "PATCH", title: "code pickpocket", color: "#7dff5a" },
  ghost: { name: "GHOST", title: "netrunner", color: "#3ff2ff" },
  moth: { name: "MOTH", title: "fence", color: "#9b6bff" },
  vega: { name: "VEGA", title: "fixer", color: "#ff3b4f" },
};

export const SCOUTS = ["kitsu", "doc", "patch", "ghost"];

function rows(spec: Spec, pose: Pose, legs: Legs): string[] {
  const hair = (data.hair as Record<string, HairDef>)[spec.hair];
  let eyes = [...(data.eyes as Record<string, string[]>)[spec.eyes]];
  let face = [...data.face];
  if (hair.sides) {
    const side = (r: string) =>
      r.slice(0, 3) + (r[3] === "S" ? "H" : r[3]) + r.slice(4, 12) + (r[12] === "S" ? "H" : r[12]) + r.slice(13);
    eyes = eyes.map(side);
    face = [side(face[0]), ...face.slice(1)];
  }
  const body = (data.body as Record<Pose, string[]>)[pose];
  const leg = (data.legs as Record<Legs, string[]>)[legs];
  return [...hair.rows, ...eyes, ...face, ...body, ...leg];
}

const cache = new Map<string, HTMLCanvasElement>();

function render(key: string, spec: Spec, pose: Pose, legs: Legs, flip: boolean): HTMLCanvasElement {
  const id = `${key}:${pose}:${legs}:${flip}`;
  const hit = cache.get(id);
  if (hit) return hit;
  const c = document.createElement("canvas");
  c.width = SPRITE_W;
  c.height = SPRITE_H;
  const g = c.getContext("2d")!;
  const base = data.base as Record<string, string>;
  rows(spec, pose, legs).forEach((r, y) => {
    [...r].forEach((ch, x) => {
      if (ch === ".") return;
      g.fillStyle = spec.pal[ch] ?? base[ch] ?? "#f0f";
      g.fillRect(flip ? SPRITE_W - 1 - x : x, y, 1, 1);
    });
  });
  cache.set(id, c);
  return c;
}

export function crewSprite(id: string, pose: Pose = "idle", legs: Legs = "stand", flip = false) {
  const spec = (data.crew as Record<string, Spec>)[id] ?? (data.crew as Record<string, Spec>).kitsu;
  return render(id, spec, pose, legs, flip);
}

export function npcSprite(i: number, flip = false) {
  const npcs = data.npc as Spec[];
  return render(`npc${i % npcs.length}`, npcs[i % npcs.length], "idle", "stand", flip);
}

/** A crew member's portrait as a crisp, scaled canvas element (for the board). */
export function avatar(id: string, scale = 2): HTMLCanvasElement {
  const src = crewSprite(id);
  const c = document.createElement("canvas");
  c.width = SPRITE_W * scale;
  c.height = 13 * scale; // head and shoulders
  const g = c.getContext("2d")!;
  g.imageSmoothingEnabled = false;
  g.drawImage(src, 0, 0, SPRITE_W, 13, 0, 0, c.width, c.height);
  c.className = "avatar";
  c.title = `${CREW_INFO[id]?.name ?? id} · ${CREW_INFO[id]?.title ?? ""}`;
  return c;
}
