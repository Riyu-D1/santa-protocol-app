import {
  isPublicWorkshopSummary,
  isWorkshopKind,
  workshopSummary,
  type WorkshopKind
} from "@/lib/workshop/summary";

export const WORKSHOP_AGENTS = [
  { id: "santa", name: "Santa", duty: "Conductor", color: "#C8102E", avatar: "/agents/santa.jpg" },
  { id: "interviewer", name: "Interviewer", duty: "Wishlists", color: "#1F7A4D", avatar: "/agents/interviewer.jpg" },
  { id: "giftscout", name: "Gift Scout", duty: "Search", color: "#1F8A8A", avatar: "/agents/giftscout.jpg" },
  { id: "matchmaker", name: "Matchmaker", duty: "Draw", color: "#6E5AA6", avatar: "/agents/matchmaker.jpg" }
] as const;

// Treasurer remains only as a legacy/experimental event type. It is deliberately
// absent from the rendered default workshop because payment theatrics are not
// part of the public product.
export type WorkshopAgentId = "santa" | "interviewer" | "giftscout" | "matchmaker" | "treasurer";

export interface WorkshopEvent {
  id: string;
  at: string;
  agent: WorkshopAgentId;
  kind: WorkshopKind;
  summary: string;
}

const stationAgents = new Set<string>(WORKSHOP_AGENTS.map((agent) => agent.id));

export function workshopAgent(id: WorkshopAgentId) {
  return WORKSHOP_AGENTS.find((agent) => agent.id === id) ?? WORKSHOP_AGENTS[0];
}

export function stationForAgent(agent: string): WorkshopAgentId | null {
  if (agent === "conductor" || agent === "treasurer") return "santa";
  if (stationAgents.has(agent)) return agent as WorkshopAgentId;
  return null;
}

export function playerInitials(label: string): string {
  if (/[+•]/.test(label) || /\d{3,}/.test(label)) {
    const digits = label.replace(/\D/g, "");
    return digits.slice(-2) || "?";
  }
  const parts = label.trim().split(/\s+/).filter(Boolean);
  if (parts.length === 0) return "?";
  return parts
    .slice(0, 2)
    .map((part) => part[0] ?? "")
    .join("")
    .toUpperCase();
}

export function toWorkshopEvent(row: {
  id: string;
  at: string;
  agent: string;
  kind: string;
  summary: string;
}): WorkshopEvent | null {
  const agent = stationForAgent(row.agent);
  if (!agent || !isWorkshopKind(row.kind) || !isPublicWorkshopSummary(row.summary)) return null;
  return { id: row.id, at: row.at, agent, kind: row.kind, summary: row.summary.trim() };
}

export function handoffBetween(
  previous: WorkshopEvent | null,
  current: WorkshopEvent | null
): { from: WorkshopAgentId; to: WorkshopAgentId } | null {
  if (!previous || !current || previous.agent === current.agent) return null;
  return { from: previous.agent, to: current.agent };
}

export function beatDuration(kind: WorkshopKind): number {
  if (kind === "draw" || kind === "search" || kind === "group_created") return 900;
  return 480;
}

function readEvent(value: unknown): WorkshopEvent | null {
  if (!value || typeof value !== "object") return null;
  const row = value as Record<string, unknown>;
  if (
    typeof row.id !== "string" ||
    typeof row.at !== "string" ||
    typeof row.agent !== "string" ||
    typeof row.kind !== "string" ||
    typeof row.summary !== "string"
  ) {
    return null;
  }
  return toWorkshopEvent({
    id: row.id,
    at: row.at,
    agent: row.agent,
    kind: row.kind,
    summary: row.summary
  });
}

function workshopFromPayload(value: unknown): WorkshopEvent[] {
  if (!value || typeof value !== "object" || !("workshop" in value)) return [];
  const workshop = (value as { workshop?: unknown }).workshop;
  if (!Array.isArray(workshop)) return [];
  return workshop.flatMap((item) => {
    const event = readEvent(item);
    return event ? [event] : [];
  });
}

