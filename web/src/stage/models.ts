// Crew models from files: web/public/models/<id>.glb, listed in models/manifest.json (see docs/crew-models.md).
// A member with a model is drawn with it; the others keep the procedural chibi. A rigged model plays its clips;
// a static one (a figurine, e.g. from TripoSR) is moved like a toy on a diorama: hops, bobs, tilts, spins, and
// gets a puppet's skeleton (puppet.ts) so its legs step, its arms swing and its head nods.
import * as T from "three";
import { GLTFLoader } from "three/addons/loaders/GLTFLoader.js";
import { MeshoptDecoder } from "three/addons/libs/meshopt_decoder.module.js";
import type { CrewId } from "../crew";
import type { Action } from "../types";
import { inkOutlines, toonRamp } from "./meshes";
import { rigPuppet, type Puppet } from "./puppet";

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
  grab: "interact", clear: "interact", drop: "angry",
  approve: "cheer", publish: "cheer",
  flag: "angry", bust: "angry",
  message: "talk",
};

/** One entry of models/manifest.json (version 2); a bare id string is the old form. */
interface Entry {
  id: string;
  file?: string; // default <id>.glb
  extra?: string[]; // more files whose clips belong to the same rig
  clips?: Partial<Record<State, string>>; // state -> exact clip name
  yaw?: number; // degrees that turn the model to face +Z
  figurine?: boolean; // static: animate as a toy
  puppet?: boolean; // false: a figurine without the puppet skeleton (moves as a whole)
  sprite?: string; // a cut-out of the concept art: a paper standee until there is a 3D model
}

const STANDEE_HEIGHT = 2.05;

/** The concept art as a paper standee on the diorama: it turns to the camera, mirrors to face where it walks,
 *  casts a shadow of its own outline, and hops like a toy. */
function standee(id: CrewId, map: T.Texture): CrewModel {
  map.colorSpace = T.SRGBColorSpace;
  map.anisotropy = 8;
  const image = map.image as { width: number; height: number };
  const width = STANDEE_HEIGHT * image.width / image.height;
  const geometry = new T.PlaneGeometry(width, STANDEE_HEIGHT);
  geometry.translate(0, STANDEE_HEIGHT / 2, 0);
  const material = new T.MeshStandardMaterial({ // lit by the scene's neon, but keeps its own colours
    map, emissive: "#ffffff", emissiveMap: map, emissiveIntensity: .62, roughness: 1, metalness: 0,
    transparent: true, alphaTest: .4, side: T.DoubleSide,
  });
  const card = new T.Mesh(geometry, material);
  card.customDepthMaterial = new T.MeshDepthMaterial({ depthPacking: T.RGBADepthPacking, map, alphaTest: .4 });
  card.userData.standee = true; // casts a shadow despite being transparent (its outline, via alphaTest)
  const root = new T.Group();
  root.name = `${id}-standee`;
  const heading = new T.Group();
  const pose = new T.Group();
  const board = new T.Group();
  root.add(heading);
  heading.add(pose);
  pose.add(board);
  board.add(card);
  const toy = figurine(pose);
  let mirrored = false;
  return {
    root, heading,
    face(camera) {
      const position = root.getWorldPosition(new T.Vector3());
      const yaw = Math.atan2(camera.position.x - position.x, camera.position.z - position.z);
      board.rotation.y = yaw - heading.rotation.y - pose.rotation.y;
      // where the member faces, against the camera's right: mirror the art when they head left
      const side = Math.sin(heading.rotation.y) * Math.cos(yaw) - Math.cos(heading.rotation.y) * Math.sin(yaw);
      if (side < -.25) mirrored = true;
      else if (side > .25) mirrored = false;
      card.scale.x = mirrored ? -1 : 1;
    },
    animate(dt, pace, action, sitting) {
      let state: State = "idle";
      if (sitting) state = "sit";
      else if (pace > .55) state = "run";
      else if (pace > .06) state = "walk";
      else if (action && ACTION_STATE[action]) state = ACTION_STATE[action]!;
      toy(dt, pace, state);
    },
  };
}

export interface CrewModel {
  root: T.Group; // position it like a rig's root
  heading: T.Group; // turn it like a rig's heading
  /** Standees turn to the camera (and mirror to face where they walk). */
  face?(camera: T.Camera): void;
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
        vertexColors: source.vertexColors, // models coloured per vertex (TripoSR without a baked texture)
      });
      toon.name = source.name;
      return toon;
    };
    node.material = Array.isArray(node.material) ? node.material.map(convert) : convert(node.material);
    node.frustumCulled = false; // skinned bounds lag behind the animation
    if (!node.geometry.getAttribute("normal")) node.geometry.computeVertexNormals(); // unlit (black) without them
  });
}

type Turn = [number, number, number];

/** A static figure moved like a toy in a hand: hop to walk, bob to breathe, spin to cheer, shake when cross.
 *  With a puppet's skeleton its legs step instead of hopping, its arms swing and its head nods. */
