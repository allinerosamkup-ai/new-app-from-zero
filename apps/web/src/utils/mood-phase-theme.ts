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
    background: "#EFF9F1",
    backgroundSubtle: "#D8F0DF",
    surface: "#FFFFFF",
    surfaceSoft: "#F2FBF4",
    border: "#A9D6B6",
    accent: "#5FA87C",
    accentInk: "#123324",
    accentSoft: "#D8F0DF",
    accentSolid: "#3D674D",
    accentSolidHover: "#2F513C",
    accentText: "#2F5D43",
    ambientSecondary: "#A8DFC0",
    focusRing: "#3D674D",
    auraGlow: "rgba(95, 168, 124, 0.38)",
  },
  flowing: {
    phase: "flowing",
    background: "#F2F8F0",
    backgroundSubtle: "#DDEEDD",
    surface: "#FFFFFF",
    surfaceSoft: "#F5FAF3",
    border: "#B3D2B0",
    accent: "#7BA889",
    accentInk: "#1D2B20",
    accentSoft: "#DDEEDD",
    accentSolid: "#3D674D",
    accentSolidHover: "#2F513C",
    accentText: "#3A5F47",
    ambientSecondary: "#FFD9DE",
    focusRing: "#46634F",
    auraGlow: "rgba(123, 168, 137, 0.32)",
  },
  stable: {
    phase: "stable",
    background: "#FEF8F6",
    backgroundSubtle: "#EAF2E9",
    surface: "#FFFFFF",
    surfaceSoft: "#FBF6F2",
    border: "#C9DCC9",
    accent: "#88B696",
    accentInk: "#1D1B1A",
    accentSoft: "#D8F0DF",
    accentSolid: "#3D674D",
    accentSolidHover: "#2F513C",
    accentText: "#3D674D",
    ambientSecondary: "#FFD9DE",
    focusRing: "#3D674D",
    auraGlow: "rgba(136, 182, 150, 0.28)",
  },
  falling: {
    phase: "falling",
    background: "#FDF6F2",
    backgroundSubtle: "#F9E4DC",
    surface: "#FFFFFF",
    surfaceSoft: "#FEF8F6",
    border: "#EBCFC4",
    accent: "#D9A08F",
    accentInk: "#33241F",
    accentSoft: "#F9E4DC",
    accentSolid: "#3D674D",
    accentSolidHover: "#2F513C",
    accentText: "#7D5546",
    ambientSecondary: "#FFD9DE",
    focusRing: "#46634F",
    auraGlow: "rgba(196, 139, 160, 0.30)",
  },
  low: {
    phase: "low",
    background: "#FBF4F6",
    backgroundSubtle: "#F3DFE6",
    surface: "#FFFFFF",
    surfaceSoft: "#FCF6F8",
    border: "#E3C4D0",
    accent: "#C48BA0",
    accentInk: "#2E1F26",
    accentSoft: "#F6E3EA",
    accentSolid: "#3D674D",
    accentSolidHover: "#2F513C",
    accentText: "#7D4459",
    ambientSecondary: "#D8F0DF",
    focusRing: "#46634F",
    auraGlow: "rgba(196, 139, 160, 0.30)",
  },
  depleted: {
    phase: "depleted",
    background: "#F7F4F3",
    backgroundSubtle: "#E9E2DF",
    surface: "#FFFFFF",
    surfaceSoft: "#FAF7F5",
    border: "#D8CCC7",
    accent: "#A89A94",
    accentInk: "#2A2320",
    accentSoft: "#EFE8E5",
    accentSolid: "#3D674D",
    accentSolidHover: "#2F513C",
    accentText: "#5F524C",
    ambientSecondary: "#FFD9DE",
    focusRing: "#46634F",
    auraGlow: "rgba(168, 154, 148, 0.26)",
  },
  recovering: {
    phase: "recovering",
    background: "#F0F8F4",
    backgroundSubtle: "#DCEFE4",
    surface: "#FFFFFF",
    surfaceSoft: "#F4FAF6",
    border: "#B7DCC6",
    accent: "#7FB69A",
    accentInk: "#1C2B22",
    accentSoft: "#DCEFE4",
    accentSolid: "#3D674D",
    accentSolidHover: "#2F513C",
    accentText: "#39604A",
    ambientSecondary: "#FFD9DE",
    focusRing: "#46634F",
    auraGlow: "rgba(127, 182, 154, 0.32)",
  },
  mixed: {
    phase: "mixed",
    background: "#FDF2F0",
    backgroundSubtle: "#F9DEDA",
    surface: "#FFFFFF",
    surfaceSoft: "#FEF7F5",
    border: "#EFC4BC",
    accent: "#D98C7A",
    accentInk: "#38231E",
    accentSoft: "#F9DEDA",
    accentSolid: "#3D674D",
    accentSolidHover: "#2F513C",
    accentText: "#8A4A3A",
    ambientSecondary: "#FFD9DE",
    focusRing: "#46634F",
    auraGlow: "rgba(217, 140, 122, 0.32)",
  },
  insufficient_data: {
    phase: "insufficient_data",
    background: "#FEF8F6",
    backgroundSubtle: "#F2EDE9",
    surface: "#FFFFFF",
    surfaceSoft: "#FCF8F6",
    border: "#E0D5CF",
    accent: "#B4A49C",
    accentInk: "#2A2320",
    accentSoft: "#F0E9E5",
    accentSolid: "#3D674D",
    accentSolidHover: "#2F513C",
    accentText: "#63564F",
    ambientSecondary: "#D8F0DF",
    focusRing: "#46634F",
    auraGlow: "rgba(180, 164, 156, 0.24)",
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
  { id: "frequencia-alta", label: "Frequência alta", phase: "elevated", color: "#5FA87C" },
  { id: "fluindo", label: "Fluindo", phase: "flowing", color: "#7BA889" },
  { id: "equilibrio", label: "Equilíbrio", phase: "stable", color: "#88B696" },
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
