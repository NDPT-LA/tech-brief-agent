// Dev-only lineup of the crew for character design: /gallery.html (?turn=1 spins them, ?only=kitsu,vega,
// ?heading=180 shows their backs, ?pace=.3 walks them, ?bones=1 paints the puppet skeleton's parts)
import * as T from "three";
import { CREW_IDS } from "./crew";
import { buildChibi, poseRig, sit } from "./stage/chibi";
import { HEISTS, HIDEOUT } from "./stage/places";
import { loadCrewModels, type CrewModel } from "./stage/models";
import { paintBones } from "./stage/puppet";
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

// ?place=hideout|night-train|data-vault|night-market: the crew at that place, seen from its overview
const placeId = params.get("place");
const place = [HIDEOUT, ...HEISTS].find(p => p.id === placeId);
const built = place?.build();
if (place && built) {
  floor.visible = false;
  scene.add(built.group);
  scene.background = new T.Color(place.background);
  scene.fog = new T.FogExp2(place.fog[0], place.fog[1]);
}
const rigs = ids.map((id, i) => {
  const rig = buildChibi(id);
  if (built) {
    const activity = built.activities?.[id];
    const [x, z] = activity?.spot ?? built.layout.roster[id];
    rig.root.position.set(x, 0, z);
    rig.heading.rotation.y = activity?.facing ?? .3;
  } else rig.root.position.set((i - (ids.length - 1) / 2) * 1.25, 0, 0);
  if (params.get("heading")) rig.heading.rotation.y = T.MathUtils.degToRad(Number(params.get("heading")));
  scene.add(rig.root);
  return { id, rig, model: undefined as CrewModel | undefined };
});
// the crew's models and standees (web/public/models), in place of the procedural chibi
void loadCrewModels(ids).then(models => {
  for (const entry of rigs) {
    const model = models.get(entry.id);
    if (!model) continue;
    scene.remove(entry.rig.root);
    model.root.position.copy(entry.rig.root.position);
    if (params.get("bones")) paintBones(model.root);
    scene.add(model.root);
    entry.model = model;
  }
});
const width = Math.max(3, ids.length * 1.25);
const camera = new T.PerspectiveCamera(built ? 43 : 30, 2, .1, 140);
const zoom = Number(params.get("zoom") ?? 1); // < 1 comes closer
if (built) {
  const { focus: [fx, fz], distance, angle, pitch } = built.layout.overview;
  camera.position.set(fx + Math.sin(angle) * Math.cos(pitch) * distance * zoom, Math.sin(pitch) * distance * zoom,
    fz + Math.cos(angle) * Math.cos(pitch) * distance * zoom);
  camera.lookAt(fx, .85, fz);
} else {
  camera.position.set(0, 1.55 + width * .05 * zoom, (width * 1.05 + 1.6) * zoom);
  camera.lookAt(0, .95, 0);
}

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
  built?.update(clock);
  for (const { id, rig, model } of rigs) {
    if (params.get("turn")) rig.heading.rotation.y = clock * .6;
    const activity = built?.activities?.[id];
    const doing = action ?? activity?.action;
    poseRig(rig, id, clock, 0, 0, doing, action ? (clock % 2) / 2 : doing ? .47 : 0);
    if (activity?.sit) sit(rig, clock);
    if (model) {
      model.heading.rotation.y = rig.heading.rotation.y;
      model.face?.(camera);
      model.animate(dt, Number(params.get("pace") ?? 0), doing, !!activity?.sit);
    }
  }
  renderer.render(scene, camera);
  requestAnimationFrame(frame);
}
requestAnimationFrame(frame);