export function workshopEventsFromSse(payload: string): WorkshopEvent[] {
  const seen = new Set<string>();
  const played: WorkshopEvent[] = [];
  for (const block of payload.split(/\n\n/)) {
    const data = block
      .split("\n")
      .filter((line) => line.startsWith("data:"))
      .map((line) => line.slice(5).trimStart())
      .join("\n");
    if (!data) continue;
    let parsed: unknown;
    try {
      parsed = JSON.parse(data);
    } catch {
      continue;
    }
    for (const event of workshopFromPayload(parsed)) {
      if (seen.has(event.id)) continue;
      seen.add(event.id);
      played.push(event);
    }
  }
  return played;
}

const MOCK_STEPS: { id: string; at: string; kind: WorkshopKind; count: number | null }[] = [
  { id: "00000000-0000-4000-8000-000000000081", at: "2026-12-12T10:00:05.000Z", kind: "join", count: 1 },
  { id: "00000000-0000-4000-8000-000000000082", at: "2026-12-12T10:00:20.000Z", kind: "join", count: 2 },
  { id: "00000000-0000-4000-8000-000000000083", at: "2026-12-12T10:00:40.000Z", kind: "join", count: 3 },
  { id: "00000000-0000-4000-8000-000000000084", at: "2026-12-12T10:01:00.000Z", kind: "group_created", count: null },
  { id: "00000000-0000-4000-8000-000000000085", at: "2026-12-12T10:01:05.000Z", kind: "player_added", count: 1 },
  { id: "00000000-0000-4000-8000-000000000086", at: "2026-12-12T10:01:10.000Z", kind: "player_added", count: 2 },
  { id: "00000000-0000-4000-8000-000000000087", at: "2026-12-12T10:01:15.000Z", kind: "player_added", count: 3 },
  { id: "00000000-0000-4000-8000-000000000088", at: "2026-12-12T10:02:00.000Z", kind: "wishlist", count: 2 },
  { id: "00000000-0000-4000-8000-000000000089", at: "2026-12-12T10:03:00.000Z", kind: "search", count: 3 },
  { id: "00000000-0000-4000-8000-00000000008a", at: "2026-12-12T10:03:30.000Z", kind: "draw", count: 3 },
  { id: "00000000-0000-4000-8000-00000000008b", at: "2026-12-12T10:04:00.000Z", kind: "budget", count: null }
];

export function mockWorkshopEvents(): WorkshopEvent[] {
  const steps = process.env.FEATURE_POT_PAYMENTS === "true"
    ? [...MOCK_STEPS, { id: "00000000-0000-4000-8000-00000000008c", at: "2026-12-12T10:04:30.000Z", kind: "payment" as const, count: 1 }]
    : MOCK_STEPS;
  return steps.map((step) => ({
    id: step.id,
    at: step.at,
    agent: stationForKind(step.kind),
    kind: step.kind,
    summary: workshopSummary(step.kind, step.count)
  }));
}

function stationForKind(kind: WorkshopKind): WorkshopAgentId {
  if (kind === "wishlist") return "interviewer";
  if (kind === "search") return "giftscout";
  if (kind === "draw") return "matchmaker";
  if (kind === "budget" || kind === "payment") return "santa";
  return "santa";
}

export type WorkshopPresentation = "scene" | "timeline" | "still";

export function workshopPresentation(): WorkshopPresentation {
  if (typeof window === "undefined") return "timeline";
  const narrow = window.matchMedia("(max-width: 767px)").matches;
  const reduce = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
  const nav = navigator as Navigator & { deviceMemory?: number; connection?: { saveData?: boolean } };
  const lowPower =
    Boolean(nav.connection?.saveData) ||
    (typeof nav.deviceMemory === "number" && nav.deviceMemory > 0 && nav.deviceMemory <= 2);
  let webgl = false;
  try {
    const canvas = document.createElement("canvas");
    webgl = Boolean(canvas.getContext("webgl2") || canvas.getContext("webgl"));
  } catch {
    webgl = false;
  }
  if (reduce) return "still";
  if (narrow || lowPower || !webgl) return "timeline";
  return "scene";
}
