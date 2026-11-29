import "./style.css";
import { renderBoard } from "./board";
import { TrainScene } from "./scene";
import { BEATS, SIGNATURE_SKILLS } from "./choreography";
import { CREW_IDS, avatar, crewProfile, isCrew, loadCrew, sourceLabel } from "./crew";
import { placeFor } from "./stage/places";
import type { Brief, CrewProfile, HeistEvent, IndexEntry } from "./types";

const $ = <T extends HTMLElement>(sel: string) => document.querySelector<T>(sel)!;

async function getJSON<T>(path: string): Promise<T | null> {
  try {
    const r = await fetch(path, { cache: "no-cache" });
    return r.ok ? ((await r.json()) as T) : null;
  } catch {
    return null;
  }
}

const logBox = $("#log");
const logEmpty = $("#log-empty");
const hudAgent = $("#scene-agent");
const hudAction = $("#scene-action");
const hudTarget = $("#scene-target");
const hud = $(".scene-hud");
const exploreBtn = $<HTMLButtonElement>("#explore");
const skillAgent = $<HTMLSelectElement>("#skill-agent");
const skillButton = $<HTMLButtonElement>("#preview-skill");
const sceneHelp = $("#scene-help");
const sceneFallback = $("#scene-fallback");
const consolePanel = $(".console");
const progress = $<HTMLProgressElement>("#progress");
const progressText = $("#progress-text");
const playBtn = $<HTMLButtonElement>("#play");
const skipBtn = $<HTMLButtonElement>("#skip");
const speed = $<HTMLSelectElement>("#speed");
const playbackState = $("#playback-state");
const stateLabel = $("#playback-state span");
const board = $("#board");
const pick = $<HTMLSelectElement>("#date");
const motion = matchMedia("(prefers-reduced-motion: reduce)");
const crewCards = new Map<string, HTMLElement>();
let activeCrew: HTMLElement | undefined;
let requestId = 0;

function logLine(text: string, crew: string, event: HeistEvent) {
  logEmpty.hidden = true;
  const li = document.createElement("li");
  const sequence = document.createElement("span");
  sequence.className = "log-seq";
  sequence.textContent = String(event.seq).padStart(2, "0");
  sequence.setAttribute("aria-hidden", "true");
  const info = crewProfile(crew);
  li.style.setProperty("--c", info?.color ?? "#fff");
  li.append(sequence, document.createTextNode(text));
  logBox.prepend(li);
  while (logBox.children.length > 60) logBox.lastChild?.remove();

  const next = crewCards.get(crew);
  activeCrew?.classList.remove("active");
  next?.classList.add("active");
  activeCrew = next;
  hud.style.setProperty("--agent", info?.color ?? "#91f9fb");
  hudAgent.textContent = info?.name ?? crew;
  hudAction.textContent = BEATS[event.action].label;
  if (event.action === "message") hudTarget.textContent = event.to ? `→ ${crewProfile(event.to)?.name ?? event.to}` : "";
  else if (event.version !== undefined) hudTarget.textContent = `v${event.version}`;
  else hudTarget.textContent = event.label ?? sourceLabel(event.target ?? event.source);
}

function resetLog(message: string) {
  logBox.replaceChildren();
  logEmpty.textContent = message;
  logEmpty.hidden = false;
  activeCrew?.classList.remove("active");
  activeCrew = undefined;
}

function updatePlayback(done: number, total: number) {
  progress.max = Math.max(1, total);
  progress.value = done;
  progressText.textContent = `${done} / ${total}`;
  const mode = scene.isLive ? (scene.isPlaying ? "live" : "paused")
    : !total ? "empty" : scene.isPlaying ? "playing" : scene.finished ? "finished" : done ? "paused" : "ready";
  const labels = { live: "Trực tiếp", empty: "Không có replay", playing: "Đang phát", finished: "Đã hoàn tất",
                   paused: "Tạm dừng", ready: "Sẵn sàng" };
  playbackState.dataset.mode = mode;
  stateLabel.textContent = labels[mode];
  playBtn.textContent = mode === "playing" ? "Ⅱ Tạm dừng" : mode === "finished" ? "↻ Xem lại" : mode === "paused" ? "▶ Tiếp tục" : "▶ Phát lại";
  playBtn.disabled = !total && !scene.isLive;
  skipBtn.disabled = !total || scene.finished || done >= total;
  speed.disabled = !total && !scene.isLive;
  if (mode === "finished") {
    hudAction.textContent = "Phi vụ hoàn tất";
    hudTarget.textContent = "";
  }
}

