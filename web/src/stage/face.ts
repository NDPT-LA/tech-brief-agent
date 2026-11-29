// Painted anime faces: eyes, brows, mouth and blush drawn on a canvas and laid on a patch of sphere that
// follows the head's own sculpt, so the face reads as drawn on the head (a cel-shaded look) rather than
// as separate beads. Each face comes in four expressions the rig swaps between: open, blink, happy, cross.
import * as T from "three";
import { LOOK, toon } from "./meshes";

export type FaceKind = "open" | "blink" | "happy" | "cross";

export interface FaceStyle {
  iris: string; // iris colour (the member's signature, usually)
  skin: string;
  lash?: string;
  tilt?: number; // eye tilt: negative = sharp, upturned outer corner
  gaze?: number; // eye height scale
  brow?: number; // brow angle: negative = determined
  smile?: number; // resting mouth curve
  blush?: number; // 0..1
  eyes?: boolean; // false: eyes hidden (a visor)
  round?: boolean; // softer, rounder eyes
}

// The patch of the unit sphere the face is painted on (three's sphere: x = sin(a)·sinθ, y = cosθ).
const PHI = .82; // ± around the front
const THETA0 = .82; // from the top
const THETA_SPAN = 1.5;
const SIZE = 512;

function toCanvas(x: number, y: number): [number, number] {
  const theta = Math.acos(T.MathUtils.clamp(y, -.999, .999));
  const a = Math.asin(T.MathUtils.clamp(x / Math.sin(theta), -1, 1));
  return [(a + PHI) / (2 * PHI) * SIZE, (theta - THETA0) / THETA_SPAN * SIZE];
}

