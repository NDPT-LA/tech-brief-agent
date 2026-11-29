import * as T from "three";
import { CREW_INFO, type CrewId } from "../crew";
import { ease } from "../choreography";
import { dress, LOOKS } from "./wardrobe";
import { tailoredArm, tailoredLeg } from "./tailoring";
import { shapeHair } from "./hair";
import { buildGear } from "./gear";
import type { Action } from "../types";
import { batchRigidMeshes, box, glow, inkOutlines, orb, part, toon as metal } from "./meshes";
import { facePatch, paintFace, type Face, type FaceKind } from "./face";

const fabric = metal("#22233b");
const boot = metal("#141629");
const black = metal("#14142a");
const silver = metal("#d7deef");
const shadowCanvas = document.createElement("canvas");
shadowCanvas.width = shadowCanvas.height = 48;
const shadowPaint = shadowCanvas.getContext("2d")!;
const falloff = shadowPaint.createRadialGradient(24, 24, 2, 24, 24, 24);
falloff.addColorStop(0, "#070620ad");
falloff.addColorStop(.5, "#07062066");
falloff.addColorStop(1, "#07062000");
shadowPaint.fillStyle = falloff;
shadowPaint.fillRect(0, 0, 48, 48);
const shadowMap = new T.CanvasTexture(shadowCanvas);
shadowMap.colorSpace = T.SRGBColorSpace;
const shadowMaterial = new T.MeshBasicMaterial({ map: shadowMap, transparent: true, depthWrite: false });

type Pair<TValue> = [TValue, TValue];
type Limb = { upper: T.Group; lower: T.Group };
export interface Rig {
  root: T.Group;
  heading: T.Group;
  body: T.Group;
  head: T.Group;
  eyes: T.Group;
  gear?: T.Group;
  face?: Face;
  arms: Pair<Limb>;
  legs: Pair<Limb>;
}

const FACE: Record<CrewId, string> = {
  kitsu: "#fdc2be", doc: "#e8ad89", patch: "#bc805f", ghost: "#946453", lens: "#eebfa7",
  riot: "#ba7771", wire: "#c89473", moth: "#d497ae", vega: "#e5a08f", noir: "#8d574c",
};

// Lower-face shape and expression are independent of the chibi head proportions.
const expressions = {
  kitsu: { jaw: .65, cheek: .035, brow: -.14, gaze: .93, smile: .16 },
  doc: { jaw: .88, cheek: .022, brow: .14, gaze: .76, smile: .05 },
  patch: { jaw: .79, cheek: .06, brow: -.15, gaze: 1.02, smile: .23 },
  ghost: { jaw: .80, cheek: .015, brow: -.13, gaze: .86, smile: 0 },
  lens: { jaw: .67, cheek: .028, brow: .05, gaze: 1.05, smile: .08 },
  riot: { jaw: .74, cheek: .056, brow: -.23, gaze: .90, smile: .29 },
  wire: { jaw: .70, cheek: .015, brow: -.08, gaze: .76, smile: .07 },
  moth: { jaw: .62, cheek: .036, brow: .14, gaze: .88, smile: .14 },
  vega: { jaw: .83, cheek: .04, brow: -.23, gaze: .76, smile: .04 },
  noir: { jaw: .85, cheek: .024, brow: .11, gaze: .81, smile: -.06 },
} as const;

const faces = new Map<CrewId, T.SphereGeometry>();

function sculptFace(id: CrewId) {
  const existing = faces.get(id);
  if (existing) return existing;
  const geometry = new T.SphereGeometry(1, 32, 24);
  sculpt(geometry, id);
  faces.set(id, geometry);
  return geometry;
}

// The jaw and cheek shaping of a member's face, applied to the head and to the face painted on it.
function sculpt(geometry: T.BufferGeometry, id: CrewId) {
  const { jaw, cheek } = expressions[id];
  const position = geometry.getAttribute("position");
  for (let i = 0; i < position.count; i++) {
    const y = position.getY(i);
    const z = position.getZ(i);
    const chin = ease((-y - .28) / .65);
    const cheekbone = Math.exp(-((y + .12) ** 2) / .072);
    const outline = 1 - (1 - jaw) * .45 * chin + cheek * cheekbone;
    position.setXYZ(i, position.getX(i) * outline, y + chin * .039, z * (1 + .042 * chin));
  }
  geometry.computeVertexNormals();
}

