import * as T from "three";
import { buildCivilian, poseRig } from "./chibi";
import { box, glow, metal } from "./meshes";

const screen = glow("#a4e9ff");
const casing = metal("#293047");
const cloth = metal("#53415f");
const walkingLane = 6.42;

// These civilians belong to the environment. Their motions never consume replay events.
export function buildCrowd(scene: T.Object3D) {
  const crowd = new T.Group();
  crowd.name = "passengers-and-pedestrians";
  scene.add(crowd);
  const seats = [
    { name: "passenger-reading", x: -10.08, coat: "#677c9b", skin: "#c68f6e", hair: "#36324f", style: "beanie" },
    { name: "passenger-looking-out", x: -4.14, coat: "#8e656c", skin: "#956958", hair: "#322c46", style: "curls" },
    { name: "passenger-with-bag", x: 7.93, coat: "#b3916e", skin: "#edbb93", hair: "#794b4d", style: "cap" },
  ] as const;
  const passengers = seats.map((data, i) => {
    const rig = buildCivilian(data.name, data);
    rig.root.position.set(data.x, .024, -3.94);
    rig.root.scale.setScalar(.87 + i * .027);
    rig.heading.rotation.y = i === 1 ? -.28 : .12;
    crowd.add(rig.root);
    if (i === 0) {
      const phone = new T.Group();
      phone.position.set(.09, -.252, .074);
      phone.rotation.set(-.24, -.32, -.33);
      box(phone, casing, 0, 0, 0, .178, .268, .069, true);
      box(phone, screen, 0, 0, .036, .132, .206, .013, true);
      rig.arms[1].lower.add(phone);
    } else if (i === 2) {
      box(rig.heading, cloth, -.53, .63, .1, .27, .28, .31, true);
    }
    return rig;
  });
  const walkers = [
    { name: "commuter-coral", coat: "#a95f64", skin: "#9f694a", hair: "#4c324b", style: "curls", phase: 1.0, lane: walkingLane + .3 },
    { name: "commuter-teal", coat: "#457c73", skin: "#db9a76", hair: "#343453", style: "cap", phase: 4.3, lane: walkingLane - .8 },
  ] as const;
  const commuters = walkers.map(data => {
    const rig = buildCivilian(data.name, data);
    rig.root.scale.setScalar(.91);
    crowd.add(rig.root);
    return { ...data, rig };
  });
  const attendant = buildCivilian("station-attendant", { coat: "#64789a", skin: "#c68b71", hair: "#211c34", style: "cap" });
  attendant.root.position.set(12.97, 0, 1.6);
  attendant.root.scale.setScalar(.94);
  attendant.heading.rotation.y = -.37;
  crowd.add(attendant.root);

  return (clock: number) => {
    passengers.forEach((rig, i) => {
      poseRig(rig, undefined, clock + i, 0, 0);
      rig.body.position.y = -.055 + Math.sin(clock * 1.65 + i) * .014;
      rig.legs.forEach(({ upper, lower }) => {
        upper.rotation.x = -1.16;
        lower.rotation.x = 1.26;
        lower.scale.y = 1.21;
      });
      rig.head.rotation.y = Math.sin(clock * .48 + i) * (i === 1 ? .35 : .12);
      rig.head.rotation.x = i === 0 ? .24 : i === 1 ? -.045 : .07;
      if (i === 0) {
        rig.arms[1].upper.rotation.x = -.61 + Math.sin(clock * .9) * .06;
        rig.arms[1].lower.rotation.x = -.72;
      }
    });
    commuters.forEach(({ rig, phase, lane }) => {
      const t = clock * .19 + phase;
      rig.root.position.set(Math.sin(t) * 11.9, 0, lane + Math.cos(t) * .57);
      rig.heading.rotation.y = Math.atan2(11.9 * Math.cos(t), -.57 * Math.sin(t));
      const pace = .24 + .36 * Math.abs(Math.cos(t));
      poseRig(rig, undefined, clock + phase, clock * 8 + phase, pace);
    });
    poseRig(attendant, undefined, clock * .74, 0, 0);
    attendant.arms[0].upper.rotation.x = -.31;
    attendant.head.rotation.y += Math.sin(clock * .61) * .21;
  };
}
