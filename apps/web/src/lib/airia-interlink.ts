import type { CheckinEntry, Goal, SubGoal } from "../features/aura/types";
import {
  effortToMinutes,
  isChoiceAction,
  isGoalCompleted,
  pickEnergyMatchedAction,
  type EnergyMatchedAction,
} from "../routes/objectives-workspace/helpers";

export type DayPeriodKey = "morning" | "afternoon" | "evening";

export type PositiveZoneStatus = {
  inPositiveZone: boolean;
  moodScore: number | null;
  energyScore: number | null;
  moodGap: number;
  energyGap: number;
  tier: "positive_flow" | "almost_there" | "building_up" | "care_first" | "unknown";
  labelPt: string;
  labelEn: string;
};

export type DetectedObjectiveSuggestion = {
  id: string;
  title: string;
  firstStep?: string | null;
  kind?: "everyday" | "goal";
  reason?: string | null;
  sourceQuote?: string | null;
};

export type AuraSuggestedAction =
  | {
      id: string;
      type: "create_objective";
      title: string;
      firstStep?: string | null;
      reason?: string | null;
      kind?: "everyday" | "goal";
    }
  | {
      id: string;
      type: "focus_step";
      objectiveId: string;
      objectiveTitle: string;
      actionId: string;
      title: string;
      reason?: string | null;
    }
  | {
      id: string;
      type: "save_journal";
      title: string;
      content: string;
      reason?: string | null;
    }
  | {
      id: string;
      type: "open_checkin";
      title: string;
      reason?: string | null;
    };

export type CheckinGuidanceResponse = {
  period: DayPeriodKey;
  periodLabel: string;
  headline: string;
  diagnosis: string;
  positiveZone: {
    target: number;
    inZone: boolean;
    moodScore: number | null;
    energyScore: number | null;
    note: string;
  };
  objectiveStep: {
    objectiveId: string;
    objectiveTitle: string;
    actionId: string;
    title: string;
    estimatedMinutes: number;
    reason: string;
  } | null;
  freshAction: {
    title: string;
    why: string;
    estimatedMinutes: number;
    focusTag: "presenca" | "energia" | "humor" | "flow" | "desacelerar";
    canSaveAsObjective: boolean;
  } | null;
  alternatives: Array<{
    objectiveId: string;
    objectiveTitle: string;
    actionId: string;
    title: string;
    estimatedMinutes: number;
  }>;
  safetySuppressed?: boolean;
  source?: string;
  proofSeals?: string[];
  stateReport?: { frequency: number; combination: string; combinationLabel: string; trend: { mood: number; energy: number; frequency: number } | null; factorsUp: string[]; factorsDown: string[]; proofSeals: string[]; initialPattern: boolean; label: string };
};

function checkinTimestamp(entry: CheckinEntry): number {
  const raw = entry.recordedAt || entry.date;
  if (!raw) return 0;
  const iso = raw.length === 10 ? `${raw}T12:00:00` : raw;
  const ms = Date.parse(iso);
  return Number.isNaN(ms) ? 0 : ms;
}

/**
 * Canonical selector for the newest check-in regardless of array sort order.
 * Avoids divergence between screens that previously read `[0]` vs `[length - 1]`.
 */
export function getLatestCheckin(history: readonly CheckinEntry[] | null | undefined): CheckinEntry | null {
  if (!history || history.length === 0) return null;
  let best = history[0];
  let bestMs = checkinTimestamp(best);
  for (let i = 1; i < history.length; i += 1) {
    const candidate = history[i];
    const ms = checkinTimestamp(candidate);
    if (ms > bestMs) {
      best = candidate;
      bestMs = ms;
    }
  }
  return best;
}

export function getDayPeriod(hour: number, slot?: string | null): DayPeriodKey {
  if (slot) {
    const normalized = slot.toLowerCase();
    if (normalized === "morning" || normalized === "manha" || normalized === "manhã") return "morning";
    if (normalized === "evening" || normalized === "night" || normalized === "noite") return "evening";
    if (normalized === "afternoon" || normalized === "midday" || normalized === "tarde") return "afternoon";
  }
  if (hour < 13) return "morning";
  if (hour < 18) return "afternoon";
  return "evening";
}

export function getDayPeriodLabel(period: DayPeriodKey, isEnglish = false): string {
  if (period === "morning") return isEnglish ? "Start of day" : "Começo do dia";
  if (period === "afternoon") return isEnglish ? "Midday check" : "Virada da tarde";
  return isEnglish ? "End of day" : "Fechamento do dia";
}

export const POSITIVE_ZONE_TARGET = 7;

