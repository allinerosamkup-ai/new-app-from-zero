import type { CheckinEntry } from "./types";
import { averageCycleLength, cycleFlowStarts, daysSinceISO } from "../../utils/cycle-history";

export type PresenceState = "past" | "present" | "future";
export type FlowRating = "yes" | "partial" | "no";
export type FlowQuadrant = "in_flow" | "ready" | "scattered" | "serene" | "recovery";

export type PresenceFlowReading = {
  quadrant: FlowQuadrant;
  labelPt: string;
  labelEn: string;
  shortCuePt: string;
  shortCueEn: string;
  accent: string;
  glow: string;
  surfaceBg: string;
  breathSeconds: number;
  suggestedAction: "focus" | "ground" | "gentle";
};

export function computePresenceFlowReading(input: {
  humor: number | null | undefined;
  energia: number | null | undefined;
  presenceState?: PresenceState | null;
  recentFlowRating?: FlowRating | null;
}): PresenceFlowReading | null {
  const humor = typeof input.humor === "number" && Number.isFinite(input.humor) ? input.humor : null;
  const energia = typeof input.energia === "number" && Number.isFinite(input.energia) ? input.energia : null;
  if (humor === null || energia === null) return null;

  const presence = input.presenceState ?? null;

  if (energia <= 4) {
    if (humor >= 7 && presence !== "future") {
      return {
        quadrant: "serene",
        labelPt: "Presença serena",
        labelEn: "Serene presence",
        shortCuePt: "Mente leve, ritmo baixo. Intenções calmas cabem bem.",
        shortCueEn: "Light mind, low pace. Calm intentions fit well.",
        accent: "var(--phase-accent-text, #4E7460)",
        glow: "var(--phase-aura-glow, rgba(191, 220, 203, 0.44))",
        surfaceBg: "var(--phase-accent-soft, rgba(191, 220, 203, 0.14))",
        breathSeconds: 6,
        suggestedAction: "gentle",
      };
    }
    return {
      quadrant: "recovery",
      labelPt: "Recolhimento",
      labelEn: "Recovery mode",
      shortCuePt: "Energia baixa. Um passo mínimo e descanso bastam.",
      shortCueEn: "Low energy. One tiny step and rest are enough.",
      accent: "var(--phase-accent-text, #537080)",
      glow: "var(--phase-aura-glow, rgba(155, 190, 208, 0.36))",
      surfaceBg: "var(--phase-accent-soft, rgba(155, 190, 208, 0.13))",
      breathSeconds: 7,
      suggestedAction: "gentle",
    };
  }

  if (energia >= 6 && (humor <= 5 || presence === "future" || presence === "past")) {
    return {
      quadrant: "scattered",
      labelPt: presence === "past" ? "Mente no passado" : "Mente acelerada",
      labelEn: presence === "past" ? "Mind in the past" : "Racing mind",
      shortCuePt: "Energia alta, foco espalhado. Aterre 30s antes de agir.",
      shortCueEn: "High energy, scattered focus. Ground 30s before acting.",
      accent: "var(--phase-accent-text, #9E6A3E)",
      glow: "var(--phase-aura-glow, rgba(232, 189, 146, 0.42))",
      surfaceBg: "var(--phase-accent-soft, rgba(232, 189, 146, 0.14))",
      breathSeconds: 8,
      suggestedAction: "ground",
    };
  }

  if (humor >= 7 && energia >= 6 && (presence === "present" || input.recentFlowRating === "yes" || (humor >= 8 && energia >= 7))) {
    return {
      quadrant: "in_flow",
      labelPt: "Em flow",
      labelEn: "In flow",
      shortCuePt: "Estado presente alinhado. Proteja seu foco no que importa.",
      shortCueEn: "Present state aligned. Protect your focus on what matters.",
      accent: "var(--phase-accent-text, #2F6649)",
      glow: "var(--phase-aura-glow, rgba(134, 199, 163, 0.52))",
      surfaceBg: "var(--phase-accent-soft, rgba(134, 199, 163, 0.18))",
      breathSeconds: 5,
      suggestedAction: "focus",
    };
  }

  if (humor >= 6 && energia >= 5) {
    return {
      quadrant: "ready",
      labelPt: "Pronta para focar",
      labelEn: "Ready to focus",
      shortCuePt: "Bom equilíbrio para dar o próximo passo agora.",
      shortCueEn: "Good balance to start your next step now.",
      accent: "var(--phase-accent-text, #456F57)",
      glow: "var(--phase-aura-glow, rgba(176, 214, 192, 0.44))",
      surfaceBg: "var(--phase-accent-soft, rgba(191, 220, 203, 0.16))",
      breathSeconds: 5.5,
      suggestedAction: "focus",
    };
  }

  return {
    quadrant: "serene",
    labelPt: "Ritmo moderado",
    labelEn: "Steady pace",
    shortCuePt: "Escolha só uma coisa real para agora.",
    shortCueEn: "Pick just one real thing for now.",
    accent: "var(--phase-accent-text, #4F7359)",
    glow: "var(--phase-aura-glow, rgba(191, 220, 203, 0.36))",
    surfaceBg: "var(--phase-accent-soft, rgba(191, 220, 203, 0.12))",
    breathSeconds: 6,
    suggestedAction: "gentle",
  };
}

