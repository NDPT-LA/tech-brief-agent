import * as T from "three";
import { CREW_IDS, CREW_INFO, type CrewId } from "../crew";
import { SIGNATURE_SKILLS, clamp } from "../choreography";
import type { HeistEvent } from "../types";
import { buildChibi, poseRig, sit } from "./chibi";
import { StageEffects } from "./effects";
import { glow, part } from "./meshes";
import { HIDEOUT, type Built, type Place } from "./places";
import { loadCrewModels, type CrewModel } from "./models";
import { EffectComposer } from "three/addons/postprocessing/EffectComposer.js";
import { RenderPass } from "three/addons/postprocessing/RenderPass.js";
import { ShaderPass } from "three/addons/postprocessing/ShaderPass.js";
import { UnrealBloomPass } from "three/addons/postprocessing/UnrealBloomPass.js";
import { OutputPass } from "three/addons/postprocessing/OutputPass.js";
import { HorizontalTiltShiftShader } from "three/addons/shaders/HorizontalTiltShiftShader.js";
import { VerticalTiltShiftShader } from "three/addons/shaders/VerticalTiltShiftShader.js";
import { VignetteShader } from "three/addons/shaders/VignetteShader.js";

export interface StageActor {
  id: CrewId;
  position: T.Vector3;
  heading: number;
  joined: boolean;
}

export interface StageBeat {
  event: Pick<HeistEvent, "action" | "ok" | "to">;
  actor: StageActor;
  position: T.Vector3;
  target: T.Vector3;
  heading: number;
  p: number;
  gait: number;
  pace: number;
}

const FLAT = new T.Plane(new T.Vector3(0, 1, 0), 0);

/** Retro screen: film grain, faint scanlines, colour fringing toward the edges, a teal/magenta split tone. */
const RetroShader = {
  uniforms: {
    tDiffuse: { value: null }, time: { value: 0 }, resolution: { value: new T.Vector2(1, 1) },
    grain: { value: .055 }, scan: { value: .07 }, aberration: { value: .0065 },
  },
  vertexShader: `
    varying vec2 vUv;
    void main() { vUv = uv; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }`,
  fragmentShader: `
    uniform sampler2D tDiffuse;
    uniform float time;
    uniform vec2 resolution;
    uniform float grain;
    uniform float scan;
    uniform float aberration;
    varying vec2 vUv;
    float hash(vec2 p) { return fract(sin(dot(p, vec2(12.9898, 78.233))) * 43758.5453); }
    void main() {
      vec2 d = vUv - .5;
      vec2 shift = d * aberration * dot(d, d) * 4.0;
      vec3 color = vec3(texture2D(tDiffuse, vUv + shift).r, texture2D(tDiffuse, vUv).g, texture2D(tDiffuse, vUv - shift).b);
      color *= 1.0 - scan * (.5 + .5 * sin(vUv.y * resolution.y * 1.6));
      color += (hash(floor(vUv * resolution) + fract(time) * 97.0) - .5) * grain;
      float l = dot(color, vec3(.299, .587, .114));
      color = mix(color, color * vec3(.86, 1.02, 1.1), (1.0 - l) * .3);
      color = mix(color, color * vec3(1.08, .95, 1.06), l * .22);
      gl_FragColor = vec4(color, 1.0);
    }`,
};

/** Solid, lit meshes cast shadows; glows, decals, outlines and contact blobs don't. */
function castsShadow(node: T.Object3D): node is T.Mesh {
  if (!(node instanceof T.Mesh) || node.userData.isOutline || Array.isArray(node.material)) return false;
  if (node.userData.standee) return true; // alpha-tested cut-outs cast the shadow of their outline
  const material = node.material as T.Material;
  return !(material instanceof T.MeshBasicMaterial) && !material.transparent;
}
const keys = new Set(["w", "a", "s", "d", "arrowup", "arrowleft", "arrowdown", "arrowright"]);