export function computePositiveZoneStatus(
  mood?: number | null,
  energy?: number | null,
): PositiveZoneStatus {
  const hasMood = typeof mood === "number" && Number.isFinite(mood);
  const hasEnergy = typeof energy === "number" && Number.isFinite(energy);
  if (!hasMood && !hasEnergy) {
    return {
      inPositiveZone: false,
      moodScore: null,
      energyScore: null,
      moodGap: 0,
      energyGap: 0,
      tier: "unknown",
      labelPt: "Sem check-in recente",
      labelEn: "No recent check-in",
    };
  }
  const m = hasMood ? mood! : energy!;
  const e = hasEnergy ? energy! : mood!;
  const moodGap = Math.max(0, POSITIVE_ZONE_TARGET - m);
  const energyGap = Math.max(0, POSITIVE_ZONE_TARGET - e);
  const inPositiveZone = m >= POSITIVE_ZONE_TARGET && e >= POSITIVE_ZONE_TARGET;

  if (inPositiveZone) {
    return {
      inPositiveZone: true,
      moodScore: hasMood ? m : null,
      energyScore: hasEnergy ? e : null,
      moodGap: 0,
      energyGap: 0,
      tier: "positive_flow",
      labelPt: "Na zona positiva (7+)",
      labelEn: "In the positive zone (7+)",
    };
  }
  if (m <= 3 || e <= 3) {
    return {
      inPositiveZone: false,
      moodScore: hasMood ? m : null,
      energyScore: hasEnergy ? e : null,
      moodGap,
      energyGap,
      tier: "care_first",
      labelPt: "Ritmo de cuidado · passos bem leves",
      labelEn: "Care pace · very light steps",
    };
  }
  if (m >= 6 && e >= 6) {
    return {
      inPositiveZone: false,
      moodScore: hasMood ? m : null,
      energyScore: hasEnergy ? e : null,
      moodGap,
      energyGap,
      tier: "almost_there",
      labelPt: "Perto da zona 7+ · ajuste leve",
      labelEn: "Close to 7+ · gentle lift",
    };
  }
  return {
    inPositiveZone: false,
    moodScore: hasMood ? m : null,
    energyScore: hasEnergy ? e : null,
    moodGap,
    energyGap,
    tier: "building_up",
    labelPt: "Abaixo de 7 · elevar energia com calma",
    labelEn: "Below 7 · raise energy gently",
  };
}

export function normalizeTitleForDedup(raw: string): string {
  return raw
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase()
    .replace(/[^a-z0-9\s]/g, " ")
    .replace(/\b(eu|vou|quero|preciso|tenho|que|de|da|do|das|dos|para|pra|pro|no|na|nos|nas|um|uma|o|a|os|as|ir|fazer)\b/g, " ")
    .replace(/\s+/g, " ")
    .trim();
}

export function isDuplicateObjectiveTitle(
  candidate: string,
  existingTitles: readonly string[],
): boolean {
  const norm = normalizeTitleForDedup(candidate);
  if (norm.length < 3) return true;
  const candWords = new Set(norm.split(" ").filter((w) => w.length >= 3));
  for (const title of existingTitles) {
    const existingNorm = normalizeTitleForDedup(title);
    if (!existingNorm) continue;
    if (existingNorm === norm) return true;
    if (norm.length >= 6 && (existingNorm.includes(norm) || norm.includes(existingNorm))) return true;
    if (candWords.size >= 2) {
      const existingWords = new Set(existingNorm.split(" ").filter((w) => w.length >= 3));
      let shared = 0;
      for (const word of candWords) {
        if (existingWords.has(word)) shared += 1;
      }
      const denom = Math.min(candWords.size, existingWords.size);
      if (denom >= 2 && shared / denom >= 0.75) return true;
    }
  }
  return false;
}

export type GoalEnergyFit = "ideal" | "possible" | "wait";

export type RankedGoalFit = {
  goal: Goal;
  fit: GoalEnergyFit;
  fitLabelPt: string;
  fitLabelEn: string;
  score: number;
  match: EnergyMatchedAction;
  action: SubGoal;
  estimatedMinutes: number;
};

/**
 * Ranks all active non-completed goals against the user's current mood & energy
 * so the Objectives page can highlight where it makes the most sense to start now
 * versus what is better deferred for higher energy.
 */
export function rankGoalsForEnergy(
  goals: readonly Goal[],
  energy?: number | null,
  mood?: number | null,
): RankedGoalFit[] {
  const active = goals.filter((g) => !g.pausedAt && !isGoalCompleted(g));
  const hasEnergy = typeof energy === "number" && Number.isFinite(energy);
  const effectiveEnergy = hasEnergy ? energy! : typeof mood === "number" && Number.isFinite(mood) ? mood : 6;
  const lowMoodBoost = typeof mood === "number" && Number.isFinite(mood) && mood <= 4;

  const ranked: RankedGoalFit[] = [];
  for (const goal of active) {
    const match = pickEnergyMatchedAction(goal, hasEnergy ? energy : null);
    if (!match) continue;
    const action = match.action;
    const mins = effortToMinutes(action.effortSize);
    const isChoice = isChoiceAction(action) && !action.chosenOption;

    let score = 50;
    let fit: GoalEnergyFit = "possible";

    if (effectiveEnergy <= 4 || lowMoodBoost) {
      if (isChoice) {
        score = 92;
        fit = "ideal";
      } else if (mins <= 25) {
        score = 84;
        fit = "ideal";
      } else if (mins <= 60) {
        score = 48;
        fit = "possible";
      } else {
        score = 18;
        fit = "wait";
      }
    } else if (effectiveEnergy >= 7) {
      if (mins >= 60) {
        score = 92;
        fit = "ideal";
      } else if (mins <= 25 && !isChoice) {
        score = 72;
        fit = "possible";
      } else {
        score = 76;
        fit = "ideal";
      }
    } else {
      if (isChoice || mins <= 25) {
        score = 82;
        fit = "ideal";
      } else if (mins <= 60) {
        score = 76;
        fit = "ideal";
      } else {
        score = 38;
        fit = "wait";
      }
    }

    if (goal.isPrimary) score += 8;

    ranked.push({
      goal,
      fit,
      fitLabelPt: fit === "ideal" ? "Cabe agora" : fit === "possible" ? "Possível" : "Melhor depois",
      fitLabelEn: fit === "ideal" ? "Fits now" : fit === "possible" ? "Possible" : "Better later",
      score,
      match,
      action,
      estimatedMinutes: mins,
    });
  }

  return ranked.sort((a, b) => b.score - a.score);
}
