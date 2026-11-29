import { Vector3 } from "three";
import { CREW_IDS, crewProfile, isCrew, sourceLabel, type CrewId } from "./crew";
import { BEATS, clamp, ease } from "./choreography";
import type { HeistEvent } from "./types";
import { StageView, type StageActor, type StageBeat } from "./stage/view";
import { FENCE_X, GATE_X, TERMINALS, TERMINAL_Z } from "./stage/world";

const ROSTER: Record<CrewId, [number, number]> = {
  kitsu: [-8.9, 2.3],
  doc: [-6.0, -.9],
  patch: [-2.9, 1.0],
  ghost: [-.8, -1.0],
  lens: [2.3, .9],
  riot: [4.8, -1.1],
  wire: [6.7, 1.3],
  moth: [FENCE_X, 2.4],
  vega: [10.7, -1.2],
  noir: [12.4, 2.5],
};

interface Actor extends StageActor { bag: number }

interface Beat {
  event: HeistEvent;
  actor: Actor;
  from: Vector3;
  to: Vector3;
  target: Vector3;
  duration: number;
  distance: number;
  elapsed: number;
}

interface SceneHooks {
  onLog?: (text: string, crew: string, event: HeistEvent) => void;
  onPublish?: () => void;
  onProgress?: (done: number, total: number) => void;
  onUnavailable?: (lost: boolean) => void;
}

const point = (x: number, z: number) => new Vector3(x, 0, z);
const direction = (from: Vector3, to: Vector3) => Math.atan2(to.x - from.x, to.z - from.z);

export class TrainScene {
  private actors = new Map<CrewId, Actor>(CREW_IDS.map(id => [id, {
    id, position: point(...ROSTER[id]), heading: .3, joined: false, bag: 0,
  }]));
  private stations = new Map<string, Vector3>();
  private view: StageView | null = null;
  private hasContext = false;
  private events: HeistEvent[] = [];
  private beat: Beat | null = null;
  private stationCursor = 0;
  private cursor = 0;
  private playing = false;
  private live = false; // events arrive while the run happens: wait for more instead of stopping
  private visible = true;
  private last = 0;
  private clock = 0;
  private visual: StageBeat | null = null;
  private motion = matchMedia("(prefers-reduced-motion: reduce)");
  speed = 1;

  constructor(canvas: HTMLCanvasElement, private hooks: SceneHooks = {}) {
    try {
      const context = canvas.getContext("webgl2", { antialias: true, powerPreference: "high-performance" });
      if (context) {
        this.view = new StageView(canvas, context, lost => {
          this.hasContext = !lost;
          if (lost) {
            this.view?.setExplore(false);
            this.pause();
          }
          this.hooks.onUnavailable?.(lost);
        });
        this.hasContext = true;
      }
    } catch {
      this.view = null;
    }
    this.hooks.onUnavailable?.(!this.hasContext);
    new IntersectionObserver(([entry]) => { this.visible = entry.isIntersecting; }).observe(canvas);
    requestAnimationFrame(this.frame);
  }

  get isPlaying() { return this.playing; }
  get isExploring() { return this.view?.exploring ?? false; }
  get finished() { return !this.live && this.cursor >= this.events.length && !this.beat; }
  get isLive() { return this.live; }

  load(events: HeistEvent[]) {
    this.live = false;
    this.events = events;
    this.reset();
  }

  /** Live mode: the scene starts empty and plays each event as `append` delivers it. */
  startLive() {
    this.load([]);
    this.live = true;
    this.playing = true;
    this.report();
  }

  append(event: HeistEvent) {
    this.events.push(event);
    this.report();
  }

  /** The run is over: play what is queued, then stop as a replay would. */
  endLive() {
    this.live = false;
    this.report();
  }

  reset() {
    this.view?.clearPreview();
    this.playing = false;
    this.cursor = this.stationCursor = 0;
    this.beat = null;
    this.stations.clear();
    for (const actor of this.actors.values()) {
      actor.position.copy(point(...ROSTER[actor.id]));
      actor.heading = .3;
      actor.joined = false;
      actor.bag = 0;
    }
    this.report();
  }

  setExplore(enabled: boolean) {
    if (!this.hasContext || !this.view) return;
    if (enabled) this.pause();
    this.view.setExplore(enabled);
  }