function figurine(pose: T.Group, puppet: Puppet | null = null) {
  let clock = 0;
  let stride = 0;
  let last: State = "idle";
  let since = 0;
  const steps = !!puppet?.legs;
  return (dt: number, pace: number, state: State) => {
    clock += dt;
    if (state !== last) {
      last = state;
      since = 0;
    }
    since += dt;
    let y = 0, lean = 0, roll = 0, spin = 0, squash = 0;
    if (state === "walk" || state === "run") {
      const run = state === "run";
      stride += dt * (run ? 11 : 8) * Math.max(.4, pace);
      if (steps) { // the legs step: the body rides highest as they pass each other
        y = Math.abs(Math.cos(stride)) * (run ? .07 : .035);
        lean = run ? .1 : .03;
        roll = Math.sin(stride) * .03;
      } else {
        const hop = Math.abs(Math.sin(stride));
        y = hop * (run ? .22 : .14);
        lean = run ? .16 : .08;
        roll = Math.sin(stride) * .07;
        squash = (1 - hop) * .06; // lands squashed
      }
    } else if (state === "type") {
      y = Math.abs(Math.sin(clock * 14)) * .025;
      lean = puppet ? .06 : .14;
      roll = Math.sin(clock * 3) * .02;
    } else if (state === "interact") {
      const p = Math.min(1, since / .55);
      y = Math.sin(p * Math.PI) * .32;
      squash = p > .85 ? (1 - p) * .5 : 0;
      lean = -.06 * Math.sin(p * Math.PI);
    } else if (state === "cheer") {
      const p = (since % 1.1) / 1.1;
      y = Math.sin(p * Math.PI) * .55;
      spin = p * Math.PI * 2;
    } else if (state === "angry") {
      roll = Math.sin(since * 34) * (puppet ? .05 : .12) * Math.max(0, 1 - since / 1.4);
      y = Math.abs(Math.sin(since * 9)) * .05;
      lean = .05;
    } else if (state === "talk") {
      roll = Math.sin(clock * 6) * (puppet ? .025 : .06);
      y = Math.abs(Math.sin(clock * 6)) * .03;
    } else if (state === "sit") {
      y = steps ? -.17 : -.12; // like the procedural chibi, legs out in front
      lean = steps ? 0 : -.1;
    } else {
      squash = -Math.sin(clock * 2.1) * .012; // breathing
      roll = Math.sin(clock * .9) * .015;
    }
    pose.position.y = y;
    pose.rotation.set(lean, spin, roll);
    pose.scale.set(1 + squash * .6, 1 - squash, 1 + squash * .6);
    if (puppet) posePuppet(puppet, state, clock, stride, since, dt);
  };
}

/** The puppet's joints for this moment of the state, eased into so that states blend. */
function posePuppet(p: Puppet, state: State, clock: number, stride: number, since: number, dt: number) {
  const head: Turn = [Math.sin(clock * .9) * .04, Math.sin(clock * .35) * .16, Math.sin(clock * .6) * .03];
  const waist: Turn = [0, Math.sin(clock * .5) * .04, 0];
  // x swings an arm forward (-) or back (+); z lifts it out to its side (+ for the left arm, - for the right).
  // Arms stay within about 35 degrees: an image-to-3D figure's arm is fused to its side, and a bigger turn
  // stretches the skin between them into a wing. The toy's own hops and spins carry the big gestures.
  const arms: [Turn, Turn] = [[Math.sin(clock * 1.7) * .05, 0, .06], [Math.sin(clock * 1.7 + 1.3) * .05, 0, -.06]];
  const legs: [Turn, Turn] = [[0, 0, 0], [0, 0, 0]];
  const free = p.arms[0] ? 0 : 1; // the hand that gestures
  const swing = Math.sin(stride);
  if (state === "walk" || state === "run") {
    const reach = state === "run" ? 1 : 0;
    legs[0][0] = -swing * (.5 + reach * .3);
    legs[1][0] = swing * (.5 + reach * .3);
    arms[0][0] = swing * (.45 + reach * .15);
    arms[1][0] = -swing * (.45 + reach * .15);
    waist[0] = .04 + reach * .06;
    waist[1] = swing * .1;
    head[0] = .02;
    head[1] = -swing * .06;
  } else if (state === "type") {
    arms[0] = [-.6 + Math.sin(clock * 16) * .06, 0, -.08];
    arms[1] = [-.6 + Math.sin(clock * 16 + Math.PI) * .06, 0, .08];
    head[0] = .2;
    head[1] = Math.sin(clock * .7) * .05;
    waist[0] = .06;
  } else if (state === "interact") {
    const reach = Math.sin(Math.min(1, since / .55) * Math.PI);
    arms[free] = [-.75 * reach, 0, (free ? -1 : 1) * .08];
    head[0] = .12 * reach;
    waist[0] = .1 * reach;
  } else if (state === "cheer") {
    const up = Math.min(1, since / .25); // fists pumped in front, while the toy jumps and spins
    const pump = Math.sin(clock * 12) * .1;
    arms[0] = [(-.55 + pump) * up, 0, .12 * up];
    arms[1] = [(-.55 - pump) * up, 0, -.12 * up];
    head[0] = -.12;
  } else if (state === "angry") {
    const fade = Math.max(0, 1 - since / 1.6);
    head[0] = .06;
    head[1] = Math.sin(since * 17) * .32 * fade;
    arms[0] = [.25, 0, .12];
    arms[1] = [.25, 0, -.12];
    legs[0][0] = -.35 * Math.max(0, Math.sin(since * 9)) * fade; // a stamp
  } else if (state === "talk") {
    head[0] = Math.sin(clock * 6.5) * .07;
    head[1] = Math.sin(clock * 1.3) * .14;
    arms[free] = [-.3 + Math.sin(clock * 4) * .12, 0, (free ? -1 : 1) * (.12 + Math.sin(clock * 3) * .05)];
  } else if (state === "sit") {
    legs[0] = [-1.35, 0, .08];
    legs[1] = [-1.35, 0, -.08];
    arms[0] = [-.25, 0, .06];
    arms[1] = [-.25, 0, -.06];
    waist[0] = -.06;
  }
  const k = 1 - Math.exp(-dt / .08);
  const turn = (bone: T.Bone | null, [x, y, z]: Turn) => {
    if (!bone) return;
    bone.rotation.x += (x - bone.rotation.x) * k;
    bone.rotation.y += (y - bone.rotation.y) * k;
    bone.rotation.z += (z - bone.rotation.z) * k;
  };
  turn(p.head, head);
  turn(p.waist, waist);
  p.arms.forEach((bone, s) => turn(bone, arms[s]));
  p.legs?.forEach((bone, s) => turn(bone, legs[s]));
}

