// The train car: a pixel scene that replays the night's heist from the event log.
import { CREW_INFO, SCOUTS, SPRITE_H, SPRITE_W, crewSprite, npcSprite, type Pose } from "./sprites";
import type { HeistEvent } from "./types";

const W = 320;
const H = 150;
const FLOOR_TOP = 121; // top of a standing sprite
const SEAT_TOP = 84; // top of a seated sprite
const SEATS = [14, 50, 86, 122, 158, 194];
const WINDOWS = [6, 70, 134, 198, 262].map((x) => ({ x, y: 18, w: 52, h: 46 }));
const HOME: Record<string, number> = { moth: 258, vega: 294, kitsu: 206, doc: 218, patch: 230, ghost: 242 };
const SPEED = 110; // px/s

interface Actor {
  id: string;
  x: number;
  tx: number;
  visible: boolean;
  flip: boolean;
  pose: Pose;
  poseUntil: number;
  bubble: string;
  bubbleUntil: number;
  bag: number;
}

interface Mark {
  target: string;
  label: string;
  seat: number;
  npc: number;
  state: "sitting" | "robbed" | "busted";
  active: number; // time it was last approached
}

interface Flyer {
  x0: number; y0: number; x1: number; y1: number;
  t: number; dur: number;
  color: string;
  fall?: boolean;
  done?: () => void;
}

export interface SceneHooks {
  onLog?: (text: string, crew: string, ev: HeistEvent) => void;
  onPublish?: () => void;
  onProgress?: (done: number, total: number) => void;
}

function rng(seed: number) {
  return () => ((seed = (seed * 1664525 + 1013904223) >>> 0) / 2 ** 32);
}

function skyline(width: number, height: number, near: boolean, seed: number): HTMLCanvasElement {
  const c = document.createElement("canvas");
  c.width = width;
  c.height = height;
  const g = c.getContext("2d")!;
  const r = rng(seed);
  let x = 0;
  while (x < width) {
    const bw = 8 + Math.floor(r() * (near ? 22 : 16));
    const bh = Math.floor(height * (near ? 0.35 + r() * 0.5 : 0.45 + r() * 0.5));
    g.fillStyle = near ? "#120a22" : "#25143f";
    g.fillRect(x, height - bh, bw, bh);
    // windows
    for (let wy = height - bh + 3; wy < height - 2; wy += 4) {
      for (let wx = x + 2; wx < x + bw - 2; wx += 3) {
        const v = r();
        if (v < (near ? 0.28 : 0.2)) {
          g.fillStyle = near ? (v < 0.04 ? "#3ff2ff" : v < 0.07 ? "#ff4fa3" : "#ffd166") : "#6a4a9a";
          g.fillRect(wx, wy, 1, near ? 2 : 1);
        }
      }
    }
    // neon sign
    if (near && r() < 0.35 && bw > 12) {
      const col = ["#ff4fa3", "#3ff2ff", "#7dff5a", "#ffd166"][Math.floor(r() * 4)];
      g.fillStyle = col;
      const sy = height - bh + 4 + Math.floor(r() * 6);
      g.fillRect(x + 2, sy, bw - 4, 3);
      g.fillStyle = "#0d0b16";
      for (let i = x + 3; i < x + bw - 3; i += 2) g.fillRect(i, sy + 1, 1, 1);
    }
    // antenna
    if (r() < 0.3) {
      g.fillStyle = near ? "#120a22" : "#25143f";
      g.fillRect(x + Math.floor(bw / 2), height - bh - 5, 1, 5);
      g.fillStyle = "#ff3b4f";
      g.fillRect(x + Math.floor(bw / 2), height - bh - 6, 1, 1);
    }
    x += bw + (near ? Math.floor(r() * 4) : 0);
  }
  return c;
}