function eye(g: CanvasRenderingContext2D, cx: number, cy: number, side: number, s: FaceStyle, kind: FaceKind) {
  const w = s.round ? 70 : 64;
  const h = 86 * (s.gaze ?? 1);
  const lash = s.lash ?? "#1b1230";
  g.save();
  g.translate(cx, cy);
  g.rotate((s.tilt ?? 0) * side * -1);
  g.lineCap = "round";
  g.lineJoin = "round";
  if (kind === "blink") {
    g.strokeStyle = lash;
    g.lineWidth = 13;
    g.beginPath();
    g.moveTo(-w, 8);
    g.quadraticCurveTo(0, 40, w, 8);
    g.stroke();
    g.lineWidth = 8;
    g.beginPath();
    g.moveTo(side * w * .95, 10);
    g.lineTo(side * (w + 20), -6);
    g.stroke();
    g.restore();
    return;
  }
  if (kind === "happy") {
    g.strokeStyle = lash;
    g.lineWidth = 14;
    g.beginPath();
    g.moveTo(-w, 22);
    g.quadraticCurveTo(0, -46, w, 22);
    g.stroke();
    g.restore();
    return;
  }
  if (LOOK === "toy") {
    // a toy figure's eye: a glossy dark oval, its colour showing low down, a big catch-light, a fine lash
    const ew = w * .82;
    const eh = h * 1.02;
    const base = new T.Color(s.iris);
    const glass = g.createLinearGradient(0, -eh, 0, eh);
    glass.addColorStop(0, "#" + base.clone().multiplyScalar(.12).getHexString());
    glass.addColorStop(.55, "#" + base.clone().multiplyScalar(.32).getHexString());
    glass.addColorStop(1, "#" + base.clone().multiplyScalar(.75).getHexString());
    g.fillStyle = glass;
    g.beginPath();
    g.ellipse(0, 8, ew, eh, 0, 0, Math.PI * 2);
    g.fill();
    g.fillStyle = "#ffffff";
    g.beginPath();
    g.ellipse(-ew * .28, -eh * .32, ew * .34, eh * .27, -.35, 0, Math.PI * 2);
    g.fill();
    g.globalAlpha = .85;
    g.beginPath();
    g.arc(ew * .32, eh * .4, ew * .14, 0, Math.PI * 2);
    g.fill();
    g.globalAlpha = 1;
    g.strokeStyle = lash;
    g.lineWidth = 6;
    g.beginPath();
    g.moveTo(-ew * 1.15, -eh * .45);
    g.quadraticCurveTo(0, -eh * 1.25, ew * 1.15, -eh * .45);
    g.stroke();
    g.restore();
    return;
  }
  // white
  g.fillStyle = "#fffaf7";
  g.beginPath();
  g.ellipse(0, 2, w, h, 0, 0, Math.PI * 2);
  g.fill();
  // iris: dark at the top, the colour, light at the bottom
  const iris = g.createLinearGradient(0, -h, 0, h);
  const base = new T.Color(s.iris);
  iris.addColorStop(0, "#" + base.clone().multiplyScalar(.35).getHexString());
  iris.addColorStop(.45, "#" + base.getHexString());
  iris.addColorStop(1, "#" + base.clone().lerp(new T.Color("#ffffff"), .55).getHexString());
  g.fillStyle = iris;
  g.beginPath();
  g.ellipse(side * 3, 6, w * .82, h * .9, 0, 0, Math.PI * 2);
  g.fill();
  // pupil
  g.fillStyle = "#" + base.clone().multiplyScalar(.18).getHexString();
  g.beginPath();
  g.ellipse(side * 3, 10, w * .38, h * .46, 0, 0, Math.PI * 2);
  g.fill();
  // ring at the bottom of the iris
  g.strokeStyle = "#" + base.clone().lerp(new T.Color("#ffffff"), .75).getHexString();
  g.lineWidth = 5;
  g.beginPath();
  g.ellipse(side * 3, 6, w * .68, h * .76, 0, Math.PI * .2, Math.PI * .8);
  g.stroke();
  // highlights
  g.fillStyle = "#ffffff";
  g.beginPath();
  g.ellipse(-w * .32, -h * .34, w * .27, h * .22, -.4, 0, Math.PI * 2);
  g.fill();
  g.beginPath();
  g.arc(w * .34, h * .36, w * .12, 0, Math.PI * 2);
  g.fill();
  // upper lash line: thick, with a flick at the outer corner
  g.strokeStyle = lash;
  g.lineWidth = 17;
  g.beginPath();
  g.moveTo(-w * 1.05, -h * .28);
  g.quadraticCurveTo(0, -h * 1.22, w * 1.05, -h * .28);
  g.stroke();
  g.lineWidth = 11;
  g.beginPath();
  g.moveTo(side * w * .9, -h * .45);
  g.lineTo(side * (w + 22), -h * .74);
  g.stroke();
  // lower lash, light
  g.globalAlpha = .55;
  g.lineWidth = 5;
  g.beginPath();
  g.moveTo(-w * .55, h * 1.02);
  g.quadraticCurveTo(0, h * 1.14, w * .55, h * 1.02);
  g.stroke();
  g.restore();
}

