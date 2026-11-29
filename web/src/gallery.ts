// Dev-only lineup of the crew for character design: /gallery.html (?turn=1 spins them, ?only=kitsu,vega)
import * as T from "three";
import { CREW_IDS } from "./crew";
import { buildChibi, poseRig } from "./stage/chibi";
import type { Action } from "./types";

const params = new URL(location.href).searchParams;
const only = params.get("only")?.split(",");
const ids = CREW_IDS.filter(id => !only || only.includes(id));
const action = (params.get("action") ?? undefined) as Action | undefined;

const canvas = document.querySelector<HTMLCanvasElement>("#c")!;
const renderer = new T.WebGLRenderer({ canvas, antialias: true, preserveDrawingBuffer: true });
renderer.outputColorSpace = T.SRGBColorSpace;
renderer.toneMapping = T.ACESFilmicToneMapping;
renderer.toneMappingExposure = 1.18;
const scene = new T.Scene();
scene.background = new T.Color("#291f49");
// the same lights as the station (stage/world.ts)
scene.add(new T.HemisphereLight("#d7e4ff", "#794375", 2.35));
const key = new T.DirectionalLight("#ffe7ef", 2.55);
key.position.set(-6, 13, 12);
scene.add(key);
const rim = new T.DirectionalLight("#91d8ff", 1.65);
rim.position.set(5, 5, -10);
scene.add(rim);
const floor = new T.Mesh(new T.CircleGeometry(30, 48), new T.MeshStandardMaterial({ color: "#3a3363", roughness: .9 }));
floor.rotation.x = -Math.PI / 2;
scene.add(floor);

const rigs = ids.map((id, i) => {
  const rig = buildChibi(id);
  rig.root.position.set((i - (ids.length - 1) / 2) * 1.25, 0, 0);
  scene.add(rig.root);
  return { id, rig };
});
const width = Math.max(3, ids.length * 1.25);
const camera = new T.PerspectiveCamera(30, 2, .1, 100);
camera.position.set(0, 1.55 + width * .05, width * 1.05 + 1.6);
camera.lookAt(0, .95, 0);

function resize() {
  const { clientWidth: w, clientHeight: h } = canvas;
  renderer.setPixelRatio(Math.min(devicePixelRatio, 2));
  renderer.setSize(w, h, false);
  camera.aspect = w / h;
  camera.updateProjectionMatrix();
}
addEventListener("resize", resize);
resize();

let last = 0;
let clock = 0;
function frame(t: number) {
  const dt = Math.min(.05, (t - (last || t)) / 1000);
  last = t;
  clock += dt;
  for (const { id, rig } of rigs) {
    if (params.get("turn")) rig.heading.rotation.y = clock * .6;
    poseRig(rig, id, clock, 0, 0, action, action ? (clock % 2) / 2 : 0);
  }
  renderer.render(scene, camera);
  requestAnimationFrame(frame);
}
requestAnimationFrame(frame);
