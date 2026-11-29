import { Vector3 } from "three";
import { CREW_IDS, crewProfile, isCrew, sourceLabel, type CrewId } from "./crew";
import { BEATS, clamp, ease } from "./choreography";
import type { HeistEvent } from "./types";
import { StageView, type StageActor, type StageBeat } from "./stage/view";
import { HEISTS, HIDEOUT, placeFor, type Layout, type Place } from "./stage/places";

// Without WebGL nothing is drawn, but beats still need somewhere to go.
const NO_STAGE: Layout = {
  roster: Object.fromEntries(CREW_IDS.map((id, i) => [id, [i * 2 - 9, 1]])) as Layout["roster"],
  terminals: [[-9, -3], [-3, -3], [3, -3], [9, -3]], work: [1, -.2], entry: [-10, 3], backstage: [12, 3],
  dropoff: [9.7, 2.4], bounds: [-14, 14, -2, 8], stage: [-2, 4], overview: { focus: [0, -1], distance: 27, angle: .3, pitch: .5 },
};

/** The night, in phases: the hideout, the briefing, the cut to the place, the job, back home. */
type Phase = "base" | "briefing" | "deploy" | "heist" | "wrap";
const BRIEFING_S = 2.6;
const CURTAIN_S = 1.1;
const WRAP_S = 2.2;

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
  /** The curtain between places: a title card while down, null when it lifts. */
  onCurtain?: (card: { title: string; caption: string } | null) => void;
  /** What the stage is about when no beat is playing (the HUD). */
  onCaption?: (agent: string, action: string, target: string) => void;
  onLog?: (text: string, crew: string, event: HeistEvent) => void;
  onPublish?: () => void;
  onProgress?: (done: number, total: number) => void;
  onUnavailable?: (lost: boolean) => void;
}

const point = (x: number, z: number) => new Vector3(x, 0, z);
const direction = (from: Vector3, to: Vector3) => Math.atan2(to.x - from.x, to.z - from.z);

export class TrainScene {
  private actors = new Map<CrewId, Actor>(CREW_IDS.map(id => [id, {
    id, position: point(0, 0), heading: .3, joined: false, bag: 0,
  }]));
  private place: Place = HEISTS[0];
  private phase: Phase = "base";
  private phaseTime = 0;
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
  get finished() { return !this.live && this.cursor >= this.events.length && !this.beat && this.phase === "base"; }
  get isLive() { return this.live; }
  get placeName() { return this.place.name; }

  private get layout(): Layout { return this.view?.layout ?? NO_STAGE; }

  /** A night's events, played at the place its date belongs to. */
  load(events: HeistEvent[], date?: string) {
    this.live = false;
    this.events = events;
    this.place = date ? placeFor(date) : HEISTS[0];
    this.reset();
  }

  /** Live mode: the scene starts empty and plays each event as `append` delivers it. */
  startLive(date?: string) {
    this.load([], date);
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
    this.goHome();
    this.report();
  }

  /** Everyone back at the hideout, about their own business. */
  private goHome() {
    this.phase = "base";
    this.phaseTime = 0;
    this.view?.setPlace(HIDEOUT);
    const layout = this.layout;
    for (const actor of this.actors.values()) {
      actor.position.copy(point(...layout.roster[actor.id]));
      actor.heading = .3;
      actor.joined = true;
      actor.bag = 0;
    }
    this.hooks.onCaption?.("NIGHT LINE", HIDEOUT.name, this.events.length ? `Phi vụ kế tiếp: ${this.place.name}` : HIDEOUT.caption);
  }

  /** The cut to the job's place: the crew starts off stage and comes in as the night's events say. */
  private goOut() {
    this.view?.setPlace(this.place);
    this.stations.clear();
    this.stationCursor = 0;
    const layout = this.layout;
    for (const actor of this.actors.values()) {
      actor.position.copy(point(...layout.roster[actor.id]));
      actor.heading = .3;
      actor.joined = false;
      actor.bag = 0;
    }
  }

