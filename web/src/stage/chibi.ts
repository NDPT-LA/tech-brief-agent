import * as T from "three";
import { CREW_INFO, type CrewId } from "../crew";
import type { Action } from "../types";
import { batchRigidMeshes, box, glow, metal, orb, part } from "./meshes";

const fabric = metal("#22233b");
const boot = metal("#141629");
const black = metal("#14142a");
const silver = metal("#d7deef");
const white = glow("#fff3fd");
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
  arms: Pair<Limb>;
  legs: Pair<Limb>;
}

const FACE: Record<CrewId, string> = {
  kitsu: "#fdc2be", doc: "#e8ad89", patch: "#bc805f", ghost: "#946453", lens: "#eebfa7",
  riot: "#ba7771", wire: "#c89473", moth: "#d497ae", vega: "#e5a08f", noir: "#8d574c",
};

interface Appearance {
  coat: string;
  skin: string;
  hair: string;
  style?: "beanie" | "curls" | "cap";
}

const jacketColors: Record<CrewId, string> = {
  kitsu: "#9a245b", doc: "#a15b34", patch: "#407a54", ghost: "#1e4677", lens: "#526696",
  riot: "#a34c38", wire: "#34586c", moth: "#684799", vega: "#992f46", noir: "#665d74",
};

export function buildChibi(id: CrewId) {
  return buildCharacter(id, {
    coat: jacketColors[id], skin: FACE[id],
    hair: id === "doc" || id === "lens" ? "#c8ccdc" : ["ghost", "wire", "vega", "noir"].includes(id) ? "#222039" : CREW_INFO[id].color,
  }, id);
}

export function buildCivilian(name: string, appearance: Appearance) {
  return buildCharacter(name, appearance);
}