const curtain = $("#curtain");
const scene = new TrainScene($<HTMLCanvasElement>("#scene"), {
  onCurtain: card => {
    if (card) {
      $("#curtain-title").textContent = card.title;
      $("#curtain-caption").textContent = card.caption;
    }
    curtain.classList.toggle("down", !!card);
  },
  onCaption: (agent, action, target) => {
    hud.style.removeProperty("--agent");
    hudAgent.textContent = agent;
    hudAction.textContent = action;
    hudTarget.textContent = target;
  },
  onLog: logLine,
  onPublish: () => {
    if (!motion.matches) board.animate(
      [{ boxShadow: "0 0 0 1px #e998ff, 0 0 35px #d56afb42" }, { boxShadow: "0 0 0 1px transparent, 0 0 0 transparent" }],
      { duration: 900, easing: "ease-out" },
    );
  },
  onProgress: updatePlayback,
  onUnavailable: unavailable => {
    exploreBtn.disabled = unavailable;
    skillAgent.disabled = unavailable;
    skillButton.disabled = unavailable;
    sceneFallback.hidden = !unavailable;
    if (unavailable) showExplore(false);
  },
});
scene.speed = Number(speed.value);

function showExplore(enabled: boolean) {
  exploreBtn.setAttribute("aria-pressed", String(enabled));
  exploreBtn.textContent = enabled ? "Về góc phát lại" : "Tự khám phá";
  sceneHelp.hidden = !enabled;
  consolePanel.classList.toggle("exploring", enabled);
}

exploreBtn.onclick = () => {
  scene.setExplore(!scene.isExploring);
  showExplore(scene.isExploring);
};
skillButton.onclick = () => {
  const id = skillAgent.value;
  if (!isCrew(id)) return;
  $("#skill-name").textContent = crewProfile(id)?.name ?? id;
  $("#skill-title").textContent = SIGNATURE_SKILLS[id].label;
  scene.previewSkill(id);
  showExplore(false);
};
playBtn.onclick = () => {
  if (scene.isPlaying) {
    scene.pause();
    return;
  }
  if (scene.finished) {
    resetLog("Đang chuẩn bị phát lại…");
    scene.reset();
  }
  scene.play();
  showExplore(false);
};
skipBtn.onclick = () => scene.skip();
speed.onchange = () => (scene.speed = Number(speed.value));

async function show(date: string) {
  const id = ++requestId;
  scene.load([]);
  resetLog("Đang tải nhật ký…");
  stateLabel.textContent = "Đang tải";
  board.setAttribute("aria-busy", "true");
  const [brief, events] = await Promise.all([
    getJSON<Brief>(`./data/briefs/${date}.json`),
    getJSON<HeistEvent[]>(`./data/heists/${date}.json`),
  ]);
  if (requestId !== id) return;
  board.removeAttribute("aria-busy");
  if (!brief) {
    const message = document.createElement("p");
    message.className = "board-message";
    message.textContent = "Không tìm thấy bản tin cho ngày này.";
    board.replaceChildren(message);
  } else {
    renderBoard(board, brief);
  }
  resetLog(events?.length ? "Bấm Phát lại để theo dõi phi vụ." : "Chuyến này chưa có sự kiện để phát lại.");
  scene.load(events ?? [], date);
  $("#heist-title").textContent = `Phi vụ · ${placeFor(date).name}`;
  const url = new URL(location.href);
  url.searchParams.set("date", date);
  history.replaceState(null, "", url);
}

// -- live: `heist run --live` streams the night from localhost while it happens ------------------------

const LIVE_PORT = new URL(location.href).searchParams.get("live") ?? "8787";
const LOCAL = ["localhost", "127.0.0.1", "[::1]"].includes(location.hostname);

function boardNote(text: string) {
  const message = document.createElement("p");
  message.className = "board-message";
  message.textContent = text;
  board.replaceChildren(message);
}

