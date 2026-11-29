// Where the crew is: the hideout between jobs, and the places a night's job happens. Each place builds its
// own scenery and says where everyone stands: resting spots, the points scouts work at, where scouts come in,
// where the fence's table is, where the camera looks. The job for a date always happens at the same place.
import * as T from "three";
import type { CrewId } from "../crew";
import type { Action } from "../types";
import { batchRigidMeshes, box, glow, metal, orb, part, sign } from "./meshes";
import { buildSkyline, buildTrain } from "./world";

export type XZ = [x: number, z: number];

export interface Layout {
  roster: Record<CrewId, XZ>; // resting spots
  terminals: XZ[]; // points scouts work at (targets take them in turn)
  work: XZ; // where a scout stands, relative to a terminal
  entry: XZ; // scouts come in here
  backstage: XZ; // the fence, the fixer and the auditor come in here
  dropoff: XZ; // the fence's table: scouts bring their loot here
  bounds: [minX: number, maxX: number, minZ: number, maxZ: number]; // where the explorer may walk
  stage: XZ; // a clear spot (skill previews)
  overview: { focus: XZ; distance: number; angle: number; pitch: number };
}

/** What a member does at the hideout: a pose from the job, or sitting. */
export interface Activity { spot: XZ; facing: number; action?: Action; sit?: boolean }

export interface Built {
  group: T.Group;
  update(clock: number): void;
  layout: Layout;
  activities?: Partial<Record<CrewId, Activity>>;
}

export interface Place {
  id: string;
  name: string; // shown on the title card
  caption: string;
  background: string;
  fog: [color: string, density: number];
  build(): Built;
}

const navy = metal("#2e3756");
const steel = metal("#536584", .43);
const slate = metal("#363a58");
const aqua = glow("#72f8ef");
const pink = glow("#ff69c5");
const purple = glow("#c195ff");
const amber = glow("#f8cd77");

function floor(group: T.Group, w: number, d: number, size: number, colors: string[], z0 = 0) {
  const tiles = colors.map(c => metal(c, .8));
  const nx = Math.round(w / size);
  const nz = Math.round(d / size);
  for (let i = 0; i < nx; i++) {
    for (let j = 0; j < nz; j++) {
      box(group, tiles[(i + j * 2) % tiles.length], (i - (nx - 1) / 2) * size, -.05, z0 + (j - (nz - 1) / 2) * size,
        size * .985, .1, size * .985);
    }
  }
}

// -- the hideout ----------------------------------------------------------------------------------