function build(id: CrewId, gltf: { scene: T.Group; animations: T.AnimationClip[] }, entry: Entry,
               extraClips: T.AnimationClip[]): CrewModel {
  const model = gltf.scene;
  model.name = id;
  toonify(model);
  // normalise: HEIGHT tall, feet on the ground, centred
  const box = new T.Box3().setFromObject(model);
  const size = box.getSize(new T.Vector3());
  const scale = HEIGHT / Math.max(.001, size.y);
  model.scale.setScalar(scale);
  box.setFromObject(model);
  const center = box.getCenter(new T.Vector3());
  model.position.set(-center.x, -box.min.y, -center.z);

  const root = new T.Group();
  root.name = `${id}-model`;
  const heading = new T.Group();
  const pose = new T.Group(); // the toy's own motion (figurines)
  const facing = new T.Group(); // the model's fixed turn to face +Z
  facing.rotation.y = T.MathUtils.degToRad(entry.yaw ?? 0);
  root.add(heading);
  heading.add(pose);
  pose.add(facing);
  facing.add(model);
  // a figurine gets a puppet's skeleton, in the pose group's space (upright, facing +Z), before its outlines
  const puppet = entry.figurine && entry.puppet !== false && !gltf.animations.length
    ? rigPuppet(model, pose, HEIGHT) : null;
  inkOutlines(model);

  const clips = [...gltf.animations, ...extraClips];
  const mixer = new T.AnimationMixer(model);
  const actions = new Map<State, T.AnimationAction>();
  for (const state of Object.keys(CLIPS) as State[]) {
    const named = entry.clips?.[state];
    const clip = named ? clips.find(c => c.name === named) : findClip(clips, CLIPS[state]);
    if (clip) actions.set(state, mixer.clipAction(clip));
  }
  const toy = entry.figurine || !actions.size ? figurine(pose, puppet) : null;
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
      if (toy) {
        toy(dt, pace, state);
        return;
      }
      play(state);
      mixer.update(dt);
    },
  };
}

/** The crew models listed in models/manifest.json; an empty map when there are none (or no manifest). */
export async function loadCrewModels(ids: readonly CrewId[]): Promise<Map<CrewId, CrewModel>> {
  const models = new Map<CrewId, CrewModel>();
  let entries: Entry[] = [];
  try {
    const r = await fetch("./models/manifest.json", { cache: "no-cache" });
    if (r.ok) {
      const manifest = await r.json();
      const list: (string | Entry)[] = Array.isArray(manifest) ? manifest : manifest.models ?? [];
      entries = list.map(e => typeof e === "string" ? { id: e } : e);
    }
  } catch {
    return models;
  }
  const loader = new GLTFLoader().setMeshoptDecoder(MeshoptDecoder);
  const textures = new T.TextureLoader();
  await Promise.all(entries.filter(e => (ids as readonly string[]).includes(e.id)).map(async entry => {
    const id = entry.id as CrewId;
    if (!entry.file && entry.sprite) { // no 3D model yet: the concept art as a standee
      try {
        models.set(id, standee(id, await textures.loadAsync(`./models/${entry.sprite}`)));
      } catch (error) {
        console.warn(`standee for ${id} could not be loaded`, error);
      }
      return;
    }
    try {
      const [gltf, ...extras] = await Promise.all([entry.file ?? `${id}.glb`, ...(entry.extra ?? [])]
        .map(file => loader.loadAsync(`./models/${file}`)));
      models.set(id, build(id, gltf, entry, extras.flatMap(e => e.animations)));
    } catch (error) {
      console.warn(`model for ${id} could not be loaded; keeping the procedural one`, error);
    }
  }));
  return models;
}