const BLUSH: Partial<Record<CrewId, number>> = { kitsu: .85, patch: .8, moth: .8, lens: .55, riot: .5 };
const ROUND_EYES = new Set<CrewId>(["doc", "lens", "patch", "moth"]);

interface Appearance {
  coat: string;
  skin: string;
  hair: string;
  style?: "beanie" | "curls" | "cap";
}

export function buildChibi(id: CrewId) {
  return buildCharacter(id, {
    coat: LOOKS[id].coat, skin: FACE[id],
    hair: id === "doc" || id === "lens" ? "#c8ccdc" : ["ghost", "wire", "vega", "noir"].includes(id) ? "#222039" : CREW_INFO[id].color,
  }, id);
}

export function buildCivilian(name: string, appearance: Appearance) {
  return buildCharacter(name, appearance);
}

function buildCharacter(name: string, look: Appearance, id?: CrewId): Rig {
  const design = id ? LOOKS[id] : undefined;
  const shoe = design ? metal(design.boots, .46) : boot;
  const signal = id ? CREW_INFO[id].color : look.coat;
  const accent = metal(look.coat, .58);
  const trim = metal(new T.Color(look.coat).lerp(new T.Color("#f0ddff"), .28), .43);
  const pulse = id ? glow(signal) : trim;
  const skin = metal(look.skin, .77);
  const cheek = metal(new T.Color(look.skin).lerp(new T.Color("#e97896"), .37), .8);
  const hair = metal(look.hair);
  const hairLight = metal(new T.Color(look.hair).lerp(new T.Color("#ffffff"), new T.Color(look.hair).getHSL({ h: 0, s: 0, l: 0 }).l < .3 ? .2 : .32));
  const root = new T.Group();
  root.name = name;
  if (design) root.scale.set(1, design.height, 1);
  const shadow = part(root, new T.PlaneGeometry(1.66, 1.4), shadowMaterial, 0, .018, .015);
  shadow.rotation.x = -Math.PI / 2;

  const heading = new T.Group();
  const body = new T.Group();
  root.add(heading);
  heading.add(body);
  if (design) dress(body, design, accent, signal);
  else {
    orb(body, accent, 0, 1.055, 0, .385, .34, .28);
    box(body, fabric, 0, .72, 0, .665, .22, .52, true);
    box(body, fabric, 0, 1.047, .25, .23, .61, .095, true);
    box(body, silver, 0, .98, .306, .032, .29, .022, true);
    box(body, trim, -.231, 1.08, .284, .137, .079, .034, true);
    box(body, pulse, -.23, 1.095, .303, .087, .029, .015, true);
    box(body, trim, 0, .79, .287, .117, .072, .038, true);
    for (const side of [-1, 1]) {
      box(body, trim, .210 * side, 1.27, .244, .123, .24, .069, true).rotation.z = -.39 * side;
      box(body, accent, .34 * side, 1.19, .089, .166, .30, .40, true);
    }
  }

  const head = new T.Group();
  head.position.set(0, design ? 1.50 : 1.69, .045);
  body.add(head);
  if (design) head.scale.set(1.29 * design.face, 1.21 / Math.sqrt(design.face), 1.11);
  orb(head, hair, 0, .075, -.055, .57, .506, .468);
  const expression = id ? expressions[id] : undefined;
  if (id) part(head, sculptFace(id), skin, 0, -.033, .091, .477, .436, .387);
  else orb(head, skin, 0, -.033, .091, .477, .436, .387);
  const eyes = new T.Group(); // kept for accessories that move with the gaze
  eyes.position.y = -.058;
  head.add(eyes);
  for (const side of [-1, 1]) {
    orb(head, skin, side * .463, -.060, .072, .083, .113, .08);
    orb(head, cheek, side * .496, -.07, .127, .025, .058, .020);
  }
  // the painted face: eyes, brows, mouth and blush on a patch that follows the sculpt
  const face = paintFace({
    iris: id ? signal : "#6a4a72", skin: look.skin,
    tilt: design?.eye ?? 0, gaze: expression?.gaze ?? 1, brow: expression?.brow ?? -.1,
    smile: expression?.smile ?? .08, blush: id ? BLUSH[id] ?? .3 : .3,
    eyes: id !== "ghost", round: id ? ROUND_EYES.has(id) : true,
  }, id ? facePatch(id, geometry => sculpt(geometry, id)) : facePatch("plain"));
  face.mesh.position.set(0, -.033, .091);
  face.mesh.scale.set(.477, .436, .387);
  head.add(face.mesh);
  if (!id && !look.style) {
    orb(head, hairLight, -.227, .272, .267, .233, .145, .183).rotation.z = .38;
  }

  switch (id) {
    case "kitsu":
      for (const side of [-1, 1]) {
        const ear = part(head, new T.ConeGeometry(.17, .37, 3), hair, side * .351, .489, -.05);
        ear.rotation.z = side * -.19;
        orb(head, fabric, side * .512, -.026, .064, .106, .154, .126);
        orb(head, pulse, side * .537, -.026, .123, .063);
      }
      for (const side of [-1, 1]) {
        part(head, new T.ConeGeometry(.075, .183, 3), glow("#ffc2e4"), side * .353, .518, .064).rotation.z = -.19 * side;
      }
      break;
    case "doc":
      for (const side of [-1, 1]) {
        orb(head, silver, side * .175, -.212, .412, .197, .064, .06).rotation.z = side * .19;
        box(head, fabric, side * .183, -.025, .471, .252, .118, .050, true);
        box(head, pulse, side * .183, -.025, .500, .203, .067, .017, true);
      }
      break;
    case "patch":
      box(head, fabric, -.48, -.11, .13, .096, .220, .24, true);
      break;
    case "ghost":
      orb(head, black, 0, -.059, -.07, .59, .51, .47);
      orb(head, metal("#212342", .25), 0, -.025, .352, .438, .209, .169);
      for (const side of [-1, 1]) {
        box(head, pulse, side * .15, -.014, .510, .24, .055, .023, true).rotation.z = -.18 * side;
        orb(head, pulse, side * .411, -.042, .409, .039, .048, .036);
      }
      orb(head, trim, -.109, .085, .502, .153, .018, .014).rotation.z = .13;
      break;
    case "lens":
      for (const side of [-1, 1]) {
        orb(head, fabric, side * .186, .066, .416, .157, .154, .110);
        orb(head, pulse, side * .186, .068, .504, .103, .101, .049);
        orb(head, glow("#263d80"), side * .186, .068, .536, .053);
      }
      break;
    case "wire":
      orb(head, fabric, -.52, -.035, .073, .11, .151, .126);
      box(head, pulse, -.38, -.111, .42, .235, .035, .043, true).rotation.z = -.33;
      break;
    case "moth":
      for (const side of [-1, 1]) orb(head, pulse, .168 * side, .25, .33, .118, .1, .075);
      break;
    case "noir":
      orb(head, trim, 0, .36, -.062, .398, .24, .362);
      box(head, fabric, 0, .292, .088, .813, .09, .604, true).rotation.z = -.08;
      // a brass monocle: a ring with clear glass, the eye visible behind it
      part(head, new T.TorusGeometry(.118, .016, 10, 32), metal("#c9a35a", .35), -.197, -.07, .5);
      part(head, new T.CircleGeometry(.11, 28), new T.MeshPhysicalMaterial({
        color: "#dff3ff", transparent: true, opacity: .22, roughness: .05, clearcoat: 1, depthWrite: false,
      }), -.197, -.07, .512);
      part(head, new T.CylinderGeometry(.006, .006, .35, 6), metal("#c9a35a", .35), -.28, -.24, .47).rotation.z = .4;
      box(body, pulse, .248, 1.14, .326, .08, .124, .023, true);
      break;
    case "vega":
      for (const side of [-1, 1]) {
        box(body, accent, side * .324, 1.319, -.057, .17, .34, .42, true).rotation.z = side * -.39;
      }
      break;
  }

  if (id) shapeHair(head, id, hair, hairLight);

  if (look.style === "beanie") {
    orb(head, accent, 0, .274, -.07, .551, .331, .449);
    orb(head, trim, 0, .147, -.034, .567, .093, .456);
    orb(head, trim, -.08, .581, -.12, .106);
  } else if (look.style === "cap") {
    orb(head, accent, 0, .252, -.035, .523, .298, .441);
    orb(head, trim, 0, .172, .368, .44, .063, .277);
  } else if (look.style === "curls") {
    for (let i = 0; i < 7; i++) {
      const angle = i * Math.PI / 3;
      orb(head, i % 2 ? hair : hairLight, Math.sin(angle) * .34, .321 + Math.cos(angle) * .06,
        Math.cos(angle) * .32 - .05, .229, .205, .193);
    }
  }

  const arms = [-1, 1].map(side => {
    const upper = new T.Group();
    upper.position.set(side * .43 * (design?.shoulder ?? 1), 1.24, -.008);
    body.add(upper);
    const lower = new T.Group();
    lower.position.y = -.244;
    upper.add(lower);
    tailoredArm(upper, lower, accent, trim, id === "patch" ? trim : skin, side);
    return { upper, lower };
  }) as Pair<Limb>;

  const legs = [-1, 1].map(side => {
    const upper = new T.Group();
    upper.position.set(side * .205, .68, 0);
    body.add(upper);
    const lower = new T.Group();
    lower.position.y = -.288;
    upper.add(lower);
    tailoredLeg(upper, lower, fabric, shoe, trim, pulse);
    return { upper, lower };
  }) as Pair<Limb>;

  const gear = id ? buildGear(id, signal) : undefined;
  if (gear) body.add(gear);
  if (design) {
    // Scale the outfit and joint hierarchies together, keeping the sole near y=0.
    for (const piece of body.children) {
      if (piece === head) continue;
      piece.position.x *= .92;
      piece.position.y *= .82;
      piece.scale.x *= .92;
      piece.scale.y *= .82;
    }
  }
  for (const group of [body, head, eyes]) batchRigidMeshes(group);
  for (const limb of [...arms, ...legs]) {
    batchRigidMeshes(limb.upper);
    batchRigidMeshes(limb.lower);
  }
  inkOutlines(heading);
  return { root, heading, body, head, eyes, gear, face, arms, legs };
}