function buildHideout(): Built {
  const group = new T.Group();
  const wood = metal("#4a3550", .82);
  const woodDark = metal("#35263f", .85);
  const fabricCouch = metal("#6b3f7e", .9);
  const rugMaterial = metal("#3b2a5e", .95);
  floor(group, 22, 12, 2, ["#2c2540", "#2a2340", "#30294a"], .5);
  box(group, rugMaterial, -.4, .02, .6, 9.5, .02, 5.6, true);
  box(group, purple, -.4, .035, .6, 9.2, .005, .05);
  // walls and the big window onto the city
  box(group, navy, 0, 2.6, -5.6, 22, 5.2, .4);
  box(group, slate, -11, 2.6, .5, .4, 5.2, 12);
  box(group, slate, 11, 2.6, .5, .4, 5.2, 12);
  const glass = new T.MeshBasicMaterial({ color: "#4a5cb8", transparent: true, opacity: .16, depthWrite: false });
  box(group, glass, -2, 2.5, -5.35, 9.6, 3.6, .05);
  for (const x of [-6.8, -4.4, -2, .4, 2.8]) box(group, steel, x, 2.5, -5.3, .12, 3.7, .14, true);
  box(group, steel, -2, .66, -5.3, 9.8, .14, .2, true);
  box(group, steel, -2, 4.34, -5.3, 9.8, .14, .2, true);
  const city = new T.Group();
  buildSkyline(city);
  city.scale.setScalar(.55);
  city.position.set(-2, 1.2, -4.5);
  group.add(city);
  const banner = sign("NIGHT LINE · CREW", 3.6, .7, "#ff9ad5");
  banner.position.set(6.4, 3.9, -5.36);
  group.add(banner);

  // couch corner (KITSU, RIOT)
  box(group, fabricCouch, -7.6, .45, -3.5, 3.6, .5, 1.1, true);
  box(group, fabricCouch, -7.6, 1.0, -4.0, 3.6, .9, .35, true);
  for (const x of [-9.3, -5.9]) box(group, fabricCouch, x, .75, -3.5, .3, .7, 1.1, true);
  box(group, wood, -7.6, .32, -1.9, 2.2, .1, 1.1, true);
  for (const [x, z] of [[-8.5, -2.3], [-6.7, -2.3], [-8.5, -1.5], [-6.7, -1.5]]) box(group, woodDark, x, .15, z, .1, .3, .1);
  orb(group, amber, -7.2, .45, -1.9, .12);
  // DOC's shelves and reading lamp
  for (let i = 0; i < 4; i++) {
    box(group, wood, -10.4, .5 + i * .9, -2, .5, .08, 3.4);
    for (let k = 0; k < 7; k++) {
      box(group, metal(["#9e5b3c", "#3c6b8e", "#c49a4a", "#6a4b8c"][(i + k) % 4]), -10.35, .78 + i * .9, -3.3 + k * .4, .36, .46, .26);
    }
  }
  box(group, steel, -4.6, 1.1, -4.2, .06, 2.2, .06);
  orb(group, amber, -4.6, 2.2, -4.0, .16);
  // the holo table (VEGA, NOIR)
  part(group, new T.CylinderGeometry(1.3, 1.4, .8, 32), slate, 0, .4, -.2);
  part(group, new T.CylinderGeometry(1.15, 1.15, .06, 32), aqua, 0, .82, -.2);
  const holo = new T.Group();
  holo.position.set(0, 1.55, -.2);
  group.add(holo);
  part(holo, new T.TorusGeometry(.55, .02, 8, 48), pink, 0, 0, 0).rotation.x = Math.PI / 2;
  part(holo, new T.TorusGeometry(.38, .015, 8, 48), aqua, 0, .18, 0).rotation.x = Math.PI / 2;
  part(holo, new T.IcosahedronGeometry(.22, 0), purple, 0, .1, 0);
  // GHOST's servers and desk
  for (let i = 0; i < 3; i++) {
    box(group, navy, 8.6 + i * .9, 1.2, -4.8, .8, 2.4, .7, true);
    for (let y = 0; y < 5; y++) box(group, [aqua, pink, purple][(i + y) % 3], 8.6 + i * .9, .5 + y * .38, -4.44, .5, .04, .02);
  }
  box(group, woodDark, 6.4, .75, -4.4, 2.4, .1, 1, true);
  box(group, slate, 6.4, 1.3, -4.75, 1.6, .9, .08, true);
  box(group, aqua, 6.4, 1.3, -4.7, 1.4, .72, .02);
  // PATCH's workbench
  box(group, wood, 9.2, .8, .6, 1.2, .1, 2.6, true);
  box(group, steel, 9.6, 1.3, .6, .1, 1, 2.6);
  for (let k = 0; k < 4; k++) box(group, [pink, aqua, amber, purple][k], 9.1, .9, -.3 + k * .6, .3, .1, .3);
  // WIRE's radio desk, against the left wall
  box(group, woodDark, -9.9, .7, 2.6, .9, .1, 2, true);
  box(group, slate, -10.1, 1.0, 2.9, .5, .5, .9, true);
  orb(group, amber, -9.9, .95, 2.2, .08);
  part(group, new T.CylinderGeometry(.02, .02, 1.2, 6), steel, -10.2, 1.6, 2.2);
  // LENS's drone pad
  part(group, new T.CylinderGeometry(.7, .7, .08, 24), steel, -5.4, .04, 4.2);
  part(group, new T.TorusGeometry(.62, .02, 6, 32), purple, -5.4, .1, 4.2).rotation.x = Math.PI / 2;
  const drone = new T.Group();
  drone.position.set(-5.4, 1.2, 4.2);
  group.add(drone);
  box(drone, navy, 0, 0, 0, .5, .12, .5, true);
  for (const [x, z] of [[-.3, -.3], [.3, -.3], [-.3, .3], [.3, .3]]) orb(drone, purple, x, .06, z, .1, .02, .1);
  // MOTH's appraisal table, side-on
  box(group, woodDark, 5.0, .7, 2.6, 1.1, .1, 2.0, true);
  part(group, new T.OctahedronGeometry(.16), purple, 5.0, .95, 2.2);
  part(group, new T.OctahedronGeometry(.12), amber, 5.0, .92, 2.9);
  batchRigidMeshes(group);

  const update = (clock: number) => {
    holo.rotation.y = clock * .6;
    holo.position.y = 1.55 + Math.sin(clock * 1.3) * .05;
    drone.position.y = 1.2 + Math.sin(clock * 2.1) * .12;
    drone.rotation.y = clock * .8;
  };
  const activities: Partial<Record<CrewId, Activity>> = {
    kitsu: { spot: [-8.4, -3.3], facing: .1, sit: true },
    riot: { spot: [-6.8, -3.3], facing: -.1, sit: true },
    doc: { spot: [-4.9, -3.2], facing: .5, action: "peek" },
    vega: { spot: [0, -1.65], facing: 0, action: "draft" },
    noir: { spot: [1.55, -.85], facing: -1.0, action: "verify" },
    ghost: { spot: [6.4, -3.4], facing: Math.PI, action: "case" },
    patch: { spot: [8.2, .7], facing: Math.PI / 2, action: "case" },
    wire: { spot: [-8.9, 2.6], facing: -1.3, action: "message" },
    lens: { spot: [-5.6, 2.6], facing: .25, action: "search" },
    moth: { spot: [4.0, 2.5], facing: 1.35, action: "verify" },
  };
  const roster = Object.fromEntries(Object.entries(activities).map(([id, a]) => [id, a!.spot])) as Record<CrewId, XZ>;
  return {
    group, update, activities,
    layout: {
      roster, terminals: [[0, -.2]], work: [0, 1.2], entry: [-10, 4], backstage: [10, 4], dropoff: [5.0, 2.6],
      bounds: [-9.6, 9.6, -3.2, 5.6], stage: [-1, 3.2],
      overview: { focus: [-.5, -.4], distance: 19.5, angle: .16, pitch: .5 },
    },
  };
}

