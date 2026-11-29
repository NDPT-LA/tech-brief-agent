import * as T from "three";
import type { CrewId } from "../crew";
import { batchRigidMeshes, box, glow, orb, part, toon as metal } from "./meshes";

const dark = metal("#262239", .40);
const lining = metal("#d0b2c1", .52);
const capsule = new T.CapsuleGeometry(.13, .39, 4, 10);
const lens = new T.TorusGeometry(.135, .027, 8, 28);

export function buildGear(id: CrewId, color: string) {
  const gear = new T.Group();
  const trim = metal(color, .46);
  const light = glow(color);
  const plate = (x: number, y: number, width: number, height: number) =>
    box(gear, dark, x, y, .064, width, height, .15, true);
  const stripe = (x: number, y: number, width: number) =>
    box(gear, light, x, y, .149, width, .026, .021, true);
  const optics = (x: number, y: number) => {
    orb(gear, dark, x, y, .07, .18, .16, .13);
    part(gear, lens, light, x, y, .17);
  };

  switch (id) {
    case "kitsu":
      gear.position.set(-.31, 1.20, -.29);
      part(gear, capsule, trim, -.059, -.23, 0, .54, 1.23, .33).rotation.z = -.29;
      part(gear, capsule, light, -.13, -.41, .087, .2, .35, .12).rotation.z = -.40;
      break;
    case "doc":
      gear.position.set(.33, .89, .28);
      plate(.075, 0, .34, .43).rotation.z = -.15;
      box(gear, lining, .075, -.008, .148, .24, .30, .031, true).rotation.z = -.15;
      stripe(.077, -.098, .16);
      break;
    case "patch":
      gear.position.set(-.29, .88, .25);
      for (const x of [-.04, .13]) {
        plate(x, 0, .15, .3);
        stripe(x, .07, .086);
        stripe(x, .018, .086);
      }
      break;
    case "ghost":
      gear.position.set(-.44, 1.28, -.20);
      plate(0, .07, .23, .39);
      box(gear, trim, -.039, .31, .042, .038, .32, .05, true).rotation.z = -.27;
      stripe(0, .137, .13);
      break;
    case "lens":
      gear.position.set(.39, 1.35, .05);
      optics(.067, .12);
      box(gear, trim, .067, .093, .025, .42, .052, .19, true);
      break;
    case "riot":
      gear.position.set(-.39, .90, .25);
      plate(-.04, -.05, .22, .28).rotation.z = -.22;
      part(gear, capsule, trim, .015, .037, .14, .26, .31, .23).rotation.z = -.38;
      break;
    case "wire":
      gear.position.set(.36, 1.19, -.08);
      plate(.038, .074, .22, .25);
      box(gear, trim, .025, .276, .07, .034, .26, .034, true).rotation.z = -.14;
      stripe(.038, .10, .12);
      break;
    case "moth":
      gear.position.set(0, .87, .28);
      optics(0, 0);
      break;
    case "vega":
      gear.position.set(-.36, 1.19, .24);
      for (let i = 0; i < 3; i++) {
        const edge = part(gear, capsule, i === 0 ? light : trim, -.045, -.038 * i, .044, .17, .35, .14);
        edge.rotation.z = Math.PI * .58;
      }
      break;
    case "noir":
      gear.position.set(.34, .96, .25);
      plate(.045, 0, .22, .31).rotation.z = .14;
      stripe(.04, .033, .123);
      orb(gear, lining, .064, -.057, .159, .042, .043, .024);
      break;
  }
  batchRigidMeshes(gear);
  return gear;
}
