import * as T from "three";
import { CREW_IDS, CREW_INFO, type CrewId } from "../crew";
import { SIGNATURE_SKILLS, clamp } from "../choreography";
import type { HeistEvent } from "../types";
import { buildChibi, poseRig } from "./chibi";
import { buildCrowd } from "./crowd";
import { StageEffects } from "./effects";
import { glow, part } from "./meshes";
import { buildWorld } from "./world";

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
const keys = new Set(["w", "a", "s", "d", "arrowup", "arrowleft", "arrowdown", "arrowright"]);

function walkable(point: T.Vector3) {
  point.z = T.MathUtils.clamp(point.z, -2.29, 7.96);
  const width = point.z < .23 ? 11.46 : 14.9;
  point.x = T.MathUtils.clamp(point.x, -width, width);
  return point;
}

export class StageView {
  private renderer: T.WebGLRenderer;
  private updateWorld: (clock: number) => void;
  private updateCrowd: (clock: number) => void;
  private scene = new T.Scene();
  private camera = new T.PerspectiveCamera(43, 2, .1, 120);
  private actors = new Map(CREW_IDS.map(id => [id, buildChibi(id)]));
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
  exploring = false;

  constructor(private canvas: HTMLCanvasElement, context: WebGL2RenderingContext, unavailable: (lost: boolean) => void) {
    this.renderer = new T.WebGLRenderer({ canvas, context });
    this.renderer.outputColorSpace = T.SRGBColorSpace;
    this.renderer.toneMapping = T.ACESFilmicToneMapping;
    this.renderer.toneMappingExposure = 1.18;
    this.updateWorld = buildWorld(this.scene);
    this.updateCrowd = buildCrowd(this.scene);
    for (const rig of this.actors.values()) this.scene.add(rig.root);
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
    this.renderer.setPixelRatio(Math.min(devicePixelRatio, 1.65));
    this.renderer.setSize(w, h, false);
  }

  previewSkill(id: CrewId) {
    if (!this.running) return;
    this.setExplore(false);
    const position = new T.Vector3(-2, 0, 4.1);
    const heading = .52;
    this.preview = {
      elapsed: 0,
      beat: {
        event: { action: SIGNATURE_SKILLS[id].action, ok: true },
        actor: { id, position, heading, joined: true },
        position, heading, target: new T.Vector3(-1.35, 0, 5.1), p: 0, gait: 0, pace: 0,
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
      this.goal = !!hit && hit.x >= -16 && hit.x <= 16 && hit.z >= -4 && hit.z <= 9;
      if (this.goal) walkable(this.explorerGoal);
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
      // Keep the rail-side edges solid without snapping the explorer sideways.
      if (previousZ >= .23 && player.z < .23 && Math.abs(player.x) > 11.46) player.z = .23;
      walkable(player);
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
    this.updateWorld(reduced ? 0 : this.ambientTime);
    this.updateCrowd(reduced ? 0 : this.ambientTime);
    for (const actor of actors) {
      const rig = this.actors.get(actor.id)!;
      const active = beat?.actor.id === actor.id ? beat : null;
      const receiving = beat?.event.action === "message" && beat.event.to === actor.id;
      rig.root.visible = (active || actor.joined || showAll || this.exploring || receiving) && !(this.exploring && actor.id === "kitsu");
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
      poseRig(rig, actor.id, reduced ? 0 : clock + bias, active ? active.gait : patrol ? clock * 6 : 0,
        active ? active.pace : patrol ? .48 : 0, active ? active.event.action : undefined, active ? active.p : 0);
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
      this.accentLight.intensity = 8 + 5 * Math.sin(beat.p * Math.PI);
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
    } else this.desiredFocus.set(0, 0, -1.0);
    this.desiredFocus.y = this.preview ? 1.24 : this.exploring || beat ? 1.06 : .85;

    const smooth = reduced ? 1 : 1 - Math.exp(-dt * 5.4);
    this.focus.lerp(this.desiredFocus, smooth);
    this.desiredCamera.set(Math.sin(angle) * Math.cos(pitch) * distance, Math.sin(pitch) * distance, Math.cos(angle) * Math.cos(pitch) * distance);
    this.desiredCamera.add(this.focus);
    this.camera.position.lerp(this.desiredCamera, smooth);
    this.camera.lookAt(this.focus);
    this.renderer.render(this.scene, this.camera);
  }
}