export class TrainScene {
  private buf: HTMLCanvasElement;
  private g: CanvasRenderingContext2D;
  private out: CanvasRenderingContext2D;
  private scale = 3;
  private actors = new Map<string, Actor>();
  private marks = new Map<string, Mark>();
  private flyers: Flyer[] = [];
  private seatCursor = 0;
  private pile = 0; // stashed loot at the fence
  private cleared = 0; // cleared loot in VEGA's case
  private flash = 0;
  private time = 0;
  private scroll = 0;
  private far = skyline(640, 46, false, 7);
  private near = skyline(640, 46, true, 42);
  private events: HeistEvent[] = [];
  private cursor = 0;
  private nextAt = 0;
  private playing = false;
  private last = 0;
  speed = 1;
  private reduced = matchMedia("(prefers-reduced-motion: reduce)").matches;

  constructor(private canvas: HTMLCanvasElement, private hooks: SceneHooks = {}) {
    this.buf = document.createElement("canvas");
    this.buf.width = W;
    this.buf.height = H;
    this.g = this.buf.getContext("2d")!;
    this.out = canvas.getContext("2d")!;
    for (const id of Object.keys(CREW_INFO)) {
      this.actors.set(id, {
        id, x: -24, tx: -24, visible: false, flip: false, pose: "idle", poseUntil: 0,
        bubble: "", bubbleUntil: 0, bag: 0,
      });
    }
    this.resize();
    new ResizeObserver(() => this.resize()).observe(canvas.parentElement!);
    requestAnimationFrame((t) => this.frame(t));
  }

  private resize() {
    const wrap = this.canvas.parentElement!;
    const dpr = window.devicePixelRatio || 1;
    const css = wrap.clientWidth;
    this.scale = Math.max(1, Math.floor((css * dpr) / W));
    this.canvas.width = W * this.scale;
    this.canvas.height = H * this.scale;
    this.canvas.style.width = "100%";
    this.canvas.style.aspectRatio = `${W} / ${H}`;
  }

  // -- playback ---------------------------------------------------------------------
  load(events: HeistEvent[]) {
    this.events = events;
    this.reset();
  }

  reset() {
    this.cursor = 0;
    this.marks.clear();
    this.flyers = [];
    this.pile = this.cleared = this.seatCursor = 0;
    for (const a of this.actors.values()) {
      Object.assign(a, { x: -24, tx: -24, visible: false, pose: "idle", bubble: "", bag: 0 });
    }
    this.nextAt = this.time + 0.6;
    this.hooks.onProgress?.(0, this.events.length);
  }

  play() { this.playing = true; }
  pause() { this.playing = false; }
  get isPlaying() { return this.playing; }
  get finished() { return this.cursor >= this.events.length; }

  skip() {
    while (this.cursor < this.events.length) this.apply(this.events[this.cursor++], true);
    this.flyers = [];
    this.hooks.onProgress?.(this.cursor, this.events.length);
  }

  // -- events -------------------------------------------------------------------------
  private say(a: Actor, text: string, secs = 1.6) {
    a.bubble = text;
    a.bubbleUntil = this.time + secs / Math.max(1, this.speed * 0.6);
  }

  private posePulse(a: Actor, pose: Pose, secs = 0.7) {
    a.pose = pose;
    a.poseUntil = this.time + secs / this.speed;
  }

  private markFor(target: string, label: string): Mark {
    let m = this.marks.get(target);
    if (!m) {
      const seat = this.seatCursor++ % SEATS.length;
      for (const [k, other] of this.marks) if (other.seat === seat) this.marks.delete(k);
      m = { target, label, seat, npc: (target.length + seat) % 4, state: "sitting", active: this.time };
      this.marks.set(target, m);
    }
    m.active = this.time;
    return m;
  }

  private fly(x0: number, y0: number, x1: number, y1: number, color: string, done?: () => void, fall = false) {
    this.flyers.push({ x0, y0, x1, y1, t: 0, dur: 0.6 / this.speed, color, done, fall });
  }