  previewSkill(id: CrewId) {
    if (!this.hasContext || !this.view) return;
    this.pause();
    this.view.previewSkill(id);
  }

  play() {
    if (this.finished) return;
    this.setExplore(false);
    this.playing = true;
    this.report();
  }

  pause() {
    this.playing = false;
    this.report();
  }

  skip() {
    this.view?.clearPreview();
    // play out what has arrived; live, the scene then keeps waiting for the next event
    while (this.beat || this.cursor < this.events.length) {
      if (this.beat) this.settle();
      else this.beat = this.start(this.events[this.cursor++]);
    }
    if (this.live) this.report();
    else this.pause();
  }

  private report() {
    this.hooks.onProgress?.(this.cursor, this.events.length);
  }

  private station(event: HeistEvent) {
    const key = event.target ?? event.label;
    if (!key) return undefined;
    let station = this.stations.get(key);
    if (!station) {
      station = point(TERMINALS[this.stationCursor++ % TERMINALS.length], TERMINAL_Z);
      this.stations.set(key, station);
    }
    return station;
  }

  private start(event: HeistEvent): Beat | null {
    if (!Object.hasOwn(BEATS, event.action)) return null;
    const sender = crewProfile(event.crew)?.name ?? event.crew;
    const recipient = event.to ? crewProfile(event.to)?.name ?? event.to : "đội";
    const message = `${sender} → ${recipient}: ${event.text ?? ""}`;
    if (!isCrew(event.crew)) {
      const log = event.action === "message" ? message : `${sender} · ${BEATS[event.action].label}`;
      this.hooks.onLog?.(log, event.crew, event);
      return null;
    }
    const actor = this.actors.get(event.crew)!;
    const { action, count = 0, title = "", score, reason } = event;
    const label = event.label ?? sourceLabel(event.target ?? event.source);
    const name = sender;
    const scout = crewProfile(actor.id)?.role === "scout";
    const station = this.station(event);
    const version = event.version === undefined ? "" : ` v${event.version}`;
    let from = actor.position.clone();
    let to = from.clone();
    let target = station?.clone() ?? from.clone();
    let log: string;
    actor.joined = true;

    switch (action) {
      case "enter":
        from = scout ? point(GATE_X, 3.4) : point(12.5, 3.1);
        to = scout ? point(ROSTER[actor.id][0], -.78)
          : actor.id === "noir" ? point(11.55, 2.42)
          : point(actor.id === "moth" ? 8.5 : 10.0, 2.1);
        target = to.clone();
        const purpose = { pass: "chuyến rà nguồn", mail: "xử lý tin nhắn", fence: "kiểm định nguồn", draft: "soạn bản nháp", audit: "kiểm toán bản nháp" };
        log = event.kind ? `${name} bắt đầu ${purpose[event.kind]}.` : `${name} lên tàu.`;
        break;
      case "approach":
        if (station) to = point(station.x + .99, TERMINAL_Z - .2);
        log = `${name} tiếp cận ${label}.`;
        break;
      case "seed":
        log = `${name} ghi nhớ ${count} link ở ${label} (lần đầu ghé).`;
        break;
      case "case":
        log = `${name} rà ${label}: ${count ? `${count} món mới` : "không có gì mới"}.`;
        break;
      case "bust":
        log = `${name} bị chặn ở ${label}.`;
        break;
      case "peek":
        if (station) to = point(station.x + .99, TERMINAL_Z - .2);
        log = `${name} đọc hồ sơ: ${title}`;
        break;
      case "grab":
        if (station) to = point(station.x + .99, TERMINAL_Z - .2);
        log = `${name} thu thập: ${title}${score ? ` ★${score}` : ""}`;
        break;
      case "exit":
        to = point(...ROSTER[actor.id]);
        if (scout && actor.bag) {
          const slot = CREW_IDS.indexOf(actor.id);
          to = point(FENCE_X - 1.65 - slot % 3 * 1.35, 2.52 + Math.floor(slot / 3) * 1.18);
          target = point(FENCE_X, 2.4);
        } else target = to.clone();
        log = scout
          ? `${name} rút về điểm hẹn${actor.bag ? ` với ${actor.bag} món` : ""}.`
          : `${name} xong việc.`;
        break;
      case "verify":
        target = point(from.x - .85, from.z + .95);
        log = `${name} kiểm định nguồn: ${event.ok ? "sạch" : "có vấn đề"}.`;
        break;
      case "drop":
        target = point(from.x + 1.15, from.z + .85);
        log = `${name} loại một tin${reason ? ` (${reason})` : ""}.`;
        break;
      case "clear":
        target = point(from.x - .85, from.z + .95);
        log = `${name} duyệt: ${title}`;
        break;
      case "search":
        target = point(from.x - 1.25, from.z + .7);
        log = `${name} tìm “${event.query ?? ""}”${label ? ` qua ${label}` : ""}: ${count} kết quả mới.`;
        break;
      case "message": {
        const other = event.to && isCrew(event.to) ? this.actors.get(event.to) : undefined;
        if (other) target = other.position.clone();
        log = message;
        break;
      }
      case "draft":
        target = point(from.x - .85, from.z + .95);
        log = `${name} soạn bản nháp${version}: ${title} (${count} tin).`;
        break;
      case "flag":
        target = point(from.x - .85, from.z + .95);
        log = `${name} báo lỗi bản nháp${version}${event.item ? ` · ${event.item}` : ""}: ${event.problem ?? ""}`;
        break;
      case "approve":
        target = point(from.x - .85, from.z + .95);
        log = `${name} phê duyệt bản nháp${version}.`;
        break;
      case "publish":
        target = point(from.x, from.z + 1.75);
        log = `${name} phát bản tin: ${title} (${count} tin).`;
        break;
    }
    const distance = from.distanceTo(to);
    this.hooks.onLog?.(log, actor.id, event);
    return { event, actor, from, to, target, distance, elapsed: 0, duration: Math.max(BEATS[action].duration, distance / 4.5 + .4) };
  }

