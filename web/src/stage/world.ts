import * as T from "three";
import { batchRigidMeshes, box, glow, metal, orb, part, sign } from "./meshes";
import { buildCrowd } from "./crowd";
import type { Built, XZ } from "./places";

export const TERMINALS = [-9, -3, 3, 9];
export const TERMINAL_Z = -2.95;
export const GATE_X = -10.3;
export const FENCE_X = 9.7;

const navy = metal("#2e3756");
const steel = metal("#536584", .43);
const slate = metal("#363a58");
const pink = glow("#ff69c5");
const aqua = glow("#72f8ef");
const purple = glow("#c195ff");
const amber = glow("#f8cd77");

function buildCar(car: T.Group) {
  const vinyl = metal("#783a71");
  const vinylEdge = metal("#ad5e91");
  const trainFloor = metal("#211f39", .54);
  box(car, slate, 0, -.30, -2.65, 24.4, .56, 5.45, true);
  box(car, trainFloor, 0, -.065, -2.55, 23.94, .13, 5.25);
  box(car, steel, 0, -.19, .13, 24.0, .16, .23);
  box(car, purple, 0, -.21, .26, 23.7, .07, .03);
  for (let x = -11.5; x < 12; x += 1) {
    box(car, slate, x, .002, -1.35, .023, .01, 2.75);
  }
  box(car, navy, 0, .54, -5.09, 24, 1.08, .30);
  box(car, navy, 0, 3.24, -5.09, 24, .75, .35);
  box(car, steel, 0, 2.88, -4.75, 24, .16, .86, true);
  box(car, aqua, 0, 2.77, -4.36, 23.4, .066, .14, true);
  box(car, pink, 0, .24, -4.88, 23.3, .055, .1);

  const glass = new T.MeshBasicMaterial({ color: "#6f85de", transparent: true, opacity: .12, depthWrite: false, side: T.DoubleSide });
  for (const x of TERMINALS) {
    box(car, steel, x - 2.85, 1.71, -5.08, .3, 2.3, .42, true);
    box(car, navy, x - 2.5, 1.93, -5.07, .68, 1.84, .33, true);
    box(car, glass, x, 1.99, -5.18, 4.25, 1.33, .025);
    box(car, steel, x, 1.19, -4.97, 4.33, .10, .2, true);
    box(car, vinyl, x, .79, -4.43, 3.96, .59, .28, true);
    box(car, vinylEdge, x, .46, -4.15, 3.96, .18, .82, true);
    box(car, navy, x, .23, -4.15, 3.85, .27, .72);
    box(car, purple, x, .19, -3.78, 3.63, .05, .035);
    box(car, steel, x + 1.98, 1.41, -4.01, .075, 2.73, .075, true);
  }

  for (const x of [-12, 12]) {
    box(car, navy, x, 1.63, -3.41, .30, 3.28, 3.43, true);
    box(car, steel, x, 1.65, -3.82, .34, 2.96, 1.96, true);
    box(car, purple, x, 2.15, -3.82, .36, .57, 1.18, true);
  }
  const route = sign("NIGHT LINE  /  09", 4.4, .76);
  route.position.set(0, 3.33, -4.86);
  car.add(route);
}

function buildPlatform(station: T.Group) {
  const concrete = metal("#34405b", .77);
  const tiles = [metal("#364762"), metal("#313b57"), metal("#3b4462")];
  box(station, navy, 0, -.47, 4.38, 31.7, .87, 8.75, true);
  for (let i = 0; i < 16; i++) {
    for (let j = 0; j < 4; j++) {
      box(station, tiles[(i + j * 2) % 3], (i - 7.5) * 1.95, -.046, 1.17 + j * 2.04, 1.925, .087, 2.013);
    }
  }
  box(station, concrete, 0, -.25, -1.23, 31.55, .49, 2.5);
  box(station, steel, 0, .006, .29, 31.8, .023, .24);
  box(station, amber, 0, .024, .29, 31.4, .017, .07);
  const bay = sign("GA 09  /  SÂN GA", 4.1, .83);
  bay.rotation.x = -Math.PI / 2;
  bay.position.set(-9.3, .009, 5.12);
  station.add(bay);
  const exit = sign("LỐI RA PHỐ  →", 2.65, .67, "#fbd89a");
  exit.position.set(13.7, 2.85, -1.33);
  station.add(exit);
  box(station, steel, 12.45, 1.38, -1.39, .09, 2.76, .09, true);
  box(station, purple, 0, -.24, 8.7, 31.3, .08, .04);
  for (let x = -14; x <= 14; x += 3.5) {
    box(station, aqua, x, .012, 4.95, 1.57, .023, .042);
    box(station, steel, x, .49, 8.48, .12, 1, .12, true);
  }
  box(station, navy, 0, .64, 8.48, 31, .10, .10);
  box(station, steel, 0, .97, 8.48, 31, .105, .10);

  for (const x of [-14.1, 14.1]) {
    box(station, navy, x, .86, -1.7, 1.24, 1.72, .82, true);
    box(station, steel, x, 1.22, -1.22, 1.04, .79, .17, true);
    box(station, x < 0 ? aqua : pink, x, 1.29, -1.13, .79, .55, .04, true);
    box(station, slate, x, 1.56, -3.14, .25, 3.1, .25, true);
    box(station, x < 0 ? aqua : pink, x, 3.12, -3.14, 1.2, .16, .37, true);
  }

  for (const z of [-7.1, -8.4]) box(station, steel, 0, -.48, z, 61, .11, .11);
  for (let x = -29; x < 30; x += 1.2) box(station, navy, x, -.60, -7.7, .32, .13, 2.02);
  box(station, navy, 0, -.95, -6.8, 64, .55, 8.5);
}

