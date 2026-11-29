import * as T from "three";
import type { CrewId } from "../crew";
import { LOOK, orb, part } from "./meshes";

type Point = [x: number, y: number, z: number];

function strand(head: T.Group, material: T.Material, points: [Point, Point, Point, Point], width: number) {
  const [a, b, c, d] = points.map(point => new T.Vector3(...point));
  const curve = new T.CubicBezierCurve3(a, b, c, d);
  const curveSegments = 20;
  const radialSegments = 12;
  const geometry = new T.TubeGeometry(curve, curveSegments, width, radialSegments, false);
  const positions = geometry.getAttribute("position");
  const vertex = new T.Vector3();
  for (let i = 0; i <= curveSegments; i++) {
    const t = i / curveSegments;
    const center = curve.getPointAt(t);
    const taper = Math.max(.014, Math.sin(Math.PI * t ** .72) ** .58);
    for (let j = 0; j <= radialSegments; j++) {
      const index = i * (radialSegments + 1) + j;
      vertex.fromBufferAttribute(positions, index).sub(center).multiplyScalar(taper).add(center);
      positions.setXYZ(index, vertex.x, vertex.y, vertex.z);
    }
  }
  geometry.computeVertexNormals();
  part(head, geometry, material, 0, 0, 0);
}

// The hair cap (an ellipsoid on the head, see chibi.ts) and the face in front of it, in head space.
const CAP = { x: 0, y: .075, z: -.055, rx: .57, ry: .506, rz: .468 };
const FACE = { y: -.033, z: .091, rx: .477, ry: .436, rz: .387 };

/** A point on the hair cap at (x, y), pushed out by `lift`. */
function onCap(x: number, y: number, lift = 0): Point {
  const u = x / CAP.rx;
  const v = (y - CAP.y) / CAP.ry;
  const z = CAP.z + CAP.rz * Math.sqrt(Math.max(0, 1 - u * u - v * v));
  return [x * (1 + lift), y + lift * .2, z + lift];
}

/** The front of the face at height y, pushed out by `lift`. */
function faceFront(y: number, lift = 0) {
  const v = (y - FACE.y) / FACE.ry;
  return FACE.z + FACE.rz * Math.sqrt(Math.max(0, 1 - v * v)) + lift;
}

interface Fringe {
  count: number; // locks across the forehead
  spread?: number; // half-width at the root
  tip?: number; // height the tips reach (eyes at ~ -.04, brows at ~.17)
  sweep?: number; // sideways drift of the tips (a side part)
  width?: number;
  sides?: boolean; // locks framing the cheeks
  sideTip?: number;
}

/**
 * Toy-figure hair: the fringe moulded in one piece, like a vinyl figure's. A shell over the face whose lower
 * edge waves into locks (tips at `tip`), dropping lower at the sides to frame the cheeks, optionally swept.
 */
function moldedFringe(head: T.Group, hair: T.Material, f: Fringe) {
  const geometry = new T.SphereGeometry(1, 64, 40, Math.PI / 2 - 1.3, 2.6, 0, 1.9);
  const position = geometry.getAttribute("position");
  const waves = Math.max(2, Math.round(f.count / 1.6));
  const sweep = f.sweep ?? 0;
  const local = (y: number) => (y - FACE.y) / (FACE.ry * 1.07); // head-space height -> unit sphere
  const tipY = local(f.tip ?? .2);
  const sideY = local(f.sides ? (f.sideTip ?? -.3) : (f.tip ?? .2) - .05);
  const depth = .17;
  for (let i = 0; i < position.count; i++) {
    let x = position.getX(i);
    let y = position.getY(i);
    let z = position.getZ(i);
    const a = Math.atan2(x, z); // 0 at the front
    const u = a / 1.3; // -1..1 across the patch
    const wave = .5 - .5 * Math.cos(2 * Math.PI * (u * waves / 2 + .5 + sweep * .8));
    const side = T.MathUtils.smoothstep(Math.abs(u), .55, .95);
    const edge = T.MathUtils.lerp(tipY + depth * wave ** .8 + sweep * u * .25, sideY, side);
    const theta = Math.acos(T.MathUtils.clamp(y, -1, 1));
    const limit = Math.acos(T.MathUtils.clamp(edge, -.98, .98));
    if (theta > limit) { // slide the vertex along the sphere up to the edge: a clean moulded rim
      const r = Math.sin(limit);
      x = r * Math.sin(a);
      y = Math.cos(limit);
      z = r * Math.cos(a);
    }
    position.setXYZ(i, x * FACE.rx * 1.08, FACE.y + y * FACE.ry * 1.07, FACE.z + z * FACE.rz * 1.1);
  }
  geometry.computeVertexNormals();
  const material = (hair as T.MeshPhysicalMaterial).clone();
  material.side = T.DoubleSide;
  part(head, geometry, material, 0, 0, 0);
}

/** Anime bangs: tapered locks from the crown over the forehead, pointed tips, optional side locks. */
function fringe(head: T.Group, hair: T.Material, sheen: T.Material, f: Fringe) {
  if (LOOK === "toy") return moldedFringe(head, hair, f);
  const spread = f.spread ?? .4;
  const tip = f.tip ?? .2;
  const sweep = f.sweep ?? 0;
  for (let i = 0; i < f.count; i++) {
    const t = f.count === 1 ? 0 : i / (f.count - 1) * 2 - 1; // -1..1
    const x = t * spread;
    const end = x * 1.12 + sweep * (1 - Math.abs(t) * .4);
    const length = tip - Math.abs(t) * .05 + (i % 2 ? .03 : 0);
    strand(head, i % 3 === 1 ? sheen : hair, [
      onCap(x * .75, .44, -.03),
      onCap(x * .95, .34, .07),
      [end * .98, length + .1, faceFront(length + .1, .07)],
      [end, length, faceFront(length, .035)],
    ], (f.width ?? .1) * (1 - Math.abs(t) * .18));
  }
  if (f.sides) {
    const tipY = f.sideTip ?? -.3;
    for (const side of [-1, 1]) {
      strand(head, hair, [
        onCap(side * .42, .26, -.02),
        [side * .53, .12, .26],
        [side * .52, -.08, .27],
        [side * .45, tipY, .22],
      ], .085);
    }
  }
}