function buildCharacter(name: string, look: Appearance, id?: CrewId): Rig {
  const signal = id ? CREW_INFO[id].color : look.coat;
  const accent = metal(look.coat, .58);
  const trim = metal(new T.Color(look.coat).lerp(new T.Color("#f0ddff"), .28), .43);
  const pulse = id ? glow(signal) : trim;
  const skin = metal(look.skin, .77);
  const cheek = metal(new T.Color(look.skin).lerp(new T.Color("#e97896"), .37), .8);
  const hair = metal(look.hair, .54);
  const hairLight = metal(new T.Color(look.hair).lerp(new T.Color("#dab0cf"), .18), .51);
  const root = new T.Group();
  root.name = name;
  const shadow = part(root, new T.PlaneGeometry(1.66, 1.4), shadowMaterial, 0, .018, .015);
  shadow.rotation.x = -Math.PI / 2;

  const heading = new T.Group();
  const body = new T.Group();
  root.add(heading);
  heading.add(body);
  box(body, accent, 0, 1.055, 0, .76, .68, .55, true);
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
  if (id) {
    box(body, fabric, 0, 1.035, -.337, .52, .48, .21, true);
    box(body, trim, 0, 1.04, -.447, .34, .32, .041, true);
    box(body, pulse, 0, 1.10, -.473, .20, .038, .018, true);
  }
  if (id === "doc" || id === "moth" || id === "vega" || id === "wire" || id === "noir") {
    box(body, accent, -.24, .77, -.03, .22, .66, .59, true).rotation.z = -.10;
    box(body, accent, .24, .77, -.03, .22, .66, .59, true).rotation.z = .10;
  }

  const head = new T.Group();
  head.position.set(0, 1.69, .045);
  body.add(head);
  orb(head, hair, 0, .075, -.055, .57, .506, .468);
  orb(head, skin, 0, -.033, .091, .477, .436, .387);
  const iris = metal(id ? new T.Color(signal).multiplyScalar(.53) : "#614262");
  const eyes = new T.Group();
  eyes.position.y = -.058;
  head.add(eyes);
  for (const side of [-1, 1]) {
    orb(head, skin, side * .463, -.060, .072, .083, .113, .08);
    orb(head, cheek, side * .496, -.07, .127, .025, .058, .020);
    orb(eyes, black, side * .177, .021, .438, .095, .126, .044);
    orb(eyes, iris, side * .177, -.017, .466, .060, .076, .020);
    orb(eyes, white, side * .177 - .025, .060, .48, .024);
    orb(eyes, white, side * .177 + .022, -.017, .48, .010);
    orb(head, cheek, side * .29, -.16, .41, .068, .033, .033);
    box(head, hair, side * .173, .119, .434, .156, .039, .027, true).rotation.z = side * -.13;
  }
  orb(head, skin, 0, -.134, .467, .055, .041, .037);
  const mouth = orb(head, metal("#682c44"), .014, -.225, .434, .058, .023, .021);
  mouth.rotation.z = -.11;
  if (id !== "ghost" && id !== "patch" && id !== "riot" && !look.style) {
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
      orb(head, hair, .22, .22, .32, .285, .177, .177).rotation.z = -.51;
      orb(head, hairLight, .259, .252, .393, .213, .075, .079).rotation.z = -.62;
      for (const side of [-1, 1]) {
        orb(head, hair, .456 * side, .012, -.052, .125, .376, .211);
        part(head, new T.ConeGeometry(.075, .183, 3), glow("#ffc2e4"), side * .353, .518, .064).rotation.z = -.19 * side;
      }
      break;
    case "doc":
      for (const side of [-1, 1]) {
        orb(head, silver, side * .175, -.212, .412, .197, .064, .06).rotation.z = side * .19;
        box(head, pulse, side * .183, -.026, .468, .23, .094, .038, true);
      }
      orb(head, hair, -.20, .39, .142, .34, .173, .232).rotation.z = .35;
      break;
    case "patch":
      for (let n = 0; n < 4; n++) {
        orb(head, hair, -.24 + n * .16, .36 + Math.sin(n) * .075, .21, .175, .176, .26).rotation.x = -.28;
      }
      box(head, fabric, -.48, -.11, .13, .096, .220, .24, true);
      break;
    case "ghost":
      orb(head, black, 0, -.059, -.07, .59, .51, .47);
      box(head, black, 0, -.026, .436, .804, .297, .124, true);
      box(head, pulse, 0, -.018, .505, .658, .094, .030, true);
      break;
    case "lens":
      for (const side of [-1, 1]) {
        orb(head, fabric, side * .186, .066, .416, .157, .154, .110);
        orb(head, pulse, side * .186, .068, .504, .103, .101, .049);
        orb(head, glow("#263d80"), side * .186, .068, .536, .053);
      }
      orb(head, silver, -.16, .42, .115, .29, .14, .22);
      break;
    case "riot":
      for (let n = 0; n < 4; n++) orb(head, hair, .12 + n * .08, .385 - n * .017, .204, .23, .17, .24).rotation.z = -.63;
      box(head, pulse, -.407, -.008, .336, .08, .053, .032, true);
      break;
    case "wire":
      orb(head, fabric, -.52, -.035, .073, .11, .151, .126);
      box(head, pulse, -.38, -.111, .42, .235, .035, .043, true).rotation.z = -.33;
      orb(head, black, -.117, .295, .266, .34, .18, .259).rotation.z = .32;
      break;
    case "moth":
      for (let n = 0; n < 4; n++) orb(head, hair, -.42 - Math.sin(n) * .071, .079 - n * .155, -.09, .145);
      for (const side of [-1, 1]) orb(head, pulse, .168 * side, .25, .33, .118, .1, .075);
      orb(head, hair, .19, .208, .31, .28, .176, .127).rotation.z = -.54;
      break;
    case "noir":
      orb(head, trim, 0, .36, -.062, .398, .24, .362);
      box(head, fabric, 0, .292, .088, .813, .09, .604, true).rotation.z = -.08;
      orb(head, silver, -.197, -.034, .488, .125, .131, .040);
      orb(head, fabric, -.197, -.034, .522, .098, .105, .027);
      orb(head, pulse, -.218, .004, .546, .027, .031, .009);
      box(body, pulse, .248, 1.14, .326, .08, .124, .023, true);
      break;
    case "vega":
      for (const side of [-1, 1]) {
        box(body, accent, side * .324, 1.319, -.057, .17, .34, .42, true).rotation.z = side * -.39;
      }
      orb(head, black, .148, .273, .333, .37, .184, .20).rotation.z = -.36;
      box(head, pulse, -.366, -.16, .413, .075, .034, .034, true);
      break;
  }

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
    upper.position.set(side * .43, 1.24, -.008);
    body.add(upper);
    orb(upper, accent, 0, -.114, 0, .159, .215, .151);
    const lower = new T.Group();
    lower.position.y = -.244;
    upper.add(lower);
    box(lower, accent, 0, -.105, 0, .228, .238, .227, true);
    box(lower, trim, 0, -.175, .025, .218, .07, .223, true);
    orb(lower, id === "patch" ? trim : skin, 0, -.242, .018, .109, .113, .105);
    return { upper, lower };
  }) as Pair<Limb>;

  const legs = [-1, 1].map(side => {
    const upper = new T.Group();
    upper.position.set(side * .205, .68, 0);
    body.add(upper);
    box(upper, fabric, 0, -.152, 0, .29, .312, .33, true);
    const lower = new T.Group();
    lower.position.y = -.288;
    upper.add(lower);
    box(lower, boot, 0, -.126, .038, .29, .246, .34, true);
    box(lower, boot, 0, -.289, .12, .31, .195, .49, true);
    box(lower, fabric, 0, -.350, .136, .323, .063, .466, true);
    box(lower, trim, 0, -.324, .154, .306, .031, .354, true);
    box(lower, silver, 0, -.221, .244, .122, .047, .093, true);
    return { upper, lower };
  }) as Pair<Limb>;

  for (const group of [body, head, eyes]) batchRigidMeshes(group);
  for (const limb of [...arms, ...legs]) {
    batchRigidMeshes(limb.upper);
    batchRigidMeshes(limb.lower);
  }
  return { root, heading, body, head, eyes, arms, legs };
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