  private apply(ev: HeistEvent, instant = false) {
    const a = this.actors.get(ev.crew);
    if (!a) return;
    const name = CREW_INFO[ev.crew]?.name ?? ev.crew;
    const log = (text: string) => this.hooks.onLog?.(text, ev.crew, ev);
    const label = ev.label ?? ev.target ?? "";
    const place = (x: number) => {
      a.flip = x < a.x;
      a.tx = x;
      if (instant) a.x = x;
    };
    switch (ev.action) {
      case "enter":
        a.visible = true;
        a.x = SCOUTS.includes(ev.crew) ? -20 - SCOUTS.indexOf(ev.crew) * 14 : W + 10;
        place(HOME[ev.crew] ?? 200);
        log(`${name} lên tàu.`);
        break;
      case "approach": {
        const m = this.markFor(ev.target ?? label, label);
        place(SEATS[m.seat] + 14);
        log(`${name} tiếp cận ${label}.`);
        break;
      }
      case "seed":
        this.say(a, `ghi nhớ ${ev.count}`);
        log(`${name} ghi nhớ ${ev.count} link ở ${label} (lần đầu ghé).`);
        break;
      case "case":
        this.say(a, ev.count ? `+${ev.count} món` : "trống");
        log(`${name} soi ${label}: ${ev.count ? `${ev.count} món mới` : "không có gì mới"}.`);
        break;
      case "bust": {
        const m = this.marks.get(ev.target ?? "");
        if (m) m.state = "busted";
        this.say(a, "!! chặn");
        log(`${name} bị chặn ở ${label}.`);
        break;
      }
      case "peek":
        this.say(a, "đọc lén…", 1.2);
        log(`${name} đọc lén: ${ev.title ?? ""}`);
        break;
      case "grab": {
        const m = this.marks.get(ev.target ?? "");
        this.posePulse(a, "grab");
        if (m) m.state = "robbed";
        const sx = m ? SEATS[m.seat] + 8 : a.x;
        if (instant) a.bag++;
        else this.fly(sx, SEAT_TOP + 12, a.x + 8, FLOOR_TOP + 10, CREW_INFO[ev.crew].color, () => a.bag++);
        this.say(a, `★${ev.score ?? "?"}`, 1.2);
        log(`${name} móc được: ${ev.title ?? ""}${ev.score ? ` ★${ev.score}` : ""}`);
        break;
      }
      case "exit":
        if (SCOUTS.includes(ev.crew)) {
          place(HOME[ev.crew]);
          const n = a.bag;
          a.bag = 0;
          if (n && !instant) this.fly(a.x + 8, FLOOR_TOP + 8, HOME.moth - 6, FLOOR_TOP + 6, "#ffd166", () => (this.pile += n));
          else this.pile += n;
          log(`${name} rút về chỗ fence${n ? ` với ${n} món` : ""}.`);
        } else {
          log(`${name} xong việc.`);
        }
        break;
      case "verify":
        this.say(a, ev.ok ? "hàng thật" : "hàng giả!", 1.0);
        log(`${name} kiểm hàng: ${ev.ok ? "sạch" : "có vấn đề"}.`);
        break;
      case "drop":
        this.pile = Math.max(0, this.pile - 1);
        if (!instant) this.fly(HOME.moth - 6, FLOOR_TOP + 4, HOME.moth - 30, H + 10, "#5b6378", undefined, true);
        this.say(a, "vứt", 1.0);
        log(`${name} vứt một món${ev.reason ? ` (${ev.reason})` : ""}.`);
        break;
      case "clear":
        this.pile = Math.max(0, this.pile - 1);
        this.posePulse(a, "grab", 0.5);
        if (instant) this.cleared++;
        else this.fly(HOME.moth, FLOOR_TOP + 4, HOME.vega - 4, FLOOR_TOP + 6, "#7dff5a", () => this.cleared++);
        log(`${name} duyệt: ${ev.title ?? ""}`);
        break;
      case "publish":
        this.posePulse(a, "cheer", 2.5);
        this.say(a, "lên bảng!", 2.5);
        this.flash = instant ? 0 : 1;
        log(`${name} phát bản tin: ${ev.title ?? ""} (${ev.count ?? 0} tin).`);
        this.hooks.onPublish?.();
        break;
    }
  }

