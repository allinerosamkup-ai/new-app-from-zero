import type { CheckinEntry } from "../features/aura/types";
import type { MoodPhase } from "./mood-cycle-engine";

export type MoodPhaseTheme = {
  phase: MoodPhase;
  background: string;
  backgroundSubtle: string;
  surface: string;
  surfaceSoft: string;
  border: string;
  accent: string;
  accentInk: string;
  accentSoft: string;
  accentSolid: string;
  accentSolidHover: string;
  accentText: string;
  ambientSecondary: string;
  focusRing: string;
  auraGlow: string;
};

const PHASE_THEME: Record<MoodPhase, MoodPhaseTheme> = {
  elevated: {
    phase: "elevated",
    background: "#EEF5FB",
    backgroundSubtle: "#D4E8F8",
    surface: "#FFFFFF",
    surfaceSoft: "#F1F8FE",
    border: "#9BC6E6",
    accent: "#3E84B2",
    accentInk: "#060D12",
    accentSoft: "#CBE4F6",
    accentSolid: "#24638E",
    accentSolidHover: "#1C4F72",
    accentText: "#19527A",
    ambientSecondary: "#6CC0E5",
    focusRing: "#26688F",
    auraGlow: "rgba(62, 132, 178, 0.34)",
  },
  flowing: {
    phase: "flowing",
    background: "#FEF3F0",
    backgroundSubtle: "#FADBD1",
    surface: "#FFFFFF",
    surfaceSoft: "#FFF5F2",
    border: "#E8B0A1",
    accent: "#D98274",
    accentInk: "#1F2A36",
    accentSoft: "#F7CFC4",
    accentSolid: "#A8493A",
    accentSolidHover: "#8D3B2E",
    accentText: "#8C3A2D",
    ambientSecondary: "#EAB47A",
    focusRing: "#B65E50",
    auraGlow: "rgba(217, 130, 116, 0.32)",
  },
  stable: {
    phase: "stable",
    background: "#F0F6F1",
    backgroundSubtle: "#D6E9DA",
    surface: "#FFFFFF",
    surfaceSoft: "#F3FAF4",
    border: "#A3C9AC",
    accent: "#5E876F",
    accentInk: "#060D12",
    accentSoft: "#CDE4D2",
    accentSolid: "#2F6649",
    accentSolidHover: "#245139",
    accentText: "#25543B",
    ambientSecondary: "#8BC2A2",
    focusRing: "#3F6A53",
    auraGlow: "rgba(94, 135, 111, 0.30)",
  },
  falling: {
    phase: "falling",
    background: "#FBF5EA",
    backgroundSubtle: "#F4E0BA",
    surface: "#FFFFFF",
    surfaceSoft: "#FFF8EC",
    border: "#DFBA7A",
    accent: "#BD8748",
    accentInk: "#1F2A36",
    accentSoft: "#F1D7A8",
    accentSolid: "#8B5B1E",
    accentSolidHover: "#714917",
    accentText: "#734A16",
    ambientSecondary: "#E0B46C",
    focusRing: "#946122",
    auraGlow: "rgba(189, 135, 72, 0.32)",
  },
  low: {
    phase: "low",
    background: "#F6F1F8",
    backgroundSubtle: "#E4D3EE",
    surface: "#FFFFFF",
    surfaceSoft: "#F9F4FC",
    border: "#C4A6D6",
    accent: "#9275A6",
    accentInk: "#060D12",
    accentSoft: "#DECBE9",
    accentSolid: "#65487B",
    accentSolidHover: "#513963",
    accentText: "#553A6A",
    ambientSecondary: "#B696CB",
    focusRing: "#705183",
    auraGlow: "rgba(146, 117, 166, 0.32)",
  },
  depleted: {
    phase: "depleted",
    background: "#F0F2F7",
    backgroundSubtle: "#D5DBE9",
    surface: "#FFFFFF",
    surfaceSoft: "#F3F5FA",
    border: "#A7B2CE",
    accent: "#4A4F78",
    accentInk: "#FFFFFF",
    accentSoft: "#CCD2E4",
    accentSolid: "#3B4068",
    accentSolidHover: "#2E3254",
    accentText: "#2E3357",
    ambientSecondary: "#6E78AD",
    focusRing: "#343A61",
    auraGlow: "rgba(74, 79, 120, 0.32)",
  },
  recovering: {
    phase: "recovering",
    background: "#EFF8F8",
    backgroundSubtle: "#CEEAEC",
    surface: "#FFFFFF",
    surfaceSoft: "#F2FAFA",
    border: "#98CFD2",
    accent: "#4F9DA6",
    accentInk: "#1F2A36",
    accentSoft: "#C5E6E9",
    accentSolid: "#266D75",
    accentSolidHover: "#1D565D",
    accentText: "#1E5960",
    ambientSecondary: "#79C5C8",
    focusRing: "#317E87",
    auraGlow: "rgba(79, 157, 166, 0.32)",
  },
  mixed: {
    phase: "mixed",
    background: "#F4F1F8",
    backgroundSubtle: "#DFD3EE",
    surface: "#FFFFFF",
    surfaceSoft: "#F7F4FB",
    border: "#BBA6D6",
    accent: "#735A99",
    accentInk: "#FFFFFF",
    accentSoft: "#D5C6E8",
    accentSolid: "#5B4380",
    accentSolidHover: "#483467",
    accentText: "#4A356B",
    ambientSecondary: "#5A7AB0",
    focusRing: "#584076",
    auraGlow: "rgba(115, 90, 153, 0.34)",
  },
  insufficient_data: {
    phase: "insufficient_data",
    background: "#F5F7F9",
    backgroundSubtle: "#E4E9EF",
    surface: "#FFFFFF",
    surfaceSoft: "#F8FAFC",
    border: "#C4CDD7",
    accent: "#7C8796",
    accentInk: "#060D12",
    accentSoft: "#DDE3EA",
    accentSolid: "#4E5866",
    accentSolidHover: "#3D4550",
    accentText: "#3F4856",
    ambientSecondary: "#AAB4C2",
    focusRing: "#5A6572",
    auraGlow: "rgba(124, 135, 150, 0.22)",
  },
};

