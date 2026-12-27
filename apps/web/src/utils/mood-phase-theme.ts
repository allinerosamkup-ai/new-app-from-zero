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

// Família Stitch (creme/sálvia/menta/rosa) em todas as fases: flowing saiu
// do terracota e falling do âmbar. As vars inline daqui vencem globals.css,
// então as duas fontes carregam os mesmos valores; a transição de cor entre
// fases continua, só dentro da família.
const PHASE_THEME: Record<MoodPhase, MoodPhaseTheme> = {
  elevated: {
    phase: "elevated",
    background: "#FDF0F4",
    backgroundSubtle: "#F2B6C9",
    surface: "#FFFFFF",
    surfaceSoft: "#F2FBF4",
    border: "#F2B6C9",
    accent: "#F2B6C9",
    accentInk: "#5E2A3E",
    accentSoft: "#F2B6C9",
    accentSolid: "#A85D72",
    accentSolidHover: "#9D5269",
    accentText: "#5E2A3E",
    ambientSecondary: "#F2B6C9",
    focusRing: "#5E2A3E",
    auraGlow: "rgba(242, 182, 201, 0.32)",
  },
  flowing: {
    phase: "flowing",
    background: "#F4F0FC",
    backgroundSubtle: "#B9A3E3",
    surface: "#FFFFFF",
    surfaceSoft: "#F5FAF3",
    border: "#B9A3E3",
    accent: "#B9A3E3",
    accentInk: "#3E2F66",
    accentSoft: "#B9A3E3",
    accentSolid: "#A85D72",
    accentSolidHover: "#9D5269",
    accentText: "#3E2F66",
    ambientSecondary: "#B9A3E3",
    focusRing: "#3E2F66",
    auraGlow: "rgba(185, 163, 227, 0.32)",
  },
  stable: {
    phase: "stable",
    background: "#EEF4FB",
    backgroundSubtle: "#8EB3D9",
    surface: "#FFFFFF",
    surfaceSoft: "#FBF6F2",
    border: "#8EB3D9",
    accent: "#8EB3D9",
    accentInk: "#27455F",
    accentSoft: "#8EB3D9",
    accentSolid: "#A85D72",
    accentSolidHover: "#9D5269",
    accentText: "#27455F",
    ambientSecondary: "#8EB3D9",
    focusRing: "#27455F",
    auraGlow: "rgba(142, 179, 217, 0.32)",
  },
  falling: {
    phase: "falling",
    background: "#FDF3EC",
    backgroundSubtle: "#F0BA96",
    surface: "#FFFFFF",
    surfaceSoft: "#FEF8F6",
    border: "#F0BA96",
    accent: "#F0BA96",
    accentInk: "#5F3A1E",
    accentSoft: "#F0BA96",
    accentSolid: "#A85D72",
    accentSolidHover: "#9D5269",
    accentText: "#5F3A1E",
    ambientSecondary: "#F0BA96",
    focusRing: "#5F3A1E",
    auraGlow: "rgba(240, 186, 150, 0.32)",
  },
  low: {
    phase: "low",
    background: "#F8F0F4",
    backgroundSubtle: "#C49EB5",
    surface: "#FFFFFF",
    surfaceSoft: "#FCF6F8",
    border: "#C49EB5",
    accent: "#C49EB5",
    accentInk: "#4A2C3E",
    accentSoft: "#C49EB5",
    accentSolid: "#A85D72",
    accentSolidHover: "#9D5269",
    accentText: "#4A2C3E",
    ambientSecondary: "#C49EB5",
    focusRing: "#4A2C3E",
    auraGlow: "rgba(196, 158, 181, 0.32)",
  },
  depleted: {
    phase: "depleted",
    background: "#F3F2F6",
    backgroundSubtle: "#B7B2C2",
    surface: "#FFFFFF",
    surfaceSoft: "#FAF7F5",
    border: "#B7B2C2",
    accent: "#B7B2C2",
    accentInk: "#38343F",
    accentSoft: "#B7B2C2",
    accentSolid: "#A85D72",
    accentSolidHover: "#9D5269",
    accentText: "#38343F",
    ambientSecondary: "#B7B2C2",
    focusRing: "#38343F",
    auraGlow: "rgba(183, 178, 194, 0.32)",
  },
  recovering: {
    phase: "recovering",
    background: "#F4F0FC",
    backgroundSubtle: "#B9A3E3",
    surface: "#FFFFFF",
    surfaceSoft: "#F4FAF6",
    border: "#CBB8EE",
    accent: "#CBB8EE",
    accentInk: "#3E2F66",
    accentSoft: "#B9A3E3",
    accentSolid: "#A85D72",
    accentSolidHover: "#9D5269",
    accentText: "#3E2F66",
    ambientSecondary: "#B9A3E3",
    focusRing: "#3E2F66",
    auraGlow: "rgba(185, 163, 227, 0.32)",
  },
  mixed: {
    phase: "mixed",
    background: "#FDF3EC",
    backgroundSubtle: "#F0BA96",
    surface: "#FFFFFF",
    surfaceSoft: "#FEF7F5",
    border: "#F5CDB0",
    accent: "#F5CDB0",
    accentInk: "#5F3A1E",
    accentSoft: "#F0BA96",
    accentSolid: "#A85D72",
    accentSolidHover: "#9D5269",
    accentText: "#5F3A1E",
    ambientSecondary: "#F0BA96",
    focusRing: "#5F3A1E",
    auraGlow: "rgba(240, 186, 150, 0.32)",
  },
  insufficient_data: {
    phase: "insufficient_data",
    background: "#F3F2F6",
    backgroundSubtle: "#B7B2C2",
    surface: "#FFFFFF",
    surfaceSoft: "#FCF8F6",
    border: "#B7B2C2",
    accent: "#B7B2C2",
    accentInk: "#38343F",
    accentSoft: "#B7B2C2",
    accentSolid: "#A85D72",
    accentSolidHover: "#9D5269",
    accentText: "#38343F",
    ambientSecondary: "#B7B2C2",
    focusRing: "#38343F",
    auraGlow: "rgba(183, 178, 194, 0.32)",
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

/** Seis estados visuais do desenho global: humor+energia → frequência/combinação → cor do app inteiro, sempre com palavra. */
export const SIX_VISUAL_STATES = [
  { id: "frequencia-alta", label: "Frequência alta", phase: "elevated", color: "#D8A7B8" },
  { id: "fluindo", label: "Fluindo", phase: "flowing", color: "#C9B8E8" },
  { id: "equilibrio", label: "Equilíbrio", phase: "stable", color: "#D8B7C8" },
  { id: "agitacao", label: "Agitação", phase: "mixed", color: "#D98C7A" },
  { id: "calma-cansada", label: "Calma cansada", phase: "low", color: "#C48BA0" },
  { id: "letargia", label: "Letargia", phase: "depleted", color: "#A89A94" },
] as const;
export type SixVisualState = (typeof SIX_VISUAL_STATES)[number];

export function resolveSixVisualState(humor: number, energia: number): SixVisualState {
  const frequency = (humor + energia) / 2;
  if (humor <= 4.5 && energia >= 6.5) return SIX_VISUAL_STATES[3];
  if (humor <= 3.5 && energia <= 3.5) return SIX_VISUAL_STATES[5];
  if (frequency >= 8) return SIX_VISUAL_STATES[0];
  if (frequency >= 7) return SIX_VISUAL_STATES[1];
  if (frequency >= 5.5) return SIX_VISUAL_STATES[2];
  return SIX_VISUAL_STATES[4];
}
