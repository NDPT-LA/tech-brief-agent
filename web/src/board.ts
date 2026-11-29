// The station board: today's brief.
import { avatar, crewProfile } from "./crew";
import type { Brief, BriefItem } from "./types";

const TOPIC_COLORS: Record<string, string> = {
  LLM: "#ff4fa3", Agents: "#3ff2ff", RAG: "#7dff5a", MCP: "#ffd166", ML: "#9b6bff",
  "Deep Learning": "#ff9d3b", Research: "#c7a3ff", Infra: "#8ad0ff", Tooling: "#b6ff8a",
  Vision: "#90bbff", Multimodal: "#f4afca",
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

function card(item: BriefItem): HTMLElement {
  const c = el("article", "card");
  c.style.setProperty("--topic", TOPIC_COLORS[item.topic] ?? "#e6e6ef");
  const head = el("div", "card-head");
  head.append(el("span", "topic", item.topic));
  const tierLabels = { official: "Chính thức", community: "Cộng đồng", press: "Báo chí" };
  if (item.tier && Object.hasOwn(tierLabels, item.tier)) head.append(el("span", "source-tier", tierLabels[item.tier]));
  if (item.score) head.append(el("span", "score", "★".repeat(item.score)));
  const h = el("h3");
  const a = el("a", undefined, item.headline);
  a.href = item.url;
  a.target = "_blank";
  a.rel = "noopener noreferrer";
  const arrow = el("span", "card-arrow", "↗");
  arrow.setAttribute("aria-hidden", "true");
  a.append(arrow);
  h.append(a);
  const why = el("p", "why");
  why.append(el("span", "why-label", "vì sao đáng chú ý › "), document.createTextNode(item.why_it_matters));
  const foot = el("footer", "card-foot");
  const who = el("span", "who");
  who.append(avatar(item.crew, 2), el("span", undefined, crewProfile(item.crew)?.name ?? item.crew));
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
  const meta = el("div", "board-meta");
  meta.append(el("p", "eyebrow", "BẢN TIN TÌNH BÁO"), el("span", "board-count", `${brief.items.length} tin`));
  const date = el("time", "board-date", brief.date);
  date.dateTime = brief.date;
  top.append(meta, el("h2", "board-title", brief.title), date);
  if (brief.audit) {
    const auditLabels = { approved: "NOIR đã phê duyệt", flagged: "NOIR đã báo lỗi", unaudited: "Chưa kiểm toán" };
    const version = brief.audit.version ? ` · v${brief.audit.version}` : "";
    top.append(el("p", "audit-status", `${auditLabels[brief.audit.status]}${version}`));
  }
  root.append(top);
  const findings = brief.audit?.findings ?? [];
  if (findings.length || brief.audit?.note) {
    const review = el("details", "audit-details");
    review.append(el("summary", undefined, findings.length ? `Ghi chú kiểm toán · ${findings.length} mục` : "Ghi chú kiểm toán"));
    if (brief.audit?.note) review.append(el("p", undefined, brief.audit.note));
    if (findings.length) {
      const list = el("ul");
      for (const finding of findings) {
        const item = finding.loot_id === "title" ? "Tiêu đề và tóm tắt" : finding.loot_id;
        const row = el("li", undefined, finding.problem);
        if (item) row.prepend(el("b", undefined, `${item} · `));
        if (finding.suggestion) row.append(el("p", undefined, finding.suggestion));
        list.append(row);
      }
      review.append(list);
    }
    root.append(review);
  }

  if (brief.tldr.length) {
    const digest = el("div", "digest");
    const t = el("ul", "tldr");
    for (const line of brief.tldr) t.append(el("li", undefined, line));
    digest.append(el("h3", "eyebrow", "ĐIỂM NHANH"), t);
    root.append(digest);
  }

  const grid = el("div", "cards");
  brief.items.forEach((it) => grid.append(card(it)));
  if (brief.items.length) root.append(grid);

  const s = brief.stats;
  const stats = el("div", "stats");
  const cells: [string, string | number][] = [
    ["nguồn", s.targets], ["đã soi", s.cased], ["móc được", s.stashed], ["qua kiểm", s.cleared],
    ["bị loại", s.dropped], ["chi phí", s.cost_usd == null ? "—" : `$${s.cost_usd.toFixed(2)}`],
  ];
  const runStats = [
    ["vòng xử lý", s.rounds], ["tin nhắn", s.messages], ["bản nháp", s.drafts], ["token", s.tokens],
  ] as const;
  for (const [label, value] of runStats) {
    if (value !== undefined) cells.push([label, value.toLocaleString("vi-VN")]);
  }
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