async function fillDates(selected?: string) {
  const index = await getJSON<IndexEntry[]>("./data/index.json");
  pick.replaceChildren();
  for (const e of index ?? []) {
    const o = document.createElement("option");
    o.value = e.date;
    o.textContent = `${e.date} · ${placeFor(e.date).name} · ${e.count} tin${e.sample ? " (mẫu)" : ""}`;
    pick.append(o);
  }
  const date = index?.find(e => e.date === selected)?.date ?? index?.[0]?.date;
  if (date) pick.value = date;
  pick.disabled = !date;
  return { index, date };
}

/** Joins a live run if one is going on: true when the page is now live. */
async function tryLive(): Promise<boolean> {
  if (!LOCAL) return false;
  const base = `http://127.0.0.1:${LIVE_PORT}`;
  let state: { running: boolean; day: string } | null = null;
  try {
    const r = await fetch(`${base}/state`, { signal: AbortSignal.timeout(800), cache: "no-cache" });
    state = r.ok ? await r.json() : null;
  } catch {
    return false; // no live run on this machine
  }
  if (!state?.running) return false;
  resetLog("Đang theo dõi phi vụ trực tiếp…");
  boardNote(`Phi vụ ${state.day} đang diễn ra. Bản tin lên bảng khi VEGA viết xong và NOIR kiểm xong.`);
  board.removeAttribute("aria-busy");
  document.body.classList.add("live");
  scene.startLive(state.day);
  $("#heist-title").textContent = `Phi vụ · ${placeFor(state.day).name}`;
  showExplore(false);

  const source = new EventSource(`${base}/events?after=0`);
  let failures = 0;
  const done = async (day: string) => {
    source.close();
    scene.endLive();
    document.body.classList.remove("live");
    const { date } = await fillDates(day);
    if (date === day) {
      const brief = await getJSON<Brief>(`./data/briefs/${day}.json`);
      if (brief) renderBoard(board, brief);
    }
  };
  source.addEventListener("heist", m => {
    failures = 0;
    scene.append(JSON.parse((m as MessageEvent).data) as HeistEvent);
  });
  source.addEventListener("end", m => void done(JSON.parse((m as MessageEvent).data).day));
  source.onerror = () => {
    // EventSource reconnects by itself; if the run's process is gone, fall back to the replay
    if (++failures >= 3) void done(state!.day);
  };
  return true;
}

async function main() {
  updatePlayback(0, 0);
  stateLabel.textContent = "Đang tải";
  pick.disabled = true;
  const [index, profiles] = await Promise.all([
    getJSON<IndexEntry[]>("./data/index.json"),
    getJSON<CrewProfile[]>("./data/crew.json"),
  ]);
  if (Array.isArray(profiles)) loadCrew(profiles);
  renderCrew();
  if (await tryLive()) {
    await fillDates();
    pick.onchange = () => {
      if (!scene.isLive) void show(pick.value);
    };
    return;
  }
  for (const e of index ?? []) {
    const o = document.createElement("option");
    o.value = e.date;
    o.textContent = `${e.date} · ${placeFor(e.date).name} · ${e.count} tin${e.sample ? " (mẫu)" : ""}`;
    pick.append(o);
  }
  pick.onchange = () => show(pick.value);
  const wanted = new URL(location.href).searchParams.get("date");
  const date = index?.find((e) => e.date === wanted)?.date ?? index?.[0]?.date;
  if (!date) {
    board.removeAttribute("aria-busy");
    $(".board-message").textContent = index ? "Chưa có bản tin nào. Chạy uv run heist run để bắt đầu phi vụ đầu tiên." : "Không tải được danh sách bản tin.";
    resetLog("Chưa có nhật ký phát lại.");
    stateLabel.textContent = "Không có replay";
    return;
  }
  pick.value = date;
  pick.disabled = false;
  await show(date);
}

function renderCrew() {
  const crewRow = $("#crew");
  for (const id of CREW_IDS) {
    const info = crewProfile(id)!;
    const card = document.createElement("div");
    card.className = "crew-card";
    card.style.setProperty("--c", info.color);
    const option = document.createElement("option");
    option.value = id;
    option.textContent = info.name;
    skillAgent.append(option);
    const name = document.createElement("b");
    name.textContent = info.name;
    const title = document.createElement("span");
    title.textContent = info.title;
    card.append(avatar(id, 3), name, title);
    crewRow.append(card);
    crewCards.set(id, card);
  }
}

main();