export function extractPresenceState(entry?: CheckinEntry | null): PresenceState | null {
  const raw = entry?.signalMetadata?.presenceState;
  if (raw === "past" || raw === "present" || raw === "future") return raw;
  return null;
}

export function extractDailyIntention(entry?: CheckinEntry | null): string | null {
  const raw = entry?.signalMetadata?.dailyIntention;
  if (typeof raw === "string" && raw.trim().length > 0) return raw.trim();
  return null;
}

// ── Local synced cache for daily intention & focus/flow sessions ────────────

const INTENTION_PREFIX = "airia.dailyIntention.";
const FLOW_SESSIONS_KEY = "airia.flowSessions.v1";
const TOUR_PREFIX = "airia.firstDayTour.v1.";
const TOUR_PENDING_KEY = "airia.firstDayTour.pending";

export function getSavedDailyIntention(dateKey: string, history?: CheckinEntry[]): string {
  const todayMatch = (history ?? []).find((c) => c.date.slice(0, 10) === dateKey && extractDailyIntention(c));
  const fromServer = extractDailyIntention(todayMatch);
  if (fromServer) return fromServer;
  try {
    return localStorage.getItem(`${INTENTION_PREFIX}${dateKey}`)?.trim() ?? "";
  } catch {
    return "";
  }
}

export function saveDailyIntentionLocal(dateKey: string, text: string): void {
  try {
    const clean = text.trim().slice(0, 180);
    if (clean) localStorage.setItem(`${INTENTION_PREFIX}${dateKey}`, clean);
    else localStorage.removeItem(`${INTENTION_PREFIX}${dateKey}`);
  } catch {
    // ignore storage errors in private browsing
  }
}

export type FlowSessionRecord = {
  id: string;
  title: string;
  date: string;
  durationSec: number;
  rating: FlowRating;
  humor?: number | null;
  energia?: number | null;
  cyclePhase?: string | null;
};