/** The light band anime hair catches near the crown, broken into dashes. */
function shine(head: T.Group, sheen: T.Material, y = .37, span = .34) {
  if (LOOK === "toy") return; // the clearcoat already gives the vinyl its highlight
  for (const [a, b] of [[-span, -span * .45], [-span * .25, span * .25], [span * .45, span]]) {
    strand(head, sheen, [onCap(a, y, .025), onCap(a + (b - a) / 3, y + .025, .03),
      onCap(a + (b - a) * 2 / 3, y + .025, .03), onCap(b, y, .025)], .028);
  }
}

export function shapeHair(head: T.Group, id: CrewId, hair: T.Material, sheen: T.Material) {
  if (LOOK === "toy") sheen = hair; // one moulded colour, like a vinyl figure
  const lock = (points: [Point, Point, Point, Point], width: number, light = false) =>
    strand(head, light ? sheen : hair, points, width);
  switch (id) {
    case "kitsu": fringe(head, hair, sheen, { count: 6, tip: .16, sweep: .06, sides: true, sideTip: -.42 }); shine(head, sheen); break;
    case "doc": fringe(head, hair, sheen, { count: 3, spread: .3, tip: .3, sweep: -.08, width: .08 }); break;
    case "lens": fringe(head, hair, sheen, { count: 5, tip: .2, sides: true, sideTip: -.2 }); shine(head, sheen); break;
    case "patch": fringe(head, hair, sheen, { count: 4, spread: .3, tip: .26, width: .09 }); break;
    case "riot": fringe(head, hair, sheen, { count: 5, tip: .2, sweep: .16 }); shine(head, sheen); break;
    case "wire": fringe(head, hair, sheen, { count: 5, tip: .18, sweep: -.14, sides: true, sideTip: -.18 }); shine(head, sheen); break;
    case "vega": fringe(head, hair, sheen, { count: 4, spread: .34, tip: .24, sweep: .1, width: .09 }); shine(head, sheen); break;
    case "noir": fringe(head, hair, sheen, { count: 5, tip: .18, sides: true, sideTip: -.26 }); break;
    case "moth": fringe(head, hair, sheen, { count: 7, spread: .42, tip: .18, sides: true, sideTip: -.38 }); shine(head, sheen); break;
    case "ghost": break;
  }
  switch (id) {
    case "kitsu":
      lock([[-.17,.44,.16],[-.10,.47,.52],[.42,.20,.48],[.46,-.05,.29]], .137);
      lock([[-.28,.44,.12],[-.36,.36,.50],[-.39,.10,.44],[-.48,-.16,.22]], .113, true);
      lock([[-.30,.31,-.21],[-.59,.11,-.17],[-.57,-.31,.015],[-.40,-.45,.21]], .169);
      lock([[.32,.28,-.22],[.56,.11,-.17],[.62,-.27,.02],[.43,-.40,.23]], .153);
      lock([[.37,.39,.14],[.58,.07,.37],[.37,-.45,.38],[.47,-.63,.23]], .100, true);
      lock([[.13,.46,-.17],[.23,.51,-.46],[.53,-.04,-.43],[.38,-.42,-.14]], .169, true);
      lock([[-.19,.45,-.19],[-.30,.47,-.47],[-.42,-.16,-.51],[-.31,-.48,-.21]], .151);
      break;
    case "doc":
    case "lens":
      for (let i = 0; i < 3; i++) {
        lock([[-.34,.27 + i*.053,.24],[-.34,.49 + i*.073,.24],[.18,.57 + i*.037,.18],[.36,.42,-.16-i*.13]], .086, i===1);
      }
      break;
    case "patch":
      for (let i = 0; i < 4; i++) {
        const x = -.30 + .172*i;
        lock([[x,.38,.21],[x-.12,.49,.56],[x+.05,.60,.24],[x+.10,.58,-.17]], .12, i%2===0);
      }
      break;
    case "riot":
      for (let i = 0; i < 3; i++) {
        lock([[-.23,.42,.03],[-.14,.63,.34],[.46,.41,.40],[.49,.07,.20-i*.12]], .12, i===0);
      }
      break;
    case "wire":
    case "vega":
    case "noir":
      lock([[.36,.29,.18],[.17,.50,.33],[-.40,.37,.39],[-.48,.09,.24]], .112, true);
      lock([[.38,.28,-.22],[-.02,.53,-.09],[-.42,.32,.09],[-.54,.08,-.13]], .11);
      break;
    case "moth":
      lock([[-.24,.44,.01],[-.18,.42,.55],[.39,.28,.47],[.48,-.08,.28]], .129, true);
      lock([[-.29,.29,-.14],[-.48,.21,-.09],[-.48,-.43,-.13],[-.32,-.68,-.21]], .134);
      orb(head, sheen, -.42, -.50, -.16, .135, .074, .122);
      break;
    case "ghost":
      break;
  }
}