  // -- loop ------------------------------------------------------------------------------
  private frame(now: number) {
    const dt = Math.min(0.1, (now - (this.last || now)) / 1000);
    this.last = now;
    this.time += dt;
    if (!this.reduced) this.scroll += dt * 38;

    if (this.playing && this.cursor < this.events.length && this.time >= this.nextAt) {
      const ev = this.events[this.cursor++];
      this.apply(ev);
      this.hooks.onProgress?.(this.cursor, this.events.length);
      const pause = { approach: 0.9, grab: 1.0, enter: 0.35, exit: 0.6, publish: 2 }[ev.action as string] ?? 0.55;
      this.nextAt = this.time + pause / this.speed;
      if (this.cursor >= this.events.length) this.playing = false;
    }

    for (const a of this.actors.values()) {
      const d = a.tx - a.x;
      const step = SPEED * this.speed * dt;
      a.x = Math.abs(d) <= step ? a.tx : a.x + Math.sign(d) * step;
      if (a.pose !== "idle" && this.time > a.poseUntil) a.pose = "idle";
    }
    this.flyers = this.flyers.filter((f) => {
      f.t += dt;
      if (f.t >= f.dur) {
        f.done?.();
        return false;
      }
      return true;
    });
    this.flash = Math.max(0, this.flash - dt * 1.2);
    this.draw();
    requestAnimationFrame((t) => this.frame(t));
  }