const TOOL_GESTURES: Record<CrewId, [left: number, right: number, turn: number]> = {
  kitsu: [-.48, -1.67, -.13],
  doc: [-1.28, -1.16, .03],
  patch: [-.65, -1.28, .10],
  ghost: [-1.72, -.68, -.22],
  lens: [-1.34, -1.42, .05],
  riot: [-.42, -1.91, .18],
  wire: [-1.49, -.81, -.09],
  moth: [-1.43, -1.15, .10],
  vega: [-1.78, -.93, -.08],
  noir: [-.92, -1.44, -.16],
};

const GESTURES: Record<Action, [left: number, right: number, tilt: number, crouch: number]> = {
  enter: [-.32, -.24, .08, 0],
  approach: [-.43, -.27, .12, .01],
  seed: [-.56, -1.51, .08, .03],
  case: [-.79, -1.25, .14, .09],
  bust: [-1.06, -.97, -.38, .16],
  peek: [-1.19, -1.25, .20, .10],
  grab: [-.59, -1.78, .28, .105],
  exit: [-.27, -.50, .16, 0],
  verify: [-.98, -1.24, .09, .055],
  drop: [-.12, -1.73, -.16, .07],
  clear: [-1.35, -.54, .10, .05],
  search: [-1.06, -1.38, .17, .065],
  message: [-.38, -1.81, -.13, .03],
  draft: [-1.45, -1.12, .19, .085],
  flag: [-.57, -1.58, .13, .095],
  approve: [-1.14, -1.85, -.12, -.04],
  publish: [-2.28, -2.28, -.10, -.12],
};