export function poseRig(rig: Rig, id: CrewId | undefined, idle: number, gait: number, pace: number, action?: Action, p = 0) {
  const footfall = Math.sin(gait);
  const accent = action ? Math.sin(p * Math.PI) ** 2 : 0;
  const [baseLeft, baseRight, tilt, crouch] = action ? GESTURES[action] : [0, 0, 0, 0];
  const [toolLeft, toolRight, turn] = id ? TOOL_GESTURES[id] : [baseLeft, baseRight, 0];
  const tool = action === "case" || action === "verify" || action === "seed" || action === "search";
  const left = tool ? toolLeft : baseLeft;
  const right = tool ? toolRight : baseRight;
  rig.body.position.y = Math.abs(footfall) * .105 * pace - crouch * accent + Math.sin(idle * 2) * .019;
  rig.body.rotation.x = tilt * accent + .11 * pace;
  rig.body.rotation.z = footfall * .042 * pace;
  rig.head.rotation.x = action === "peek" ? .25 * accent : -.092 * accent;
  rig.head.rotation.y = Math.sin(idle * 1.7) * .055 + turn * accent;
  const blink = (idle % 4.6 - .40) / .077;
  rig.eyes.scale.y = 1 - .90 * Math.exp(-blink * blink);
  rig.arms.forEach(({upper, lower}, i) => {
    const side = i === 0 ? -1 : 1;
    upper.rotation.x = footfall * .66 * pace * side + (i === 0 ? left : right) * accent;
    upper.rotation.z = side * (.125 + (action === "publish" ? .42 : .09) * accent);
    lower.rotation.x = -.155 - (.39 + Math.sin(p * 13 + i) * .10) * accent;
  });
  rig.legs.forEach(({upper, lower}, i) => {
    const swing = footfall * (i === 0 ? 1 : -1) * pace;
    upper.rotation.x = .84 * swing - Math.max(0, crouch) * 2.1 * accent;
    lower.rotation.x = .86 * Math.max(0, swing) + Math.max(0, crouch) * 2.3 * accent;
  });
}