export class StageView {
  private renderer: T.WebGLRenderer;
  private composer!: EffectComposer;
  private bloom!: UnrealBloomPass;
  private tiltH!: ShaderPass;
  private tiltV!: ShaderPass;
  private retro!: ShaderPass;
  private key!: T.DirectionalLight;
  private scene = new T.Scene();
  private places = new Map<string, Built>();
  private place!: Place;
  private built!: Built;
  private camera = new T.PerspectiveCamera(43, 2, .1, 120);
  private actors = new Map(CREW_IDS.map(id => [id, buildChibi(id)]));
  private models = new Map<CrewId, CrewModel>(); // members drawn from a .glb instead of the procedural chibi
  private explorer = buildChibi("kitsu");
  private effects = new StageEffects(this.scene);
  private accentLight = new T.PointLight("#dcf4ff", 0, 6.8, 2);
  private cursor = part(this.scene, new T.TorusGeometry(.32, .025, 8, 28), glow("#b0fff2"), 0, .049, 0);
  private focus = new T.Vector3(0, .99, -1.12);
  private desiredFocus = new T.Vector3();
  private desiredCamera = new T.Vector3();
  private explorerGoal = new T.Vector3();
  private movement = new T.Vector3();
  private ray = new T.Raycaster();
  private orbit = .41;
  private pitch = .52;
  private zoom = 1;
  private stride = 0;
  private ambientTime = 0;
  private preview: { beat: StageBeat; elapsed: number } | null = null;
  private keysHeld = new Set<string>();
  private goal = false;
  private pointer: { x: number; y: number; moved: boolean } | undefined;
  private running = true;
  private snap = false; // jump the camera instead of easing (a cut to another place)
  exploring = false;

  constructor(private canvas: HTMLCanvasElement, context: WebGL2RenderingContext, unavailable: (lost: boolean) => void) {
    this.renderer = new T.WebGLRenderer({ canvas, context });
    this.renderer.outputColorSpace = T.SRGBColorSpace;
    this.renderer.toneMapping = T.ACESFilmicToneMapping;
    this.renderer.toneMappingExposure = 1.32;
    // the same light everywhere: the places bring their own glows
    this.scene.add(new T.HemisphereLight("#d7e4ff", "#794375", 2.1));
    const key = this.key = new T.DirectionalLight("#ffe9f0", 2.9);
    key.position.set(-6, 13, 12);
    key.castShadow = true; // soft real shadows: the toy-diorama look
    key.shadow.mapSize.set(2048, 2048);
    key.shadow.bias = -.0004;
    key.shadow.normalBias = .02;
    key.shadow.radius = 4;
    Object.assign(key.shadow.camera, { left: -18, right: 18, top: 14, bottom: -14, near: 1, far: 60 });
    this.scene.add(key, key.target);
    this.renderer.shadowMap.enabled = true;
    this.renderer.shadowMap.type = T.PCFSoftShadowMap;

    // post: neon bloom, a tilt-shift that makes the stage read as a miniature, a soft vignette
    this.composer = new EffectComposer(this.renderer);
    this.composer.addPass(new RenderPass(this.scene, this.camera));
    this.bloom = new UnrealBloomPass(new T.Vector2(512, 512), .6, .5, .9); // only real lights glow
    this.composer.addPass(this.bloom);
    this.tiltH = new ShaderPass(HorizontalTiltShiftShader);
    this.tiltV = new ShaderPass(VerticalTiltShiftShader);
    this.tiltH.uniforms.r.value = this.tiltV.uniforms.r.value = .5;
    this.composer.addPass(this.tiltH);
    this.composer.addPass(this.tiltV);
    const vignette = new ShaderPass(VignetteShader);
    vignette.uniforms.offset.value = .95;
    vignette.uniforms.darkness.value = 1.15;
    this.composer.addPass(vignette);
    this.composer.addPass(new OutputPass());
    this.retro = new ShaderPass(RetroShader); // after the output pass: grain and scanlines live in screen space
    this.composer.addPass(this.retro);
    const rim = new T.DirectionalLight("#91d8ff", 1.65);
    rim.position.set(5, 5, -10);
    this.scene.add(rim);
    this.setPlace(HIDEOUT);
    for (const rig of [...this.actors.values(), this.explorer]) {
      rig.root.traverse(node => { if (castsShadow(node)) node.castShadow = true; });
    }
    for (const rig of this.actors.values()) this.scene.add(rig.root);
    void loadCrewModels(CREW_IDS).then(models => {
      for (const [id, model] of models) {
        this.scene.remove(this.actors.get(id)!.root);
        model.root.traverse(node => { if (castsShadow(node)) node.castShadow = true; });
        this.scene.add(model.root);
        this.models.set(id, model);
      }
    });
    this.scene.add(this.accentLight);
    this.explorer.root.position.set(-6.8, 0, 3.1);
    this.explorer.root.visible = false;
    this.scene.add(this.explorer.root);
    this.cursor.rotation.x = -Math.PI / 2;
    this.cursor.visible = false;
    this.camera.position.set(12.1, 15.4, 27);
    this.camera.lookAt(this.focus);

    canvas.addEventListener("webglcontextlost", (e) => {
      e.preventDefault();
      this.running = false;
      this.clearPreview();
      unavailable(true);
    });
    canvas.addEventListener("webglcontextrestored", () => {
      this.running = true;
      unavailable(false);
    });
    new ResizeObserver(() => this.resize()).observe(canvas);
    this.resize();
    this.bindControls();
  }