  // -- drawing ---------------------------------------------------------------------------
  private draw() {
    const g = this.g;
    g.imageSmoothingEnabled = false;

    // ceiling and light strip
    g.fillStyle = "#1b1630";
    g.fillRect(0, 0, W, 14);
    g.fillStyle = "#fff3c4";
    g.fillRect(10, 4, W - 20, 2);
    g.fillStyle = "rgba(255,243,196,0.15)";
    g.fillRect(6, 6, W - 12, 3);

    // wall
    g.fillStyle = "#2a2442";
    g.fillRect(0, 14, W, 70);
    g.fillStyle = "#221c38";
    g.fillRect(0, 84, W, 37);

    // windows: sky + parallax city
    g.save();
    g.beginPath();
    for (const w of WINDOWS) g.rect(w.x, w.y, w.w, w.h);
    g.clip();
    const sky = g.createLinearGradient(0, 18, 0, 64);
    sky.addColorStop(0, "#0b0820");
    sky.addColorStop(0.6, "#2b0f45");
    sky.addColorStop(1, "#ff4f8b");
    g.fillStyle = sky;
    g.fillRect(0, 18, W, 46);
    const fo = Math.floor(this.scroll * 0.35) % 640;
    const no = Math.floor(this.scroll) % 640;
    for (const off of [-fo, 640 - fo]) g.drawImage(this.far, off, 18);
    for (const off of [-no, 640 - no]) g.drawImage(this.near, off, 18);
    // reflections
    g.fillStyle = "rgba(255,255,255,0.06)";
    for (const w of WINDOWS) {
      g.beginPath();
      g.moveTo(w.x + 8, w.y);
      g.lineTo(w.x + 16, w.y);
      g.lineTo(w.x + 4, w.y + w.h);
      g.lineTo(w.x - 4, w.y + w.h);
      g.fill();
    }
    g.restore();
    for (const w of WINDOWS) {
      g.strokeStyle = "#3a3358";
      g.lineWidth = 2;
      g.strokeRect(w.x - 1, w.y - 1, w.w + 2, w.h + 2);
      g.fillStyle = "#4a4370";
      g.fillRect(w.x - 2, w.y + w.h + 1, w.w + 4, 1);
    }

    // straps
    for (let x = 22; x < W; x += 30) {
      const sway = Math.round(Math.sin(this.time * 1.7 + x) * 1);
      g.fillStyle = "#8a8aa8";
      g.fillRect(x, 12, 1, 8);
      g.fillStyle = "#ffd166";
      g.fillRect(x - 1 + sway, 20, 3, 1);
      g.fillRect(x - 1 + sway, 23, 3, 1);
      g.fillRect(x - 1 + sway, 21, 1, 2);
      g.fillRect(x + 1 + sway, 21, 1, 2);
    }

    // LED sign
    g.fillStyle = "#0d0b16";
    g.fillRect(232, 70, 80, 9);

    // seats: back panels
    for (const sx of SEATS) {
      g.fillStyle = "#5a1a33";
      g.fillRect(sx - 2, 92, 32, 14);
      g.fillStyle = "#7a2646";
      g.fillRect(sx - 2, 92, 32, 2);
    }

    // marks (passengers) on their seats
    for (const m of this.marks.values()) {
      const sx = SEATS[m.seat] + 6;
      if (m.state === "busted") g.globalAlpha = 0.45;
      g.drawImage(npcSprite(m.npc, m.seat % 2 === 1), sx, SEAT_TOP);
      g.globalAlpha = 1;
    }

    // seat cushions in front of the passengers
    for (const sx of SEATS) {
      g.fillStyle = "#6b1f3a";
      g.fillRect(sx - 3, 104, 34, 8);
      g.fillStyle = "#8a2a4c";
      g.fillRect(sx - 3, 104, 34, 1);
      g.fillStyle = "#3a1222";
      g.fillRect(sx - 1, 112, 2, 9);
      g.fillRect(sx + 27, 112, 2, 9);
    }

    // floor
    g.fillStyle = "#1a1528";
    g.fillRect(0, 121, W, 29);
    g.fillStyle = "#ffcc33";
    for (let x = 0; x < W; x += 6) g.fillRect(x, 123, 3, 1);
    g.fillStyle = "#231d36";
    for (let x = (-Math.floor(this.scroll * 2) % 24 + 24) % 24; x < W; x += 24) g.fillRect(x, 136, 10, 1);

    // fence table, loot pile, the fixer's case
    g.fillStyle = "#3a3358";
    g.fillRect(238, 128, 30, 3);
    g.fillRect(240, 131, 2, 12);
    g.fillRect(264, 131, 2, 12);
    for (let i = 0; i < Math.min(this.pile, 12); i++) {
      g.fillStyle = i % 2 ? "#ffd166" : "#e0a83a";
      g.fillRect(240 + (i % 6) * 4, 124 - Math.floor(i / 6) * 3, 3, 3);
    }
    g.fillStyle = "#2b2238";
    g.fillRect(278, 132, 16, 10);
    g.fillStyle = "#ffd166";
    g.fillRect(284, 131, 4, 1);
    for (let i = 0; i < Math.min(this.cleared, 14); i++) {
      g.fillStyle = "#7dff5a";
      g.fillRect(279 + (i % 7) * 2, 134 + Math.floor(i / 7) * 2, 1, 1);
    }

    // crew, back to front by x
    const actors = [...this.actors.values()].filter((a) => a.visible).sort((p, q) => p.x - q.x);
    for (const a of actors) {
      const walking = Math.abs(a.tx - a.x) > 0.5;
      const legs = walking && Math.floor(this.time * 8) % 2 ? "stride" : "stand";
      const bob = walking ? Math.floor(this.time * 8) % 2 : Math.floor(this.time * 2 + a.x) % 2 ? 0 : 0;
      const pose: Pose = walking ? "idle" : a.pose;
      g.fillStyle = "rgba(0,0,0,0.35)";
      g.fillRect(Math.round(a.x) + 3, FLOOR_TOP + SPRITE_H - 1, SPRITE_W - 6, 2);
      g.drawImage(crewSprite(a.id, pose, legs, a.flip), Math.round(a.x), FLOOR_TOP - bob);
      if (a.bag) {
        g.fillStyle = CREW_INFO[a.id].color;
        const bx = Math.round(a.x) + (a.flip ? 12 : 0);
        g.fillRect(bx, FLOOR_TOP + 11, 4, 4);
        g.fillStyle = "#0d0b16";
        g.fillRect(bx + 1, FLOOR_TOP + 12, 2, 1);
      }
    }

    // flyers
    for (const f of this.flyers) {
      const p = f.t / f.dur;
      const x = f.x0 + (f.x1 - f.x0) * p;
      const y = f.fall ? f.y0 + (f.y1 - f.y0) * p * p : f.y0 + (f.y1 - f.y0) * p - Math.sin(p * Math.PI) * 18;
      g.fillStyle = f.color;
      g.fillRect(Math.round(x) - 1, Math.round(y) - 1, 3, 3);
      g.fillStyle = "rgba(255,255,255,0.6)";
      g.fillRect(Math.round(x) - 1, Math.round(y) - 1, 1, 1);
    }

    if (this.flash > 0) {
      g.fillStyle = `rgba(255,209,102,${this.flash * 0.35})`;
      g.fillRect(0, 0, W, H);
    }

    // scale up, then crisp text on top at display resolution
    const o = this.out;
    const s = this.scale;
    o.imageSmoothingEnabled = false;
    o.drawImage(this.buf, 0, 0, W * s, H * s);
    this.drawText(o, s, actors);
  }

