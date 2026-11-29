// Mirrors src/heist/brief.py and the event log the orchestrator exports.

export interface BriefItem {
  loot_id: string;
  headline: string;
  summary: string;
  why_it_matters: string;
  topic: string;
  url: string;
  source: string;
  target: string;
  crew: string;
  tier?: "official" | "community" | "press";
  published: string | null;
  score: number | null;
}

export type AuditStatus = "approved" | "flagged" | "unaudited";

export interface Brief {
  date: string;
  generated_at: string;
  language: string;
  title: string;
  tldr: string[];
  items: BriefItem[];
  fixer_note: string;
  stats: {
    targets: number;
    cased: number;
    stashed: number;
    cleared: number;
    dropped: number;
    cost_usd: number | null;
    rounds?: number;
    messages?: number;
    drafts?: number;
    tokens?: number;
  };
  audit?: {
    status: AuditStatus;
    version: number;
    note?: string;
    findings?: { loot_id: string | null; problem: string; suggestion: string }[];
  };
  sample?: boolean;
}

export interface IndexEntry {
  date: string;
  title: string;
  count: number;
  sample?: boolean;
}

export type Action =
  | "enter" | "exit" | "approach" | "seed" | "case" | "bust" | "peek" | "grab"
  | "verify" | "drop" | "clear" | "publish"
  | "search" | "message" | "draft" | "flag" | "approve";

export interface HeistEvent {
  seq: number;
  t: number;
  crew: string;
  action: Action;
  target?: string;
  label?: string;
  item?: string;
  title?: string;
  count?: number;
  score?: number;
  ok?: boolean;
  reason?: string;
  error?: string;
  stop_reason?: string;
  kind?: "pass" | "mail" | "fence" | "draft" | "audit";
  source?: string;
  query?: string;
  to?: string;
  text?: string;
  version?: number;
  problem?: string;
  audit?: AuditStatus;
}

export interface CrewProfile {
  id: string;
  name: string;
  title: string;
  role: "scout" | "fence" | "fixer" | "auditor";
  color: string;
  targets?: { id: string; label: string }[];
}