function paint(s: FaceStyle, kind: FaceKind): HTMLCanvasElement {
  const canvas = document.createElement("canvas");
  canvas.width = canvas.height = SIZE;
  const g = canvas.getContext("2d")!;
  const ink = s.lash ?? "#1b1230";
  const skinDark = "#" + new T.Color(s.skin).multiplyScalar(.55).getHexString();

  // blush
  const blush = s.blush ?? .45;
  if (blush > 0) {
    for (const side of [-1, 1]) {
      const [bx, by] = toCanvas(side * .56, -.3);
      const glow = g.createRadialGradient(bx, by, 2, bx, by, 46);
      glow.addColorStop(0, `rgba(255, 120, 150, ${.55 * blush})`);
      glow.addColorStop(1, "rgba(255, 120, 150, 0)");
      g.fillStyle = glow;
      g.beginPath();
      g.ellipse(bx, by, 48, 28, 0, 0, Math.PI * 2);
      g.fill();
      if (blush > .6) {  // hatch marks, a classic chibi touch
        g.strokeStyle = `rgba(230, 90, 120, ${.7 * blush})`;
        g.lineWidth = 4;
        for (const dx of [-14, 0, 14]) {
          g.beginPath();
          g.moveTo(bx + dx - 6, by + 8);
          g.lineTo(bx + dx + 6, by - 8);
          g.stroke();
        }
      }
    }
  }

  if (s.eyes !== false) {
    for (const side of [-1, 1]) {
      const [ex, ey] = toCanvas(side * (LOOK === "toy" ? .43 : .4), LOOK === "toy" ? -.1 : -.02);
      eye(g, ex, ey, side, s, kind);
      // brows
      const [bx, by] = toCanvas(side * .4, .46);
      const angle = kind === "cross" ? -.45 : (s.brow ?? -.1);
      g.save();
      g.translate(bx, by + (kind === "cross" ? 12 : 0));
      g.rotate(-angle * side);
      g.strokeStyle = ink;
      g.lineCap = "round";
      g.lineWidth = LOOK === "toy" ? 7 : 11;
      g.beginPath();
      g.moveTo(-42, 6);
      g.quadraticCurveTo(0, -10, 42, 3);
      g.stroke();
      g.restore();
    }
  }

  // nose: a hint of shade only
  const [nx, ny] = toCanvas(0, -.3);
  g.fillStyle = skinDark;
  g.globalAlpha = .45;
  g.beginPath();
  g.ellipse(nx, ny, 6, 4, 0, 0, Math.PI * 2);
  g.fill();
  g.globalAlpha = 1;

  // mouth
  const [mx, my] = toCanvas(0, -.5);
  g.strokeStyle = "#4a1a2c";
  g.lineCap = "round";
  g.lineWidth = 8;
  if (kind === "happy") {
    g.fillStyle = "#7a2440";
    g.beginPath();
    g.moveTo(mx - 30, my - 8);
    g.quadraticCurveTo(mx, my + 42, mx + 30, my - 8);
    g.closePath();
    g.fill();
    g.fillStyle = "#ff8fa8";
    g.beginPath();
    g.ellipse(mx, my + 13, 14, 7, 0, 0, Math.PI * 2);
    g.fill();
  } else if (kind === "cross") {
    g.beginPath();
    g.moveTo(mx - 22, my + 8);
    g.quadraticCurveTo(mx, my - 12, mx + 22, my + 8);
    g.stroke();
  } else {
    const smile = s.smile ?? .08;
    g.beginPath();
    g.moveTo(mx - 22, my);
    g.quadraticCurveTo(mx, my + 60 * smile, mx + 22, my);
    g.stroke();
  }
  return canvas;
}

// Face patches sculpted like the head they sit on; cached per sculpt.
const patches = new Map<string, T.BufferGeometry>();

export function facePatch(key: string, sculpt?: (geometry: T.BufferGeometry) => void) {
  const existing = patches.get(key);
  if (existing) return existing;
  const geometry = new T.SphereGeometry(1, 40, 32, Math.PI / 2 - PHI, 2 * PHI, THETA0, THETA_SPAN);
  sculpt?.(geometry);
  geometry.scale(1.012, 1.012, 1.012); // just above the skin
  patches.set(key, geometry);
  return geometry;
}

export interface Face {
  mesh: T.Mesh;
  set(kind: FaceKind): void;
}

export function paintFace(style: FaceStyle, geometry: T.BufferGeometry): Face {
  const maps = Object.fromEntries((["open", "blink", "happy", "cross"] as FaceKind[]).map(kind => {
    const map = new T.CanvasTexture(paint(style, kind));
    map.colorSpace = T.SRGBColorSpace;
    map.anisotropy = 4;
    return [kind, map];
  })) as Record<FaceKind, T.CanvasTexture>;
  const material = toon("#ffffff");
  material.map = maps.open;
  material.transparent = true;
  material.alphaTest = .02;
  material.depthWrite = false;
  material.polygonOffset = true;
  material.polygonOffsetFactor = -2;
  const mesh = new T.Mesh(geometry, material);
  mesh.renderOrder = 2;
  mesh.userData.noOutline = true;
  let current: FaceKind = "open";
  return {
    mesh,
    set(kind) {
      if (kind === current) return;
      current = kind;
      material.map = maps[kind];
    },
  };
}