export function buildSkyline(city: T.Group) {
  const walls = ["#222544", "#242c51", "#30335e", "#34375d"].map(color => metal(color));
  for (let i = 0; i < 27; i++) {
    const x = (i - 13) * 3.12;
    const height = 4 + (i * 37 % 15);
    const z = -13 - (i % 3) * 4.6;
    box(city, walls[i % 4], x, height / 2 - 4.0, z, 2.75, height, 2.6);
    box(city, walls[(i + 1) % 4], x, height - 3.95, z, 2.6, .13, 2.54);
    box(city, [aqua, pink, purple][i % 3], x, height - 3.82, z + 1.31, 2.55, .07, .04);
    for (let y = 0; y < height - 4; y += .67) {
      for (let k = 0; k < 3; k++) {
        if ((k + i + Math.floor(y * 8)) % 4 === 1) continue;
        box(city, [aqua, pink, purple, amber][(i + k) % 4], x + (k - 1) * .71, y + .16, z + 1.306, .27, .09, .025);
      }
    }
  }
  const moon = glow("#d895ff");
  orb(city, moon, -19, 14, -42, 3.1);
}

/** The night train: the car, the platform, the skyline, the passengers. */
export function buildTrain(): Built {
  const scene = new T.Group();
  const world = new T.Group();
  buildSkyline(world);
  buildCar(world);
  buildPlatform(world);
  batchRigidMeshes(world);
  scene.add(world);
  const updateCrowd = buildCrowd(scene);

  const terminal = new T.Group();
  for (const x of TERMINALS) {
    const desk = new T.Group();
    box(desk, slate, 0, .32, 0, .63, .64, .53, true);
    box(desk, steel, 0, .72, 0, .83, .34, .44, true);
    box(desk, aqua, 0, .76, .226, .57, .132, .035, true);
    part(desk, new T.OctahedronGeometry(.14), purple, 0, 1.04, 0);
    desk.position.set(x, 0, TERMINAL_Z);
    terminal.add(desk);
  }
  scene.add(terminal);
  const ships = [aqua, pink].map((accent, i) => {
    const ship = new T.Group();
    box(ship, navy, 0, 0, 0, 1.08, .21, .51, true);
    box(ship, accent, 0, -.06, .25, .89, .058, .056, true);
    box(ship, steel, .12, .15, 0, .58, .20, .42, true);
    ship.position.set(i ? 12 : -8, 4.8 + i * 1.5, -9.3 - i * 1.6);
    scene.add(ship);
    return ship;
  });
  const update = (time: number) => {
    ships.forEach((ship, i) => {
      const wave = .16 * time + i * 2.2;
      ship.position.x = Math.sin(wave) * (i ? 25 : 20);
      ship.position.y = 4.6 + i * 1.5 + Math.sin(wave * 3) * .32;
      ship.rotation.z = Math.cos(wave) * .12;
    });
    updateCrowd(time);
  };
  const terminals = TERMINALS.map(x => [x, TERMINAL_Z] as XZ);
  return {
    group: scene, update,
    layout: {
      roster: {
        kitsu: [-8.9, 2.3], doc: [-6.0, -.9], patch: [-2.9, 1.0], ghost: [-.8, -1.0], lens: [2.3, .9],
        riot: [4.8, -1.1], wire: [6.7, 1.3], moth: [FENCE_X - 1.2, 2.1], vega: [10.0, 2.1], noir: [11.55, 2.42],
      },
      terminals, work: [.99, -.2], entry: [GATE_X, 3.4], backstage: [12.5, 3.1], dropoff: [FENCE_X, 2.4],
      bounds: [-14.9, 14.9, -2.29, 7.96], stage: [-2, 4.1],
      overview: { focus: [0, -1], distance: 27, angle: .33, pitch: .53 },
    },
  };
}