function entryTimeMs(entry: CheckinEntry): number {
  const raw = entry.recordedAt || entry.date;
  if (!raw) return 0;
  const iso = raw.length === 10 ? `${raw}T12:00:00` : raw;
  const ms = Date.parse(iso);
  return Number.isNaN(ms) ? 0 : ms;
}

/**
 * Resolves an immediate emotional color phase from a single (mood, energy) pair.
 * Used both for real-time atmosphere preview while dragging check-in sliders
 * and as the primary signal for today's immersive visual state.
 */
export function resolvePhaseFromMoodEnergy(
  humor: number,
  energia: number,
  options?: {
    dayType?: CheckinEntry["dayType"];
    emotion?: string | null;
    previousComposite?: number | null;
    intradaySwing?: number;
    cyclePhase?: MoodPhase;
  },
): MoodPhase {
  const h = Math.max(1, Math.min(10, humor));
  const e = Math.max(1, Math.min(10, energia));
  const composite = h * 0.6 + e * 0.4;
  const spread = Math.abs(h - e);
  const emotion = (options?.emotion ?? "").toLowerCase();
  const isAgitatedMixed =
    options?.dayType === "mixed" ||
    spread >= 3.5 ||
    (options?.intradaySwing ?? 0) >= 4 ||
    (spread >= 2.5 && /(mist|agitad|conflit|tensa|ansios|oscil|mixed|wired)/.test(emotion));

  if (isAgitatedMixed) return "mixed";
  if (h <= 2.5 || e <= 2.5 || composite <= 3.0) return "depleted";
  if (h <= 4.5 || composite <= 4.5) return "low";
  if (h >= 8.5 || composite >= 8.4) return "elevated";
  if ((h >= 7.0 && e >= 6.5) || composite >= 7.1) return "flowing";

  const prev = options?.previousComposite;
  if (typeof prev === "number" && Number.isFinite(prev)) {
    if (prev <= 4.8 && composite - prev >= 1.5) return "recovering";
    if (prev >= 6.2 && prev - composite >= 1.5) return "falling";
  }

  if (options?.cyclePhase === "recovering" && composite >= 4.8 && composite < 7.1) {
    return "recovering";
  }
  if (composite < 5.6 || (options?.cyclePhase === "falling" && composite < 6.4)) {
    return "falling";
  }
  return "stable";
}

/**
 * Computes the active visual phase for the entire app shell.
 * Reacts from the very first check-in and mirrors the newest emotional state
 * immediately instead of waiting 3+ days or lagging behind a multi-day EWMA.
 */
export function resolveLiveVisualPhase(
  history: readonly CheckinEntry[] | null | undefined,
  cyclePhase?: MoodPhase,
): MoodPhase {
  if (!history || history.length === 0) return "insufficient_data";

  const sortedDesc = [...history]
    .filter((entry) => Number.isFinite(entry.humor) || Number.isFinite(entry.energia))
    .sort((a, b) => entryTimeMs(b) - entryTimeMs(a));

  if (sortedDesc.length === 0) return "insufficient_data";

  const latest = sortedDesc[0];
  const prev = sortedDesc[1];
  const h = Number.isFinite(latest.humor) ? latest.humor : latest.energia;
  const e = Number.isFinite(latest.energia) ? latest.energia : latest.humor;

  const previousComposite = prev
    ? (Number.isFinite(prev.humor) ? prev.humor : prev.energia) * 0.6 +
      (Number.isFinite(prev.energia) ? prev.energia : prev.humor) * 0.4
    : null;

  const sameDay = sortedDesc.filter((item) => item.date === latest.date);
  let intradaySwing = 0;
  if (sameDay.length >= 2) {
    const moods = sameDay.map((item) => item.humor).filter(Number.isFinite);
    if (moods.length >= 2) {
      intradaySwing = Math.max(...moods) - Math.min(...moods);
    }
  }

  return resolvePhaseFromMoodEnergy(h, e, {
    dayType: latest.dayType,
    emotion: latest.emotion,
    previousComposite,
    intradaySwing,
    cyclePhase,
  });
}

export function getMoodPhaseTheme(phase: MoodPhase | null | undefined): MoodPhaseTheme {
  return PHASE_THEME[phase ?? "insufficient_data"];
}

export function toMoodPhaseCssVars(theme: MoodPhaseTheme): Record<`--${string}`, string> {
  return {
    "--phase-bg": theme.background,
    "--phase-bg-subtle": theme.backgroundSubtle,
    "--phase-surface": theme.surface,
    "--phase-surface-soft": theme.surfaceSoft,
    "--phase-border": theme.border,
    "--phase-accent": theme.accent,
    "--phase-accent-ink": theme.accentInk,
    "--phase-accent-soft": theme.accentSoft,
    "--phase-accent-solid": theme.accentSolid,
    "--phase-accent-solid-hover": theme.accentSolidHover,
    "--phase-accent-text": theme.accentText,
    "--phase-ambient-secondary": theme.ambientSecondary,
    "--phase-focus-ring": theme.focusRing,
    "--phase-aura-glow": theme.auraGlow,
  };
}

export const MOOD_PHASE_THEME = PHASE_THEME;
