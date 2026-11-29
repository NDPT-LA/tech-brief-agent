// Crew models from files: web/public/models/<id>.glb, listed in models/manifest.json (see docs/crew-models.md).
// A member with a model is drawn with it (skinned, animated by its clips); the others keep the procedural chibi.
import * as T from "three";
import { GLTFLoader } from "three/addons/loaders/GLTFLoader.js";
import { MeshoptDecoder } from "three/addons/libs/meshopt_decoder.module.js";
import type { CrewId } from "../crew";
import type { Action } from "../types";
import { inkOutlines, toonRamp } from "./meshes";

const HEIGHT = 2.0; // the procedural chibi's height, so both kinds share the stage

// Clip names a model may use for each state, tried in order (case-insensitive, substring match last).
const CLIPS = {
  idle: ["idle", "breathing idle", "standing"],
  walk: ["walk", "walking"],
  run: ["run", "running", "jog"],
  type: ["type", "typing", "work", "interact", "punch"],
  interact: ["interact", "pick", "grab", "reach", "punch"],
  cheer: ["cheer", "dance", "victory", "thumbsup", "yes", "wave"],
  angry: ["angry", "no", "shake", "disappointed"],
  talk: ["talk", "wave", "yes"],
  sit: ["sit", "sitting"],
} as const;
type State = keyof typeof CLIPS;

const ACTION_STATE: Partial<Record<Action, State>> = {
  case: "type", search: "type", peek: "type", verify: "type", seed: "type", draft: "type",
  grab: "interact", clear: "interact", drop: "interact",
  approve: "cheer", publish: "cheer",
  flag: "angry", bust: "angry",
  message: "talk",
};

export interface CrewModel {
  root: T.Group; // position it like a rig's root
  heading: T.Group; // turn it like a rig's heading
  /** Pick the clip for this moment and advance the animation. */
  animate(dt: number, pace: number, action: Action | undefined, sitting: boolean): void;
}

function findClip(clips: T.AnimationClip[], names: readonly string[]) {
  const lower = clips.map(c => [c.name.toLowerCase(), c] as const);
  for (const name of names) {
    const exact = lower.find(([n]) => n === name || n.endsWith(`|${name}`));
    if (exact) return exact[1];
  }
  for (const name of names) {
    const partial = lower.find(([n]) => n.includes(name.replace(" ", "")) || n.includes(name));
    if (partial) return partial[1];
  }
  return undefined;
}

/** Cel-shade the model's materials (keeping its textures) so it matches the stage. */
function toonify(object: T.Object3D) {
  object.traverse(node => {
    if (!(node instanceof T.Mesh)) return;
    const convert = (material: T.Material) => {
      const source = material as T.MeshStandardMaterial;
      const toon = new T.MeshToonMaterial({
        color: source.color ?? new T.Color("#ffffff"), map: source.map ?? null, gradientMap: toonRamp,
        transparent: source.transparent, opacity: source.opacity, alphaTest: source.alphaTest, side: source.side,
        emissive: source.emissive ?? new T.Color(0), emissiveMap: source.emissiveMap ?? null,
        emissiveIntensity: source.emissiveIntensity ?? 1, normalMap: source.normalMap ?? null,
      });
      toon.name = source.name;
      return toon;
    };
    node.material = Array.isArray(node.material) ? node.material.map(convert) : convert(node.material);
    node.frustumCulled = false; // skinned bounds lag behind the animation
  });
}

function build(id: CrewId, gltf: { scene: T.Group; animations: T.AnimationClip[] }): CrewModel {
  const model = gltf.scene;
  toonify(model);
  // normalise: HEIGHT tall, feet on the ground, centred
  const box = new T.Box3().setFromObject(model);
  const size = box.getSize(new T.Vector3());
  const scale = HEIGHT / Math.max(.001, size.y);
  model.scale.setScalar(scale);
  box.setFromObject(model);
  const center = box.getCenter(new T.Vector3());
  model.position.set(-center.x, -box.min.y, -center.z);
  inkOutlines(model);

  const root = new T.Group();
  root.name = `${id}-model`;
  const heading = new T.Group();
  root.add(heading);
  heading.add(model);

  const mixer = new T.AnimationMixer(model);
  const actions = new Map<State, T.AnimationAction>();
  for (const state of Object.keys(CLIPS) as State[]) {
    const clip = findClip(gltf.animations, CLIPS[state]);
    if (clip) actions.set(state, mixer.clipAction(clip));
  }
  let current: T.AnimationAction | undefined;
  const play = (state: State) => {
    const next = actions.get(state) ?? actions.get("idle");
    if (!next || next === current) return;
    next.reset().fadeIn(.22).play();
    current?.fadeOut(.22);
    current = next;
  };
  play("idle");
  return {
    root, heading,
    animate(dt, pace, action, sitting) {
      let state: State = "idle";
      if (sitting) state = "sit";
      else if (pace > .55) state = "run";
      else if (pace > .06) state = "walk";
      else if (action && ACTION_STATE[action]) state = ACTION_STATE[action]!;
      play(state);
      mixer.update(dt);
    },
  };
}

/** The crew models listed in models/manifest.json; an empty map when there are none (or no manifest). */
export async function loadCrewModels(ids: readonly CrewId[]): Promise<Map<CrewId, CrewModel>> {
  const models = new Map<CrewId, CrewModel>();
  let listed: string[] = [];
  try {
    const r = await fetch("./models/manifest.json", { cache: "no-cache" });
    if (r.ok) listed = await r.json();
  } catch {
    return models;
  }
  const loader = new GLTFLoader().setMeshoptDecoder(MeshoptDecoder);
  await Promise.all(ids.filter(id => listed.includes(id)).map(async id => {
    try {
      models.set(id, build(id, await loader.loadAsync(`./models/${id}.glb`)));
    } catch (error) {
      console.warn(`model for ${id} could not be loaded; keeping the procedural one`, error);
    }
  }));
  return models;
}