  private resize() {
    const { clientWidth: w, clientHeight: h } = this.canvas;
    if (!w || !h) return;
    this.camera.aspect = w / h;
    this.camera.updateProjectionMatrix();
    const ratio = Math.min(devicePixelRatio, 1.65);
    this.renderer.setPixelRatio(ratio);
    this.renderer.setSize(w, h, false);
    this.composer?.setPixelRatio(ratio);
    this.composer?.setSize(w, h);
    if (this.tiltH) {
      this.tiltH.uniforms.h.value = 2.2 / (w * ratio);
      this.tiltV.uniforms.v.value = 2.2 / (h * ratio);
      this.retro.uniforms.resolution.value.set(w * ratio, h * ratio);
    }
  }

  /** Move the stage to a place (built once, then kept). */
  setPlace(place: Place) {
    if (this.place?.id === place.id) return;
    if (this.built) this.scene.remove(this.built.group);
    let built = this.places.get(place.id);
    if (!built) {
      built = place.build();
      this.places.set(place.id, built);
    }
    this.place = place;
    this.built = built;
    this.scene.add(built.group);
    built.group.traverse(node => {
      if (castsShadow(node)) {
        node.receiveShadow = true;
        node.castShadow = true;
      }
    });
    if (this.key) { // keep the shadow camera on the place
      const [fx, fz] = built.layout.overview.focus;
      this.key.target.position.set(fx, 0, fz);
      this.key.position.set(fx - 6, 13, fz + 12);
    }
    this.scene.background = new T.Color(place.background);
    this.scene.fog = new T.FogExp2(place.fog[0], place.fog[1]);
    const [x, z] = built.layout.overview.focus;
    this.focus.set(x, .85, z); // cut, don't pan, to a new place
    this.snap = true;
    const [ex, ez] = built.layout.stage;
    this.explorer.root.position.set(ex, 0, ez);
  }

  get layout() { return this.built.layout; }
  get placeId() { return this.place.id; }

  private walkable(point: T.Vector3) {
    const [minX, maxX, minZ, maxZ] = this.built.layout.bounds;
    point.x = T.MathUtils.clamp(point.x, minX, maxX);
    point.z = T.MathUtils.clamp(point.z, minZ, maxZ);
    return point;
  }

  previewSkill(id: CrewId) {
    if (!this.running) return;
    this.setExplore(false);
    const [sx, sz] = this.built.layout.stage;
    const position = new T.Vector3(sx, 0, sz);
    const heading = .52;
    this.preview = {
      elapsed: 0,
      beat: {
        event: { action: SIGNATURE_SKILLS[id].action, ok: true },
        actor: { id, position, heading, joined: true },
        position, heading, target: new T.Vector3(sx + .65, 0, sz + 1), p: 0, gait: 0, pace: 0,
      },
    };
    this.canvas.parentElement?.setAttribute("data-skill-preview", "");
  }

  clearPreview() {
    this.preview = null;
    this.canvas.parentElement?.removeAttribute("data-skill-preview");
  }

  setExplore(enabled: boolean) {
    this.clearPreview();
    this.exploring = enabled;
    this.keysHeld.clear();
    this.goal = false;
    this.pointer = undefined;
    if (enabled) this.canvas.focus({ preventScroll: true });
  }