  private settle() {
    const beat = this.beat;
    if (!beat) return;
    const { to, actor, event, target } = beat;
    actor.position.copy(to);
    actor.heading = to.distanceToSquared(target) > .05 ? direction(to, target) : .34;
    this.beat = null;
    if (event.action === "grab") actor.bag++;
    if (event.action === "exit") actor.bag = 0;
    if (event.action === "publish") this.hooks.onPublish?.();
  }

  private renderBeat(reduced: boolean) {
    const beat = this.beat;
    if (!beat) return null;
    const p = clamp(beat.elapsed / beat.duration);
    const moveUntil = beat.event.action === "peek" || beat.event.action === "grab" ? .61 : .82;
    const steps = reduced ? 1 : ease(p / moveUntil);
    const moving = beat.distance > .1 && steps < 1;
    const position = this.visual?.position ?? new Vector3();
    position.lerpVectors(beat.from, beat.to, steps);
    const heading = moving
      ? direction(beat.from, beat.to)
      : beat.to.distanceToSquared(beat.target) > .04 ? direction(beat.to, beat.target) : .34;
    const action = beat.event.action;
    const gesture = reduced ? .67 : beat.distance > .1 && (action === "peek" || action === "grab")
      ? clamp((p - .45) / .55) : p;

    return { event: beat.event, actor: beat.actor, position, target: beat.target, heading, p: gesture,
      gait: beat.distance * steps * 4.9, pace: moving ? Math.min(1, Math.sin(Math.PI * clamp(p / moveUntil)) * 2.3) : 0 };
  }

  private frame = (time: number) => {
    const dt = Math.min(.065, (time - (this.last || time)) / 1000);
    this.last = time;
    const reduced = this.motion.matches;
    if (this.playing || this.isExploring) this.clock += dt;
    if (this.playing && (this.visible || !this.hasContext)) {
      if (this.beat) {
        // live: when events arrive faster than they play (a scout casing many targets at once), catch up
        const backlog = this.live ? this.events.length - this.cursor : 0;
        this.beat.elapsed += dt * this.speed * (backlog > 12 ? 4 : backlog > 4 ? 2 : 1);
        if (this.beat.elapsed >= this.beat.duration) this.settle();
      }
      if (!this.beat && this.cursor < this.events.length) {
        this.beat = this.start(this.events[this.cursor++]);
        this.report();
      }
      if (this.finished) this.pause();
    }
    if (this.view && this.visible) {
      this.visual = this.renderBeat(reduced);
      this.view.render(this.actors.values(), this.visual, dt, this.clock, reduced, this.cursor === 0);
    }
    requestAnimationFrame(this.frame);
  };
}
