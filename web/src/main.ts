import "./style.css";
import { renderBoard } from "./board";
import { TrainScene } from "./scene";
import { BEATS } from "./choreography";
import { CREW_IDS, avatar, crewProfile, loadCrew, sourceLabel } from "./crew";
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
  hud.style.removeProperty("--agent");
  hudAgent.textContent = "NIGHT LINE";
  hudAction.textContent = "Ga số 09";
  hudTarget.textContent = "";
  logEmpty.textContent = message;
  logEmpty.hidden = false;
  activeCrew?.classList.remove("active");
  activeCrew = undefined;
}

function updatePlayback(done: number, total: number) {
  progress.max = Math.max(1, total);
  progress.value = done;
  progressText.textContent = `${done} / ${total}`;
  const mode = !total ? "empty" : scene.isPlaying ? "playing" : scene.finished ? "finished" : done ? "paused" : "ready";
  const labels = { empty: "Không có replay", playing: "Đang phát", finished: "Đã hoàn tất", paused: "Tạm dừng", ready: "Sẵn sàng" };
  playbackState.dataset.mode = mode;
  stateLabel.textContent = labels[mode];
  playBtn.textContent = mode === "playing" ? "Ⅱ Tạm dừng" : mode === "finished" ? "↻ Xem lại" : mode === "paused" ? "▶ Tiếp tục" : "▶ Phát lại";
  playBtn.disabled = !total;
  skipBtn.disabled = !total || scene.finished;
  speed.disabled = !total;
  if (mode === "finished") {
    hudAction.textContent = "Phi vụ hoàn tất";
    hudTarget.textContent = "";
  }
}

const scene = new TrainScene($<HTMLCanvasElement>("#scene"), {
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
  scene.load(events ?? []);
  const url = new URL(location.href);
  url.searchParams.set("date", date);
  history.replaceState(null, "", url);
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
  for (const e of index ?? []) {
    const o = document.createElement("option");
    o.value = e.date;
    o.textContent = `${e.date} · ${e.count} tin${e.sample ? " (mẫu)" : ""}`;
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
