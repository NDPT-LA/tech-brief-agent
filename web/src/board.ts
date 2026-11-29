// The station board: today's brief.
import { CREW_INFO, avatar } from "./sprites";
import type { Brief, BriefItem } from "./types";

const TOPIC_COLORS: Record<string, string> = {
  LLM: "#ff4fa3", Agents: "#3ff2ff", RAG: "#7dff5a", MCP: "#ffd166", ML: "#9b6bff",
  "Deep Learning": "#ff9d3b", Research: "#c7a3ff", Infra: "#8ad0ff", Tooling: "#b6ff8a",
  Safety: "#ff3b4f", Industry: "#e6e6ef",
};

function el<K extends keyof HTMLElementTagNameMap>(tag: K, cls?: string, text?: string) {
  const e = document.createElement(tag);
  if (cls) e.className = cls;
  if (text !== undefined) e.textContent = text;
  return e;
}

function when(iso: string | null): string {
  if (!iso) return "";
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return "";
  return d.toLocaleString("vi-VN", { day: "2-digit", month: "2-digit", hour: "2-digit", minute: "2-digit" });
}

function card(item: BriefItem, i: number): HTMLElement {
  const c = el("article", "card");
  c.style.setProperty("--topic", TOPIC_COLORS[item.topic] ?? "#e6e6ef");
  const head = el("div", "card-head");
  head.append(el("span", "rank", String(i + 1).padStart(2, "0")), el("span", "topic", item.topic));
  if (item.score) head.append(el("span", "score", "★".repeat(item.score)));
  const h = el("h3");
  const a = el("a", undefined, item.headline);
  a.href = item.url;
  a.target = "_blank";
  a.rel = "noopener noreferrer";
  h.append(a);
  const why = el("p", "why");
  why.append(el("span", "why-label", "vì sao đáng chú ý › "), document.createTextNode(item.why_it_matters));
  const foot = el("footer", "card-foot");
  const who = el("span", "who");
  who.append(avatar(item.crew, 2), el("span", undefined, CREW_INFO[item.crew]?.name ?? item.crew));
  foot.append(who, el("span", "src", `${item.source}${item.published ? " · " + when(item.published) : ""}`));
  c.append(head, h, el("p", "summary", item.summary), why, foot);
  return c;
}

export function renderBoard(root: HTMLElement, brief: Brief) {
  root.replaceChildren();
  if (brief.sample) {
    root.append(el("div", "sample-banner", "DỮ LIỆU MẪU · chạy `uv run heist run` để có bản tin thật"));
  }
  const top = el("header", "board-head");
  top.append(el("div", "board-date", brief.date), el("h2", "board-title", brief.title));
  root.append(top);

  if (brief.tldr.length) {
    const t = el("ul", "tldr");
    for (const line of brief.tldr) t.append(el("li", undefined, line));
    root.append(t);
  }

  const grid = el("div", "cards");
  brief.items.forEach((it, i) => grid.append(card(it, i)));
  if (!brief.items.length) grid.append(el("p", "empty", "Đêm nay không có món nào đáng mang về."));
  root.append(grid);

  const s = brief.stats;
  const stats = el("div", "stats");
  const cells: [string, string | number][] = [
    ["nguồn", s.targets], ["đã soi", s.cased], ["móc được", s.stashed], ["qua kiểm", s.cleared],
    ["bị loại", s.dropped], ["chi phí", s.cost_usd == null ? "—" : `$${s.cost_usd.toFixed(2)}`],
  ];
  for (const [k, v] of cells) {
    const d = el("div", "stat");
    d.append(el("b", undefined, String(v)), el("span", undefined, k));
    stats.append(d);
  }
  root.append(stats);

  if (brief.fixer_note) {
    const n = el("p", "fixer-note");
    n.append(avatar("vega", 2), el("span", undefined, `“${brief.fixer_note}” — VEGA`));
    root.append(n);
  }
}

export function tickerText(brief: Brief): string {
  return [brief.title, ...brief.tldr].join("   ◆   ");
}