  private drawText(o: CanvasRenderingContext2D, s: number, actors: Actor[]) {
    const font = (px: number) => `${Math.round(px * s)}px "VT323", ui-monospace, monospace`;
    // LED sign
    o.font = font(8);
    o.fillStyle = "#ff9d3b";
    o.textBaseline = "middle";
    const msg = this.finished && this.events.length ? "BẢN TIN ĐÃ LÊN BẢNG" : "ĐANG CHẠY PHI VỤ…";
    o.save();
    o.beginPath();
    o.rect(233 * s, 70 * s, 78 * s, 9 * s);
    o.clip();
    const tw = o.measureText(msg).width;
    const span = 78 * s + tw;
    const x = 311 * s - ((this.time * 20 * s) % span);
    o.fillText(msg, x, 74.8 * s);
    o.restore();

    // labels over the marks that were approached recently
    o.font = font(7);
    o.textAlign = "center";
    for (const m of this.marks.values()) {
      if (this.time - m.active > 6 / this.speed && m.state === "sitting") continue;
      const cx = (SEATS[m.seat] + 14) * s;
      const y = (SEAT_TOP - 4) * s;
      const text = m.label;
      const w = o.measureText(text).width + 6 * s;
      o.fillStyle = m.state === "busted" ? "rgba(255,59,79,0.85)" : "rgba(13,11,22,0.85)";
      o.fillRect(cx - w / 2, y - 4 * s, w, 7 * s);
      o.fillStyle = m.state === "robbed" ? "#7dff5a" : "#e6e6ef";
      o.fillText(text, cx, y - 0.4 * s);
    }

    // speech bubbles
    o.font = font(8);
    for (const a of actors) {
      if (!a.bubble || this.time > a.bubbleUntil) continue;
      const cx = (Math.round(a.x) + 8) * s;
      const y = (FLOOR_TOP - 6) * s;
      const w = o.measureText(a.bubble).width + 6 * s;
      o.fillStyle = "#0d0b16";
      o.fillRect(cx - w / 2, y - 5 * s, w, 8 * s);
      o.strokeStyle = CREW_INFO[a.id].color;
      o.lineWidth = Math.max(1, s * 0.6);
      o.strokeRect(cx - w / 2, y - 5 * s, w, 8 * s);
      o.fillStyle = "#ffffff";
      o.fillText(a.bubble, cx, y - 0.6 * s);
    }
    o.textAlign = "start";
  }
}