export function getFlowSessions(): FlowSessionRecord[] {
  try {
    const raw = localStorage.getItem(FLOW_SESSIONS_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    if (!Array.isArray(parsed)) return [];
    return parsed.filter(
      (item): item is FlowSessionRecord =>
        item && typeof item === "object"
        && typeof item.id === "string"
        && typeof item.date === "string"
        && (item.rating === "yes" || item.rating === "partial" || item.rating === "no"),
    );
  } catch {
    return [];
  }
}

export function recordFlowSession(session: FlowSessionRecord): void {
  try {
    const existing = getFlowSessions();
    const next = [session, ...existing.filter((item) => item.id !== session.id)].slice(0, 120);
    localStorage.setItem(FLOW_SESSIONS_KEY, JSON.stringify(next));
  } catch {
    // ignore storage quota errors
  }
}

export function computeFlowInsights(sessions: FlowSessionRecord[], history: CheckinEntry[]) {
  const inFlow = sessions.filter((s) => s.rating === "yes");
  const partialFlow = sessions.filter((s) => s.rating === "partial");
  const presentCheckins = history.filter((c) => extractPresenceState(c) === "present");
  const futureCheckins = history.filter((c) => extractPresenceState(c) === "future");
  const pastCheckins = history.filter((c) => extractPresenceState(c) === "past");
  const trackedPresenceTotal = presentCheckins.length + futureCheckins.length + pastCheckins.length;

  const avgMoodInFlow = inFlow.filter((s) => typeof s.humor === "number").length > 0
    ? Number((inFlow.reduce((sum, s) => sum + (s.humor ?? 0), 0) / inFlow.filter((s) => typeof s.humor === "number").length).toFixed(1))
    : null;
  const avgEnergyInFlow = inFlow.filter((s) => typeof s.energia === "number").length > 0
    ? Number((inFlow.reduce((sum, s) => sum + (s.energia ?? 0), 0) / inFlow.filter((s) => typeof s.energia === "number").length).toFixed(1))
    : null;

  const phaseCounts = new Map<string, number>();
  for (const s of inFlow) {
    if (s.cyclePhase) phaseCounts.set(s.cyclePhase, (phaseCounts.get(s.cyclePhase) ?? 0) + 1);
  }
  let bestCyclePhase: string | null = null;
  let bestCount = 0;
  for (const [phase, count] of phaseCounts.entries()) {
    if (count > bestCount) {
      bestCyclePhase = phase;
      bestCount = count;
    }
  }

  return {
    totalSessions: sessions.length,
    inFlowCount: inFlow.length,
    partialFlowCount: partialFlow.length,
    presentCount: presentCheckins.length,
    futureCount: futureCheckins.length,
    pastCount: pastCheckins.length,
    trackedPresenceTotal,
    presentPct: trackedPresenceTotal > 0 ? Math.round((presentCheckins.length / trackedPresenceTotal) * 100) : null,
    avgMoodInFlow,
    avgEnergyInFlow,
    bestCyclePhase,
    totalFocusMinutes: Math.round(sessions.reduce((sum, s) => sum + Math.max(0, s.durationSec), 0) / 60),
  };
}

// ── First-day animated tour persistence ─────────────────────────────────────

export function flagFirstDayTourPending(): void {
  try {
    localStorage.setItem(TOUR_PENDING_KEY, new Date().toISOString());
  } catch {
    // ignore
  }
}

export function hasSeenFirstDayTour(userKey?: string | null): boolean {
  try {
    const id = userKey?.trim() || "default";
    return localStorage.getItem(`${TOUR_PREFIX}${id}`) === "done";
  } catch {
    return true;
  }
}

export function markFirstDayTourSeen(userKey?: string | null): void {
  try {
    const id = userKey?.trim() || "default";
    localStorage.setItem(`${TOUR_PREFIX}${id}`, "done");
    localStorage.removeItem(TOUR_PENDING_KEY);
  } catch {
    // ignore
  }
}

export function resetFirstDayTour(userKey?: string | null): void {
  try {
    const id = userKey?.trim() || "default";
    localStorage.removeItem(`${TOUR_PREFIX}${id}`);
    localStorage.setItem(TOUR_PENDING_KEY, new Date().toISOString());
  } catch {
    // ignore
  }
}

export function shouldShowFirstDayTour(input: {
  userKey?: string | null;
  accountCreatedAt?: string | null;
  now?: number;
}): boolean {
  if (hasSeenFirstDayTour(input.userKey)) return false;
  const now = input.now ?? Date.now();
  try {
    const pending = localStorage.getItem(TOUR_PENDING_KEY);
    if (pending) {
      const ts = new Date(pending).getTime();
      if (Number.isFinite(ts) && now - ts <= 48 * 60 * 60 * 1000) return true;
    }
  } catch {
    // ignore
  }
  if (!input.accountCreatedAt) return false;
  const created = new Date(input.accountCreatedAt).getTime();
  if (!Number.isFinite(created)) return false;
  return now - created <= 24 * 60 * 60 * 1000;
}

// ── Smart menstrual cycle prompt window ─────────────────────────────────────

export type SmartCyclePromptMode =
  | "hidden_male"
  | "unconfigured"
  | "active_flow"
  | "expected_window"
  | "mid_cycle_hidden";

export type SmartCyclePrompt = {
  mode: SmartCyclePromptMode;
  showDirectly: boolean;
  lastStart: string | null;
  cycleDay: number | null;
  expectedLength: number;
  daysUntilExpected: number | null;
  phaseLabelPt: string | null;
  phaseLabelEn: string | null;
  phaseKey: "menstrual" | "folicular" | "ovulatoria" | "lutea" | null;
};

export function computeCyclePhase(cycleDay: number, expectedLength: number): {
  key: "menstrual" | "folicular" | "ovulatoria" | "lutea";
  labelPt: string;
  labelEn: string;
} {
  const normalizedDay = ((cycleDay - 1) % expectedLength) + 1;
  const ovulationDay = Math.max(10, expectedLength - 14);
  if (normalizedDay <= 5) {
    return { key: "menstrual", labelPt: "Menstrual", labelEn: "Menstrual" };
  }
  if (normalizedDay < ovulationDay - 1) {
    return { key: "folicular", labelPt: "Folicular", labelEn: "Follicular" };
  }
  if (normalizedDay <= ovulationDay + 2) {
    return { key: "ovulatoria", labelPt: "Ovulatória", labelEn: "Ovulatory" };
  }
  return { key: "lutea", labelPt: "Lútea", labelEn: "Luteal" };
}

export function computeSmartCyclePrompt(input: {
  biologicalSex: string | null | undefined;
  cycleStart?: string | null;
  cycleLength?: number | null;
  checkinHistory?: CheckinEntry[];
  todayIso: string;
}): SmartCyclePrompt {
  const defaultLen =
    typeof input.cycleLength === "number" && input.cycleLength >= 15 && input.cycleLength <= 60
      ? Math.round(input.cycleLength)
      : 28;

  if (input.biologicalSex === "male") {
    return {
      mode: "hidden_male",
      showDirectly: false,
      lastStart: null,
      cycleDay: null,
      expectedLength: defaultLen,
      daysUntilExpected: null,
      phaseLabelPt: null,
      phaseLabelEn: null,
      phaseKey: null,
    };
  }

  const flowStarts = cycleFlowStarts(
    (input.checkinHistory ?? []).map((entry) => ({
      localDate: entry.date,
      recordedAt: entry.recordedAt,
      isFlowing: entry.isFlowing,
    })),
  );
  const latestFromHistory = flowStarts.length > 0 ? flowStarts[flowStarts.length - 1] : null;
  const profileStart =
    typeof input.cycleStart === "string" && /^\d{4}-\d{2}-\d{2}$/.test(input.cycleStart.slice(0, 10))
      ? input.cycleStart.slice(0, 10)
      : null;

  let lastStart: string | null = null;
  if (latestFromHistory && profileStart) {
    lastStart = latestFromHistory >= profileStart ? latestFromHistory : profileStart;
  } else {
    lastStart = latestFromHistory ?? profileStart;
  }

  const avgFromHistory = averageCycleLength(flowStarts);
  const expectedLength = avgFromHistory ?? defaultLen;

  if (!lastStart) {
    return {
      mode: "unconfigured",
      showDirectly: false,
      lastStart: null,
      cycleDay: null,
      expectedLength,
      daysUntilExpected: null,
      phaseLabelPt: null,
      phaseLabelEn: null,
      phaseKey: null,
    };
  }

  const elapsed = daysSinceISO(lastStart, new Date(`${input.todayIso.slice(0, 10)}T12:00:00Z`));
  if (elapsed < 0) {
    return {
      mode: "mid_cycle_hidden",
      showDirectly: false,
      lastStart,
      cycleDay: null,
      expectedLength,
      daysUntilExpected: null,
      phaseLabelPt: null,
      phaseLabelEn: null,
      phaseKey: null,
    };
  }

  const cycleDay = elapsed + 1;
  const daysUntilExpected = expectedLength - elapsed;
  const phase = computeCyclePhase(cycleDay, expectedLength);

  if (elapsed <= 6) {
    return {
      mode: "active_flow",
      showDirectly: true,
      lastStart,
      cycleDay,
      expectedLength,
      daysUntilExpected,
      phaseLabelPt: phase.labelPt,
      phaseLabelEn: phase.labelEn,
      phaseKey: phase.key,
    };
  }

  if (elapsed >= expectedLength - 3) {
    return {
      mode: "expected_window",
      showDirectly: true,
      lastStart,
      cycleDay,
      expectedLength,
      daysUntilExpected,
      phaseLabelPt: phase.labelPt,
      phaseLabelEn: phase.labelEn,
      phaseKey: phase.key,
    };
  }

  return {
    mode: "mid_cycle_hidden",
    showDirectly: false,
    lastStart,
    cycleDay,
    expectedLength,
    daysUntilExpected,
    phaseLabelPt: phase.labelPt,
    phaseLabelEn: phase.labelEn,
    phaseKey: phase.key,
  };
}