// -- the data vault -------------------------------------------------------------------------------

function buildVault(): Built {
  const group = new T.Group();
  floor(group, 30, 14, 2, ["#16243c", "#192a44", "#14213a"], .5);
  for (let x = -14; x <= 14; x += 2) box(group, aqua, x, .005, .5, .03, .01, 14);
  box(group, navy, 0, 3, -6.3, 30, 6, .4);
  const racks = new T.Group();
  group.add(racks);
  const leds = [glow("#72f8ef"), glow("#8affb0"), glow("#ff69c5")];
  const terminals: XZ[] = [];
  for (let i = 0; i < 8; i++) {
    const x = -10.5 + i * 3;
    terminals.push([x, -3.9]);
    for (const dx of [-.65, .65]) {
      box(racks, metal("#26385c", .5), x + dx, 1.6, -4.6, 1.2, 3.2, 1.1, true);
      box(racks, metal("#31476f", .45), x + dx, 1.6, -4.04, 1.0, 3.0, .04, true);
      for (let y = 0; y < 11; y++) box(racks, leds[(i + y + (dx > 0 ? 1 : 0)) % 3], x + dx - .3 + (y % 3) * .3, .35 + y * .27, -4.0, .16, .05, .02);
    }
    box(racks, steel, x, 3.3, -4.6, 2.6, .1, 1.2, true);
    box(racks, aqua, x, .05, -3.85, 2.4, .02, .06);
  }
  for (let x = -12; x <= 12; x += 4) {
    box(group, steel, x, 4.8, -2, .1, 1.6, .1);
    box(group, aqua, x, 4.0, -2, 1.8, .05, .3);
  }
  // the lift (where the scouts come in) and the security office (fence, fixer, auditor)
  box(group, steel, -14.2, 1.6, 2, .3, 3.2, 2.6, true);
  box(group, aqua, -14.0, 1.6, 2, .05, 2.8, .06);
  box(group, navy, 13.2, 1.3, 3.6, 1.6, 2.6, 3.4, true);
  box(group, aqua, 12.38, 1.5, 3.6, .04, 1, 2.2);
  const sign1 = sign("KHO DỮ LIỆU · B4", 3.4, .66);
  sign1.position.set(0, 4.3, -6.08);
  group.add(sign1);
  box(group, metal("#283a5c"), 9.4, .45, 3.1, 1.6, .9, 1, true); // the fence's cart
  batchRigidMeshes(group);
  const update = (clock: number) => {
    leds.forEach((led, i) => led.color.setHSL([.49, .38, .9][i], 1, .45 + .25 * Math.max(0, Math.sin(clock * (3 + i) + i))));
  };
  return {
    group, update,
    layout: {
      roster: {
        kitsu: [-9.5, .8], doc: [-6.6, -.2], patch: [-3.6, .9], ghost: [-.6, -.3], lens: [2.4, .8], riot: [5.2, -.1],
        wire: [7.4, 1.1], moth: [8.4, 2.6], vega: [11.2, 2.0], noir: [11.9, 4.2],
      },
      terminals, work: [0, 1.0], entry: [-13.6, 2.4], backstage: [12.2, 5.2], dropoff: [9.4, 3.1],
      bounds: [-13.4, 13.4, -2.6, 6.6], stage: [-2, 3.6],
      overview: { focus: [0, -1.2], distance: 26, angle: .3, pitch: .52 },
    },
  };
}

