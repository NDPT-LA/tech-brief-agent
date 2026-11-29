import "./style.css";
import { renderBoard, tickerText } from "./board";
import { TrainScene } from "./scene";
import { CREW_INFO, avatar } from "./sprites";
import type { Brief, HeistEvent, IndexEntry } from "./types";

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
const progress = $<HTMLProgressElement>("#progress");
const playBtn = $<HTMLButtonElement>("#play");
const board = $("#board");

function logLine(text: string, crew: string) {
  const li = document.createElement("li");
  li.style.setProperty("--c", CREW_INFO[crew]?.color ?? "#fff");
  li.append(avatar(crew, 1), document.createTextNode(text));
  logBox.prepend(li);
  while (logBox.children.length > 60) logBox.lastChild?.remove();
}

const scene = new TrainScene($<HTMLCanvasElement>("#scene"), {
  onLog: logLine,
  onPublish: () => {
    board.classList.remove("pulse");
    void board.offsetWidth;
    board.classList.add("pulse");
  },
  onProgress: (done, total) => {
    progress.max = Math.max(1, total);
    progress.value = done;
    playBtn.textContent = scene.isPlaying ? "❚❚ dừng" : done >= total ? "↺ xem lại" : "▶ chạy";
  },
});

playBtn.onclick = () => {
  if (scene.finished) {
    logBox.replaceChildren();
    scene.reset();
    scene.play();
  } else if (scene.isPlaying) scene.pause();
  else scene.play();
  playBtn.textContent = scene.isPlaying ? "❚❚ dừng" : "▶ chạy";
};
$<HTMLButtonElement>("#skip").onclick = () => scene.skip();
$<HTMLSelectElement>("#speed").onchange = (e) => (scene.speed = Number((e.target as HTMLSelectElement).value));

async function show(date: string) {
  const [brief, events] = await Promise.all([
    getJSON<Brief>(`./data/briefs/${date}.json`),
    getJSON<HeistEvent[]>(`./data/heists/${date}.json`),
  ]);
  if (!brief) {
    board.textContent = "Không tìm thấy bản tin cho ngày này.";
    return;
  }
  renderBoard(board, brief);
  $("#ticker-text").textContent = tickerText(brief);
  logBox.replaceChildren();
  scene.load(events ?? []);
  scene.play();
  const url = new URL(location.href);
  url.searchParams.set("date", date);
  history.replaceState(null, "", url);
}

async function main() {
  const index = (await getJSON<IndexEntry[]>("./data/index.json")) ?? [];
  const pick = $<HTMLSelectElement>("#date");
  for (const e of index) {
    const o = document.createElement("option");
    o.value = e.date;
    o.textContent = `${e.date} · ${e.count} tin${e.sample ? " (mẫu)" : ""}`;
    pick.append(o);
  }
  pick.onchange = () => show(pick.value);
  const wanted = new URL(location.href).searchParams.get("date");
  const date = index.find((e) => e.date === wanted)?.date ?? index[0]?.date;
  if (!date) {
    board.textContent = "Chưa có bản tin nào. Chạy `uv run heist run` để bắt đầu phi vụ đầu tiên.";
    return;
  }
  pick.value = date;
  await show(date);
}

const crewRow = $("#crew");
for (const [id, info] of Object.entries(CREW_INFO)) {
  const d = document.createElement("div");
  d.className = "crew-card";
  d.style.setProperty("--c", info.color);
  const name = document.createElement("b");
  name.textContent = info.name;
  const title = document.createElement("span");
  title.textContent = info.title;
  d.append(avatar(id, 3), name, title);
  crewRow.append(d);
}

main();