  /** Move through the phases around the job; false while the job itself is playing. */
  private advancePhase(dt: number): boolean {
    if (this.phase === "heist") {
      if (!this.live && this.cursor >= this.events.length && !this.beat) {
        this.phase = "wrap";
        this.phaseTime = 0;
        this.hooks.onCaption?.("NIGHT LINE", "Phi vụ hoàn tất", this.place.name);
      }
      return this.phase !== "heist";
    }
    if (this.phase === "base") {
      if (this.cursor < this.events.length || (this.live && this.events.length)) {
        this.phase = "briefing";
        this.phaseTime = 0;
        this.hooks.onCaption?.("VEGA", "Giao nhiệm vụ", `Mục tiêu đêm nay: ${this.place.name}`);
      }
      return true;
    }
    // the briefing follows the playback speed a little; the curtain always gets its full time on screen
    this.phaseTime += this.phase === "briefing" ? dt * Math.min(2, Math.max(1, this.speed)) : dt;
    if (this.phase === "briefing" && this.phaseTime >= BRIEFING_S) {
      this.phase = "deploy";
      this.phaseTime = 0;
      this.hooks.onCurtain?.({ title: this.place.name, caption: this.place.caption });
    } else if (this.phase === "deploy" && this.phaseTime >= CURTAIN_S) {
      this.goOut();
      this.phase = "heist";
      this.hooks.onCurtain?.(null);
    } else if (this.phase === "wrap" && this.phaseTime >= WRAP_S) {
      this.hooks.onCurtain?.({ title: HIDEOUT.name, caption: "Về căn cứ" });
      setTimeout(() => this.hooks.onCurtain?.(null), CURTAIN_S * 1000);
      this.goHome();
      this.playing = false;
      this.report();
    }
    return true;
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
    if (this.finished && !this.events.length) return;
    if (this.finished) this.reset();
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
    if (this.phase === "base" || this.phase === "briefing" || this.phase === "deploy") this.goOut();
    this.phase = "heist";
    this.hooks.onCurtain?.(null);
    while (this.beat || this.cursor < this.events.length) {
      if (this.beat) this.settle();
      else this.beat = this.start(this.events[this.cursor++]);
    }
    if (this.live) this.report();
    else {
      this.goHome();
      this.pause();
    }
  }

  private report() {
    this.hooks.onProgress?.(this.cursor, this.events.length);
  }

  private station(event: HeistEvent) {
    const key = event.target ?? event.label;
    if (!key) return undefined;
    let station = this.stations.get(key);
    if (!station) {
      const terminals = this.layout.terminals;
      station = point(...terminals[this.stationCursor++ % terminals.length]);
      this.stations.set(key, station);
    }
    return station;
  }

  /** Where a scout stands to work a terminal. */
  private workAt(station: Vector3) {
    const [dx, dz] = this.layout.work;
    return point(station.x + dx, station.z + dz);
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
        from = point(...(scout ? this.layout.entry : this.layout.backstage));
        to = point(...this.layout.roster[actor.id]);
        target = to.clone();
        const purpose = { pass: "chuyến rà nguồn", mail: "xử lý tin nhắn", fence: "kiểm định nguồn", draft: "soạn bản nháp", audit: "kiểm toán bản nháp" };
        log = event.kind ? `${name} bắt đầu ${purpose[event.kind]}.` : `${name} vào vị trí.`;
        break;
      case "approach":
        if (station) to = this.workAt(station);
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
        if (station) to = this.workAt(station);
        log = `${name} đọc hồ sơ: ${title}`;
        break;
      case "grab":
        if (station) to = this.workAt(station);
        log = `${name} thu thập: ${title}${score ? ` ★${score}` : ""}`;
        break;
      case "exit":
        to = point(...this.layout.roster[actor.id]);
        if (scout && actor.bag) {
          const slot = CREW_IDS.indexOf(actor.id);
          const [fx, fz] = this.layout.dropoff;
          to = point(fx - 1.65 - slot % 3 * 1.35, fz + .12 + Math.floor(slot / 3) * 1.18);
          target = point(fx, fz);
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
    this.clock += dt; // the hideout lives on between jobs
    if (this.playing && (this.visible || !this.hasContext) && !this.advancePhase(dt)) {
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
    }
    if (this.view && this.visible) {
      this.visual = this.phase === "heist" || this.phase === "wrap" ? this.renderBeat(reduced) : null;
      this.view.render(this.actors.values(), this.visual, dt, this.clock, reduced,
        this.phase === "base" || this.phase === "briefing");
    }
    requestAnimationFrame(this.frame);
  };
}