/** Sit down (on a couch, a bench): legs forward, a little breathing sway. Apply after poseRig. */
export function sit(rig: Rig, clock: number) {
  rig.body.position.y = -.17 + Math.sin(clock * 1.65) * .012;
  rig.body.rotation.x = -.06;
  rig.legs.forEach(({ upper, lower }) => {
    upper.rotation.x = -1.3;
    lower.rotation.x = 1.3;
  });
  rig.arms.forEach(({ upper, lower }, i) => {
    upper.rotation.x = -.35;
    upper.rotation.z = (i ? 1 : -1) * .18;
    lower.rotation.x = -.45;
  });
}

// The face an action puts on.
const MOOD: Partial<Record<Action, FaceKind>> = {
  grab: "happy", clear: "happy", approve: "happy", publish: "happy", seed: "happy",
  bust: "cross", flag: "cross", drop: "cross",
};

export function poseRig(rig: Rig, id: CrewId | undefined, idle: number, gait: number, pace: number, action?: Action, p = 0) {
  const footfall = Math.sin(gait);
  const accent = action ? ease((p - .12) / .32) * (1 - ease((p - .69) / .31)) : 0;
  const windup = action ? ease(p / .13) * (1 - ease((p - .13) / .24)) : 0;
  const recover = action ? ease((p - .72) / .12) * (1 - ease((p - .84) / .16)) : 0;
  const impact = action === "grab" || action === "flag" || action === "publish"
    ? ease((p - .37) / .13) * (1 - ease((p - .50) / .21)) : 0;
  const [baseLeft, baseRight, tilt, crouch] = action ? GESTURES[action] : [0, 0, 0, 0];
  const [toolLeft, toolRight, turn] = id ? TOOL_GESTURES[id] : [baseLeft, baseRight, 0];
  const tool = action === "case" || action === "verify" || action === "seed" || action === "search";
  const left = tool ? toolLeft : baseLeft;
  const right = tool ? toolRight : baseRight;
  rig.body.position.y = Math.abs(footfall) * .105 * pace - crouch * accent + Math.sin(idle * 2) * .019;
  rig.body.rotation.x = tilt * accent + .11 * pace - windup * .11 + recover * .045;
  rig.body.rotation.z = footfall * .042 * pace;
  rig.head.rotation.x = (action === "peek" ? .25 : -.092) * accent + windup * .13 - impact * .09;
  if (rig.gear) {
    rig.gear.rotation.x = -footfall * pace * .16 + windup * .18 - accent * .13;
    rig.gear.rotation.z = Math.sin(gait + .7) * pace * .09 + recover * .07;
  }
  rig.head.rotation.y = Math.sin(idle * 1.7) * .055 + turn * accent;
  const blink = (idle % 4.6 - .40) / .077;
  const closed = Math.exp(-blink * blink);
  if (rig.face) {
    const mood: FaceKind = action && accent > .3 && MOOD[action] ? MOOD[action]! : closed > .5 ? "blink" : "open";
    rig.face.set(mood);
  } else {
    rig.eyes.scale.y = 1 - .90 * closed;
  }
  rig.arms.forEach(({upper, lower}, i) => {
    const side = i === 0 ? -1 : 1;
    upper.rotation.x = footfall * .66 * pace * side + (i === 0 ? left : right) * accent + .24 * windup - impact * (i ? .25 : .12);
    upper.rotation.z = side * (.125 + (action === "publish" ? .42 : .09) * accent);
    lower.rotation.x = -.155 - (.39 + Math.sin(p * 13 + i) * .10) * accent - .31 * windup;
  });
  rig.legs.forEach(({upper, lower}, i) => {
    const swing = footfall * (i === 0 ? 1 : -1) * pace;
    upper.rotation.x = .84 * swing - Math.max(0, crouch) * 2.1 * accent;
    lower.rotation.x = .86 * Math.max(0, swing) + Math.max(0, crouch) * 2.3 * accent;
  });
}
