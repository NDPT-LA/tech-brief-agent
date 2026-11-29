import type { CrewProfile } from "./types";
import kitsuChibi from "./assets/chibi-kitsu.webp";
import docChibi from "./assets/chibi-doc.webp";
import patchChibi from "./assets/chibi-patch.webp";
import ghostChibi from "./assets/chibi-ghost.webp";
import lensChibi from "./assets/chibi-lens.webp";
import riotChibi from "./assets/chibi-riot.webp";
import wireChibi from "./assets/chibi-wire.webp";
import mothChibi from "./assets/chibi-moth.webp";
import vegaChibi from "./assets/chibi-vega.webp";
import noirChibi from "./assets/chibi-noir.webp";

export const CREW_INFO = {
  kitsu: { name: "KITSU", title: "lab infiltrator", role: "scout", color: "#ff75bd", chibi: kitsuChibi },
  doc: { name: "DOC", title: "paper thief", role: "scout", color: "#ffc16e", chibi: docChibi },
  patch: { name: "PATCH", title: "code pickpocket", role: "scout", color: "#c4ff70", chibi: patchChibi },
  ghost: { name: "GHOST", title: "netrunner", role: "scout", color: "#77edff", chibi: ghostChibi },
  lens: { name: "LENS", title: "optics thief", role: "scout", color: "#8cbbff", chibi: lensChibi },
  riot: { name: "RIOT", title: "street informant", role: "scout", color: "#ff9b63", chibi: riotChibi },
  wire: { name: "WIRE", title: "wiretapper", role: "scout", color: "#88f9ce", chibi: wireChibi },
  moth: { name: "MOTH", title: "fence", role: "fence", color: "#c6a3ff", chibi: mothChibi },
  vega: { name: "VEGA", title: "fixer", role: "fixer", color: "#ff838a", chibi: vegaChibi },
  noir: { name: "NOIR", title: "inspector", role: "auditor", color: "#f5e6c8", chibi: noirChibi },
} as const;

export type CrewId = keyof typeof CREW_INFO;
export const CREW_IDS = Object.keys(CREW_INFO) as CrewId[];

export function isCrew(id: string): id is CrewId {
  return Object.hasOwn(CREW_INFO, id);
}

const profiles = new Map<string, CrewProfile>();
const sourceLabels = new Map<string, string>();

export function loadCrew(entries: CrewProfile[]) {
  for (const member of entries) {
    profiles.set(member.id, member);
    for (const target of member.targets ?? []) sourceLabels.set(target.id, target.label);
  }
}

export function crewProfile(id: string) {
  return profiles.get(id) ?? (isCrew(id) ? CREW_INFO[id] : undefined);
}

export function sourceLabel(id: string | undefined) {
  return id ? sourceLabels.get(id) ?? id : "";
}

export function avatar(id: string, size = 2): HTMLSpanElement {
  const crew = isCrew(id) ? CREW_INFO[id] : undefined;
  const frame = document.createElement("span");
  frame.className = "avatar";
  frame.setAttribute("aria-hidden", "true");
  frame.style.setProperty("--portrait-size", `${size * 16}px`);
  if (crew?.chibi) {
    const portrait = document.createElement("img");
    portrait.src = crew.chibi;
    portrait.alt = "";
    frame.append(portrait);
  } else {
    frame.textContent = id.charAt(0).toUpperCase();
  }
  return frame;
}