// -- the rooftop night market ---------------------------------------------------------------------

const STALLS = ["MÌ ĐÊM", "TRÀ SỮA", "LINH KIỆN", "SÁCH CŨ", "ĐIỆN TỬ", "BÁNH BAO", "CHIP LẺ", "KÍNH CŨ"];

function buildMarket(): Built {
  const group = new T.Group();
  floor(group, 30, 13, 2.5, ["#3a3550", "#363149", "#3d3854"], .5);
  for (const [x, z, w] of [[-6, 2.2, 1.6], [4, 4.5, 2.2], [9, .8, 1.2]] as const) {
    const puddle = new T.MeshBasicMaterial({ color: "#8b7bd8", transparent: true, opacity: .22, depthWrite: false });
    part(group, new T.CircleGeometry(w, 24), puddle, x, .012, z).rotation.x = -Math.PI / 2; // puddles
  }
  const city = new T.Group();
  buildSkyline(city);
  city.position.set(0, -2.5, -4);
  group.add(city);
  box(group, slate, 0, .5, -6.2, 30, 1, .3); // parapet
  const terminals: XZ[] = [];
  const awnings = ["#d8456f", "#3fb6a8", "#e0a23a", "#7a5bd1"].map(c => metal(c, .7));
  STALLS.forEach((name, i) => {
    const x = -10.5 + i * 3;
    terminals.push([x, -3.6]);
    box(group, metal("#4a3c58"), x, .55, -4.3, 2.3, 1.1, 1.1, true);
    box(group, metal("#5b4a6b"), x, 1.15, -4.3, 2.4, .08, 1.2, true);
    for (const dx of [-1.1, 1.1]) box(group, steel, x + dx, 1.5, -4.75, .08, 3, .08);
    const awning = box(group, awnings[i % 4], x, 2.95, -4.2, 2.6, .1, 1.6, true);
    awning.rotation.x = .3;
    const board = sign(name, 2.1, .5, ["#ff9ad5", "#9cf6ff", "#ffe08a", "#c9b2ff"][i % 4]);
    board.position.set(x, 3.25, -3.42);
    group.add(board);
    for (let k = 0; k < 3; k++) orb(group, [pink, aqua, amber][(i + k) % 3], x - .6 + k * .6, 1.3, -4.1, .12, .1, .12);
  });
  // lantern strings across the market
  const lanterns: T.Mesh[] = [];
  for (const z of [-2.2, 1.0]) { // high above the stalls: out of the close-up camera's way
    for (let i = 0; i < 14; i++) {
      const x = -13 + i * 2;
      const sag = Math.sin(i / 13 * Math.PI) * .6;
      lanterns.push(orb(group, [pink, amber, aqua][i % 3], x, 6.2 - sag, z, .16, .2, .16));
      if (i < 13) {
        const next = Math.sin((i + 1) / 13 * Math.PI) * .6;
        const wire = box(group, slate, x + 1, 6.42 - (sag + next) / 2, z, 2.02, .025, .025);
        wire.rotation.z = Math.atan2(sag - next, 2);
      }
    }
  }
  // the stairwell door (scouts) and the van (fence, fixer, auditor)
  box(group, navy, -14, 1.4, 2, 1.4, 2.8, 2.4, true);
  box(group, amber, -13.28, 1.3, 2, .04, 2.2, 1.2);
  box(group, metal("#6a3f6e"), 11.6, .8, 3.6, 3.4, 1.4, 1.8, true);
  box(group, aqua, 11.6, .9, 4.52, 2.8, .06, .02);
  for (const [x, z] of [[10.4, 4.5], [12.8, 4.5], [10.4, 2.7], [12.8, 2.7]]) orb(group, slate, x, .25, z, .28, .28, .12);
  box(group, metal("#5a4a3e"), 9.0, .4, 2.0, 1.2, .8, 1.0, true); // crates by the van: the fence's table
  part(group, new T.CylinderGeometry(1.2, 1.2, 2.6, 20), steel, 13.4, 3.4, -4.6); // water tank
  batchRigidMeshes(group);
  const update = (clock: number) => {
    lanterns.forEach((lantern, i) => { lantern.position.x += Math.sin(clock * 1.4 + i) * .0015; });
  };
  return {
    group, update,
    layout: {
      roster: {
        kitsu: [-9.6, 1.1], doc: [-6.4, -.4], patch: [-3.6, 1.2], ghost: [-.4, -.3], lens: [2.6, 1.0], riot: [5.4, -.3],
        wire: [7.2, 1.4], moth: [8.0, 2.9], vega: [10.4, 1.4], noir: [12.0, 1.2],
      },
      terminals, work: [0, 1.0], entry: [-13.4, 2.3], backstage: [11.4, 5.6], dropoff: [9.0, 2.0],
      bounds: [-13.2, 13.2, -2.8, 6.2], stage: [-2, 3.8],
      overview: { focus: [0, -1.2], distance: 26, angle: .3, pitch: .52 },
    },
  };
}

// -- the list -------------------------------------------------------------------------------------

export const HIDEOUT: Place = {
  id: "hideout", name: "Căn cứ", caption: "Xưởng ngầm Khu 9", background: "#1d1733", fog: ["#241c3d", .02],
  build: buildHideout,
};

export const HEISTS: Place[] = [
  { id: "night-train", name: "Tàu đêm tuyến 09", caption: "Sân ga Khu 4", background: "#291f49", fog: ["#30264e", .023],
    build: buildTrain },
  { id: "data-vault", name: "Kho dữ liệu", caption: "Tầng hầm B4 · Meridian", background: "#0d1a2c", fog: ["#102037", .016],
    build: buildVault },
  { id: "night-market", name: "Chợ đêm trên mái", caption: "Sân thượng Khu 7", background: "#2a1d43", fog: ["#33244f", .018],
    build: buildMarket },
];

/** The place a date's job happens: picked by the date, so a replay always goes back to the same place. */
export function placeFor(date: string): Place {
  let hash = 2166136261;
  for (const ch of date) hash = Math.imul(hash ^ ch.charCodeAt(0), 16777619);
  return HEISTS[(hash >>> 0) % HEISTS.length];
}