  private bindControls() {
    const canvas = this.canvas;
    canvas.addEventListener("keydown", e => {
      const key = e.key.toLowerCase();
      if (!this.exploring || !keys.has(key) || e.altKey || e.ctrlKey || e.metaKey) return;
      e.preventDefault();
      this.keysHeld.add(key);
      this.goal = false;
    });
    canvas.addEventListener("keyup", e => this.keysHeld.delete(e.key.toLowerCase()));
    canvas.addEventListener("blur", () => this.keysHeld.clear());
    window.addEventListener("blur", () => this.keysHeld.clear());

    canvas.addEventListener("pointerdown", e => {
      if (!this.exploring || !e.isPrimary || e.button !== 0) return;
      canvas.focus({ preventScroll: true });
      this.pointer = { x: e.clientX, y: e.clientY, moved: false };
      canvas.setPointerCapture(e.pointerId);
    });
    canvas.addEventListener("pointermove", e => {
      if (!this.pointer || !e.isPrimary) return;
      const dx = e.clientX - this.pointer.x;
      const dy = e.clientY - this.pointer.y;
      if (!this.pointer.moved && Math.hypot(dx, dy) < 5) return;
      this.orbit = T.MathUtils.clamp(this.orbit - dx * .009, -1.16, 1.16);
      this.pitch = T.MathUtils.clamp(this.pitch + dy * .006, .24, 1.0);
      this.pointer = { x: e.clientX, y: e.clientY, moved: true };
    });
    canvas.addEventListener("pointerup", e => {
      const pointer = this.pointer;
      this.pointer = undefined;
      if (!pointer || pointer.moved || !e.isPrimary) return;
      const rect = canvas.getBoundingClientRect();
      this.ray.setFromCamera(new T.Vector2((e.clientX - rect.left) / rect.width * 2 - 1, 1 - (e.clientY - rect.top) / rect.height * 2), this.camera);
      const hit = this.ray.ray.intersectPlane(FLAT, this.explorerGoal);
      this.goal = !!hit;
      if (this.goal) this.walkable(this.explorerGoal);
    });
    canvas.addEventListener("lostpointercapture", () => { this.pointer = undefined; });
    canvas.addEventListener("wheel", e => {
      if (!this.exploring || document.activeElement !== canvas || e.ctrlKey || e.metaKey) return;
      this.zoom = T.MathUtils.clamp(this.zoom + e.deltaY * .0013, .65, 1.44);
      e.preventDefault();
    }, { passive: false });
  }

  private moveExplorer(dt: number, clock: number, reduced: boolean) {
    const player = this.explorer.root.position;
    const held = (key: string, arrow: string) => this.keysHeld.has(key) || this.keysHeld.has(arrow);
    const x = Number(held("d", "arrowright")) - Number(held("a", "arrowleft"));
    const z = Number(held("s", "arrowdown")) - Number(held("w", "arrowup"));
    this.movement.set(x, 0, z);
    const distance = this.goal ? player.distanceTo(this.explorerGoal) : Infinity;
    if (this.goal) this.movement.subVectors(this.explorerGoal, player);
    else this.movement.applyAxisAngle(T.Object3D.DEFAULT_UP, this.orbit);
    let pace = 0;
    if (this.movement.lengthSq() > .0002) {
      this.movement.normalize();
      this.explorer.heading.rotation.y = Math.atan2(this.movement.x, this.movement.z);
      const previousX = player.x;
      const previousZ = player.z;
      player.addScaledVector(this.movement, Math.min(5.0 * dt, distance));
      this.walkable(player);
      const travelled = Math.hypot(player.x - previousX, player.z - previousZ);
      this.stride += travelled * 4.9;
      pace = clamp(travelled / Math.max(.001, dt) / 4.8);
    }
    if (distance < .075) this.goal = false;
    this.cursor.visible = this.goal;
    this.cursor.position.set(this.explorerGoal.x, .049, this.explorerGoal.z);
    poseRig(this.explorer, "kitsu", reduced ? 0 : clock, this.stride, reduced ? pace * .55 : pace);
  }

  render(actors: Iterable<StageActor>, beat: StageBeat | null, dt: number, clock: number, reduced: boolean, showAll: boolean) {
    if (!this.running) return;
    if (this.preview) {
      this.preview.elapsed += dt;
      const duration = 3.35;
      if (this.preview.elapsed >= duration) this.clearPreview();
      else {
        beat = this.preview.beat;
        beat.p = reduced ? .60 : clamp(this.preview.elapsed / duration);
      }
    }
    if (!reduced) this.ambientTime += dt;
    this.built.update(reduced ? 0 : this.ambientTime);
    const activities = this.built.activities;
    for (const actor of actors) {
      const rig = this.actors.get(actor.id)!;
      const active = beat?.actor.id === actor.id ? beat : null;
      const receiving = beat?.event.action === "message" && beat.event.to === actor.id;
      rig.root.visible = (active || actor.joined || showAll || this.exploring || receiving) && !(this.exploring && actor.id === "kitsu");
      const model = this.models.get(actor.id);
      if (model) model.root.visible = rig.root.visible;
      if (!rig.root.visible) continue;
      rig.root.position.copy(active ? active.position : actor.position);
      rig.heading.rotation.y = active ? active.heading : actor.heading;
      const bias = (CREW_IDS.indexOf(actor.id) % 3 - 1) * .85;
      const patrol = this.exploring && !reduced && (actor.id === "riot" || actor.id === "wire");
      const phase = clock * .82 + bias;
      if (patrol) {
        const drift = Math.cos(phase);
        rig.root.position.x += 1.25 * Math.sin(phase);
        rig.root.position.z += .52 * Math.cos(phase);
        rig.heading.rotation.y = Math.atan2(drift * 1.25, -.52 * Math.sin(phase));
      }
      // at the hideout, members not on a beat go about their own business
      const activity = !active && !patrol && activities ? activities[actor.id] : undefined;
      const busy = activity?.action ? .47 + Math.sin(clock * .9 + bias) * .05 : 0;
      poseRig(rig, actor.id, reduced ? 0 : clock + bias, active ? active.gait : patrol ? clock * 6 : 0,
        active ? active.pace : patrol ? .48 : 0, active ? active.event.action : activity?.action,
        active ? active.p : busy);
      if (activity?.sit) sit(rig, clock + bias);
      if (model) {
        model.root.position.copy(rig.root.position);
        model.heading.rotation.y = rig.heading.rotation.y;
        model.face?.(this.camera);
        model.animate(reduced ? 0 : dt, active ? active.pace : patrol ? .48 : 0,
          active ? active.event.action : activity?.action, !!activity?.sit);
      }
    }

    this.explorer.root.visible = this.exploring;
    this.cursor.visible = false;
    if (this.exploring) this.moveExplorer(dt, clock, reduced);
    if (beat && !this.exploring) {
      this.effects.update(beat.event, beat.actor.id, beat.position, beat.target, beat.heading, beat.p);
    } else this.effects.hide();

    this.accentLight.intensity = 0;
    if (beat && !this.exploring) {
      this.accentLight.position.set(beat.position.x - 1.22, 2.9, beat.position.z + 1.72);
      this.accentLight.color.set(CREW_INFO[beat.actor.id].color);
      this.accentLight.intensity = 2.5 + 2 * Math.sin(beat.p * Math.PI); // a touch of colour, not a spotlight
    }

    const narrow = this.camera.aspect < 1.55;
    let distance = narrow ? 29 : 27;
    let angle = .33;
    let pitch = .53;
    if (this.exploring) {
      this.desiredFocus.copy(this.explorer.root.position);
      distance = (narrow ? 10.2 : 10.7) * this.zoom;
      angle = this.orbit;
      pitch = this.pitch;
    } else if (beat) {
      const exchange = beat.event.action === "message";
      this.desiredFocus.copy(beat.position).lerp(beat.target, exchange ? .5 : .28);
      distance = (narrow ? 8.5 : 9.8) + beat.pace * 3.3
        + (exchange ? beat.position.distanceTo(beat.target) * .67 : 0);
      angle = beat.target.z < -2.5 ? -.52 : .26;
      pitch = .47;
      if (this.preview) {
        distance = narrow ? 5.35 : 5.6;
        angle = -.02;
        pitch = .23;
      }
    } else {
      const { focus: [fx, fz], distance: far, angle: overAngle, pitch: overPitch } = this.built.layout.overview;
      this.desiredFocus.set(fx, 0, fz);
      distance = far * (narrow ? 1.07 : 1);
      angle = overAngle;
      pitch = overPitch;
    }
    this.desiredFocus.y = this.preview ? 1.24 : this.exploring || beat ? 1.06 : .85;

    const smooth = reduced || this.snap ? 1 : 1 - Math.exp(-dt * 5.4);
    this.snap = false;
    this.focus.lerp(this.desiredFocus, smooth);
    this.desiredCamera.set(Math.sin(angle) * Math.cos(pitch) * distance, Math.sin(pitch) * distance, Math.cos(angle) * Math.cos(pitch) * distance);
    this.desiredCamera.add(this.focus);
    this.camera.position.lerp(this.desiredCamera, smooth);
    this.camera.lookAt(this.focus);
    if (!reduced) this.retro.uniforms.time.value = clock; // still grain when motion is reduced
    // the miniature blur belongs to the wide view: close-ups stay sharp
    const blur = 2.4 * T.MathUtils.clamp((this.camera.position.distanceTo(this.focus) - 9) / 16, .12, 1);
    const ratio = this.renderer.getPixelRatio();
    this.tiltH.uniforms.h.value = blur / (this.canvas.clientWidth * ratio || 1);
    this.tiltV.uniforms.v.value = blur / (this.canvas.clientHeight * ratio || 1);
    this.composer.render(dt);
  }
}
