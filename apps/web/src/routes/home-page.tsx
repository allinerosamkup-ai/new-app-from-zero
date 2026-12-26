// Home Page v5 — leitura diária, check-ins, objetivos e padrões
import "../styles/stitch-hoje.css";
import { DailyPrioritiesCards } from "../components/DailyPrioritiesCards";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { useTranslation } from "react-i18next";
import { usePullToRefresh } from "../hooks/usePullToRefresh";
import { useNavigate } from "react-router-dom";
import { useAuraStore } from "../features/aura/store";
import { usePushNotifications } from "../hooks/usePushNotifications";
import { supabase } from "../lib/supabase";
import { api, setAdaptiveSnapshot } from "../lib/api";
import { trackProductEvent } from "../lib/track";
import { tryParseAiSuggestion } from "../lib/ai";
import { AiriaLogoBg } from "../components/AuraIcon";
import { AuraButtonV2 } from "../components/editorial/AuraButtonV2";
import { PhaseLegendSheet } from "../components/PhaseLegendSheet";
import { JornadaHomeCard } from "../components/JornadaHomeCard";
import { ProgressStrip } from "../components/ProgressStrip";
import { aggregateCheckinsByDay, computeDailyPhaseMap, computeMoodCycle, forecastEnergy7d, forecastMood7d, getPhaseColor, getStabilityLabel, phaseFromMoodValue, PHASE_CONFIG, type MoodPhase } from "../utils/mood-cycle-engine";
import { Card, SectionTitle, Stat } from "../components/ui/card";
import { computeDaysSinceLastCheckin, REENTRY_GAP_DAYS } from "./checkin-page.helpers";
import {
  computeFirstInsight,
  resolveHomeDensity,
  shouldOfferWeeklySummary,
  weekKeyOf,
  type FirstInsight,
} from "./phase-ux.helpers";
import { computeMenstrualPhase } from "../utils/menstrual-phase";
import { getClientDayContext, getLocalDateKey, normalizeDateKey } from "../utils/day-context";
import { resolveIntlLocale, useLocalizedCopy } from "../i18n";
import { buildGoalSuggestionRouteState } from "../utils/goal-suggestion-routing";
import { createNativeTodayWidgetPayload, postNativeWidgetSync } from "../utils/native-shell";
import { dismissProactiveNudgeForToday } from "../utils/proactive-nudge-dismissal";
import {
  type HomeAiMsg,
  buildHomeAiRequestKey,
  buildQuarterHourRefreshBucket,
  deriveHomePrimaryAction,
  extractBlockedHomeAutonomyTitles,
  extractHomeRepeatContext,
  isHomeAutonomyTitleBlocked,
  readHomeAutonomyFeedback,
  rememberHomeAutonomyActionFeedback,
  homeChartEmptyCopy,
  homeDisplayName,
  homeRhythmHistoryWindow,
  homeRhythmWindowCopy,
  homeCanonicalObservationIsToday,
  summarizeHomeChartValues,
} from "./home-page.helpers";
import { sendAiriaDecisionFeedback, useAiriaReading } from "../lib/airia-reading";
import { SafetyProtocolCard } from "../components/aura/SafetyProtocolCard";
import { motion } from "framer-motion";
import {
  MessageSquareText,
  Activity,
  Target,
  TrendingUp,
  Wind,
  Sparkles,
  Pencil,
  Check,
} from "lucide-react";
import { getActivationState } from "../features/aura/activation";
import { NotificationPromptBanner } from "../components/NotificationPromptBanner";
import { PresenceCard } from "../components/PresenceCard";
import { AdaptiveDayLine } from "../components/airia/AdaptiveDayLine";
import { StateReportCard } from "../components/airia/StateReportCard";
import { PresenceAnchorSheet } from "../components/airia/PresenceAnchorSheet";
import { FirstDayTour } from "../components/airia/FirstDayTour";
import {
  computePresenceFlowReading,
  extractPresenceState,
  getFlowSessions,
  getSavedDailyIntention,
  markFirstDayTourSeen,
  saveDailyIntentionLocal,
  shouldShowFirstDayTour,
} from "../features/aura/presence-flow";
import { tapHaptic } from "../utils/haptics";
// import { ReferralCard } from "../components/ReferralCard"; // reserved for referral section
import "../styles/aura.css";
import "../styles/editorial.css";

const STATE_CONFIG = {
  stable:  { emoji: "💚", label: "Estável",   color: "var(--accent-sage)",    bg: "rgba(180,185,169,.10)" },
  rising:  { emoji: "📈", label: "Subindo",   color: "var(--accent-sky)",    bg: "rgba(176,180,196,.10)"  },
  falling: { emoji: "📉", label: "Caindo",    color: "var(--accent-peach)", bg: "rgba(197,165,147,.10)" },
  alert:   { emoji: "⚠️", label: "Atenção",   color: "#A17D6C",          bg: "rgba(161,125,108,.08)"  },
} as const;

type ImportantAlert = {
  key: string;
  title: string;
  description: string;
  context?: string;
  tone: "info" | "warning" | "critical";
  actionLabel?: string;
  actionPath?: string;
};

type ChartPoint = {
  x: number;
  humorY: number | null;
  energiaY: number | null;
  label: string;
  phase?: MoodPhase;
  isHighlight?: boolean;
};

type HomeChartMode = "week" | "monthly" | "day" | "forecast";

const EMPTY_HOME_TASK_TITLES: string[] = [];

function polishHomeMicroAction(value: string): string {
  const trimmed = value.trim().replace(/\s+/g, " ");
  const withoutFinalPeriod = trimmed.replace(/[.。]+$/, "");
  const emojiMatch = withoutFinalPeriod.match(/^(\p{Extended_Pictographic}(?:\uFE0F)?\s*)/u);
  const emoji = emojiMatch?.[1] ?? "";
  const text = emoji ? withoutFinalPeriod.slice(emoji.length).trim() : withoutFinalPeriod;
  const normalized = text
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase();

  if (/enxagu(e|ar).+maos.+20s|maos.+20s/.test(normalized)) {
    return `${emoji || "🧼"} Lave bem as mãos por 20 segundos.`;
  }

  if (/som baixo/.test(normalized) && /(sem alternar|sem aumentar|continue)/.test(normalized)) {
    return `${emoji || "🕯️"} Escute um som baixo por 15 minutos sem aumentar o volume.`;
  }

  return `${emoji}${text}${text.endsWith(".") ? "" : "."}`.trim();
}

function polishHomeActionTitle(value: string): string {
  const trimmed = value.trim().replace(/\s+/g, " ");

  // Remove ponto final — títulos de ação não precisam de pontuação terminal
  const withoutPeriod = trimmed.replace(/[.。]+$/, "");

  // Capitaliza primeira letra
  const capitalized = withoutPeriod.charAt(0).toUpperCase() + withoutPeriod.slice(1);

  // Detecta verbos em 3ª pessoa do presente no início da frase
  // (padrão indesejado: "fecha uma caixa por 20 min" → corrige para "Feche uma caixa por 20 min")
  const normalized = capitalized
    .normalize("NFD")
    .replace(/[̀-ͯ]/g, "")
    .toLowerCase();

  const imperativoMap: Record<string, string> = {
    fecha: "Feche", abre: "Abra", envia: "Envie", responde: "Responda",
    faz: "Faça", termina: "Termine", conclui: "Conclua", inicia: "Inicie",
    comeca: "Comece", revisa: "Revise", define: "Defina", liga: "Ligue",
    manda: "Mande", separa: "Separe", verifica: "Confira",
    passa: "Passe", retoma: "Retome", avanca: "Avance", bloqueia: "Bloqueie",
    deleta: "Delete", cancela: "Cancele", agenda: "Agende", organiza: "Organize",
    registra: "Registre", escreve: "Escreva", resolve: "Resolva", testa: "Teste",
  };

  const firstWord = normalized.split(" ")[0];
  const imperative = imperativoMap[firstWord];
  if (imperative) {
    const rest = capitalized.slice(firstWord.length);
    const result = imperative + rest;
    // “Anotar/Anote a primeira ação para…” é o rastro do bug do split — não é
    // ação de verdade. Se o título inteiro só instrui a pessoa a anotar algo,
    // transformamos em um passo de descoberta centrado na meta.
    const stripped = result
      .replace(/^(Anote|Anotar) a (primeira )?ação para /i, "")
      .replace(/^(Anote|Anotar) (o|a|os|as) (próximo|proxima|primeira|primeiro)/i, "")
      .trim();
    if (/^(Anote|Anotar)\b/i.test(result) && stripped) {
      return `Definir por onde começar ${stripped.toLowerCase()}`;
    }
    return result;
  }

  return capitalized;
}

function normalizeHomeAiMessage(payload: unknown): HomeAiMsg | null {
  if (!payload || typeof payload !== "object") return null;
  const source = payload as Partial<HomeAiMsg> & { proactive?: unknown };
  const motivacional = typeof source.motivacional === "string" ? source.motivacional.trim() : "";
  const autocuidado = Array.isArray(source.autocuidado)
    ? source.autocuidado.filter((item): item is string => typeof item === "string").map(polishHomeMicroAction).filter(Boolean).slice(0, 3)
    : [];

  if (!motivacional && autocuidado.length === 0) return null;

  const proactiveRaw = source.proactive && typeof source.proactive === "object"
    ? source.proactive as { emoji?: unknown; title?: unknown; desc?: unknown; actionPath?: unknown }
    : null;

  return {
    motivacional: motivacional || "Hoje vale escolher uma única ação concreta e começar por ela.",
    autocuidado: autocuidado.length > 0 ? autocuidado : ["🌿 Respire por 1 minuto e alongue os ombros."],
    proactive: {
      emoji: typeof proactiveRaw?.emoji === "string" ? proactiveRaw.emoji : "🎯",
      title: typeof proactiveRaw?.title === "string" ? polishHomeActionTitle(proactiveRaw.title) : "Ação rápida",
      desc: typeof proactiveRaw?.desc === "string" ? proactiveRaw.desc : "Escolha um próximo passo simples para agora.",
      actionPath: typeof proactiveRaw?.actionPath === "string" ? proactiveRaw.actionPath : null,
    },
  };
}


const IMPORTANT_ALERT_CONFIG: Record<ImportantAlert["tone"], { accent: string; bg: string; border: string; emoji: string }> = {
  info: {
    accent: "var(--accent-sky)",
    bg: "rgba(176,180,196,.08)",
    border: "rgba(176,180,196,.22)",
    emoji: "ℹ️",
  },
  warning: {
    accent: "var(--accent-peach)",
    bg: "rgba(197,165,147,.08)",
    border: "rgba(197,165,147,.26)",
    emoji: "⚠️",
  },
  critical: {
    accent: "#A17D6C",
    bg: "rgba(161,125,108,.10)",
    border: "rgba(161,125,108,.28)",
    emoji: "🚨",
  },
};





function valueToChartY(value: number | undefined) {
  const numeric = Number(value);
  if (!Number.isFinite(numeric)) return null;
  const Y_TOP = 12;
  const Y_BOTTOM = 63;
  const Y_RANGE = Y_BOTTOM - Y_TOP;
  return Y_BOTTOM - ((numeric - 1) / 9) * Y_RANGE;
}

function getMoodFaceEmoji(value: number): string {
  if (value >= 7) return "😊";
  if (value < 4.5) return "😔";
  return "😐";
}

function parseDateKey(dateKey: string): Date {
  return new Date(`${dateKey}T12:00:00`);
}

function shiftDateKey(dateKey: string, days: number): string {
  const date = parseDateKey(dateKey);
  date.setDate(date.getDate() + days);
  return getLocalDateKey(date);
}

function getCheckinMoment(entry: { recordedAt?: string; checkinSlot?: string }) {
  if (entry.recordedAt) {
    const stamp = new Date(entry.recordedAt).getTime();
    if (!Number.isNaN(stamp)) return stamp;
  }
  if (entry.checkinSlot?.startsWith("morning")) return 0;
  if (entry.checkinSlot?.startsWith("midday")) return 1;
  if (entry.checkinSlot?.startsWith("evening")) return 2;
  return 99;
}

function formatCheckinMomentLabel(
  entry: { recordedAt?: string; checkinSlot?: string },
  locale: string,
  labels: { morning: string; afternoon: string; evening: string; now: string },
) {
  if (entry.recordedAt) {
    const stamp = new Date(entry.recordedAt);
    if (!Number.isNaN(stamp.getTime())) {
      return stamp.toLocaleTimeString(locale, { hour: "2-digit", minute: "2-digit" });
    }
  }

  if (entry.checkinSlot?.startsWith("morning")) return labels.morning;
  if (entry.checkinSlot?.startsWith("midday")) return labels.afternoon;
  if (entry.checkinSlot?.startsWith("evening")) return labels.evening;
  return labels.now;
}

// ── Helpers de tempo ──────────────────────────────────────

function formatStabilityStatus(score: number) {
  return `Estabilidade ${getStabilityLabel(score)} · ${score}/100`;
}


const moodMap: Record<string, { emoji: string; label: string; description: string; tip: string; chipLabel: string }> = {
  equilibrada: {
    emoji: "😌",
    label: "Em Equilíbrio",
    description: "Ritmo tranquilo e constante. Boa base para tarefas do dia.",
    tip: "Comece com tarefas leves e vá aumentando o ritmo gradualmente.",
    chipLabel: "Em equilíbrio",
  },
  focada: {
    emoji: "✨",
    label: "Energia Radiante",
    description: "Humor e energia em equilíbrio. Clareza mental acima da média.",
    tip: "Aproveite o pico para suas tarefas mais importantes antes das 14h.",
    chipLabel: "Focada",
  },
  tensa: {
    emoji: "😰",
    label: "Dia Tenso",
    description: "Tensão elevada detectada. Preste atenção ao seu ritmo.",
    tip: "Faça pausas curtas e evite decisões importantes agora.",
    chipLabel: "Tensa",
  },
  cansada: {
    emoji: "😴",
    label: "Dia Cansativo",
    description: "Energia baixa hoje. Respeite seu ritmo.",
    tip: "Se possível, reserve 20 min de descanso antes da próxima ação.",
    chipLabel: "Cansada",
  },
  sensivel: {
    emoji: "🌸",
    label: "Dia Sensível",
    description: "Energia pede cuidado extra. Sensibilidade elevada hoje.",
    tip: "Priorize autocuidado e evite decisões importantes agora.",
    chipLabel: "Delicado",
  },
  sobrecarregada: {
    emoji: "😤",
    label: "Dia Difícil",
    description: "Indicadores pedem descanso. Sobrecarga detectada.",
    tip: "Cancele o que puder e reserve espaço para recuperação.",
    chipLabel: "Intenso",
  },
};

// Ritmo de respiração do hero por fase (design emocional P1).
// Fases altas respiram mais vivas; baixas e turbulência, mais lentas —
// a Aura co-regula, não acompanha a aceleração.

export function HomePage() {
  const { t, i18n } = useTranslation();
  const l = useLocalizedCopy();
  const { state, refreshData, setProactiveNudge, hydrated, checkinSyncUnavailable } = useAuraStore();
  const { reading: canonicalReading, reload: reloadCanonicalReading } = useAiriaReading();
  const [canonicalFeedbackPending, setCanonicalFeedbackPending] = useState(false);
  const [phaseLegendOpen, setPhaseLegendOpen] = useState(false);
  const handlePullRefresh = useCallback(() => refreshData(), [refreshData]);
  const { containerRef, pullDistance, isRefreshing, isReady } = usePullToRefresh(handlePullRefresh);

  // Push notifications — get userId from supabase session
  const [pushUserId, setPushUserId] = useState<string | null>(null);
  const [hasLocalJournalEntry, setHasLocalJournalEntry] = useState(false);
  useEffect(() => {
    supabase.auth.getSession().then(({ data: { session } }) => {
      setPushUserId(session?.user?.id ?? null);
    });
  }, []);
  usePushNotifications(pushUserId);

  useEffect(() => {
    setHasLocalJournalEntry(window.localStorage.getItem("airia.journal.hasEntry") === "true");
  }, []);

  // Força re-render quando o relatório semanal é dispensado
  const [weeklyReportDismissed, setWeeklyReportDismissed] = useState(false);
  useEffect(() => {
    const handler = () => setWeeklyReportDismissed(prev => !prev);
    window.addEventListener("airia-weekly-dismissed", handler);
    return () => window.removeEventListener("airia-weekly-dismissed", handler);
  }, []);

  // Refresh on mount to pick up any check-ins done since the app loaded
  useEffect(() => { refreshData(); }, []);  
  const homeOpenedRef = useRef(false);
  const navigate = useNavigate();
  const [addedActionTitles, setAddedActionTitles] = useState<Set<string>>(new Set());
  const [skippedActionTitles, setSkippedActionTitles] = useState<Set<string>>(new Set());
  const [homeChartMode, setHomeChartMode] = useState<HomeChartMode>("week");
  const [dayDetailsOpen, setDayDetailsOpen] = useState(false);
  const [showMoreHome, setShowMoreHome] = useState(false);
  // Gráfico tátil (design emocional P3): dedo/cursor sobre o gráfico acende o ponto.
  const [chartFocusIdx, setChartFocusIdx] = useState<number | null>(null);
  useEffect(() => { setChartFocusIdx(null); }, [homeChartMode]);

  // Estado presente, respiração, intenção do dia e tour animado só no 1º dia
  const [anchorOpen, setAnchorOpen] = useState(false);
  const [editingIntention, setEditingIntention] = useState(false);
  const [dailyIntention, setDailyIntention] = useState("");
  const [intentionDraft, setIntentionDraft] = useState("");
  const [tourOpen, setTourOpen] = useState(false);

  // Relógio e Contexto de Tempo (necessários para IDs e filtros)
  const [clockTime, setClockTime] = useState(() => new Date());
  const dayContext = useMemo(
    () => getClientDayContext(clockTime, resolveIntlLocale(i18n.language)),
    [
      clockTime.getFullYear(),
      clockTime.getMonth(),
      clockTime.getDate(),
      clockTime.getHours(),
      clockTime.getMinutes(),
      i18n.language,
    ],
  );
  const refreshBucket = useMemo(
    () => buildQuarterHourRefreshBucket(clockTime),
    [
      clockTime.getFullYear(),
      clockTime.getMonth(),
      clockTime.getDate(),
      clockTime.getHours(),
      clockTime.getMinutes(),
    ],
  );


  const rawMood = moodMap[state.mood] ?? moodMap.equilibrada;
  const moodLabelsEn: Record<string, string> = {
    equilibrada: "Balanced", focada: "Focused", tensa: "Tense", cansada: "Tired", sensivel: "Sensitive", sobrecarregada: "Overloaded",
  };
  const mood = { ...rawMood, label: l(rawMood.label, moodLabelsEn[state.mood] ?? "Balanced") };
  const activationState = useMemo(
    () => getActivationState(state, { hasLocalJournalEntry }),
    [hasLocalJournalEntry, state],
  );
  const showActivationHome = activationState.isNewUser && activationState.activationLevel !== "active";
  const aggregatedCheckinHistory = useMemo(
    () => aggregateCheckinsByDay(state.checkinHistory || []),
    [state.checkinHistory]
  );
  const firstCheckinPending = (state.checkinHistory || []).length === 0;
  const firstActiveGoal = useMemo(
    () => (state.goals || []).find((goal) => goal.completedPct < 100) ?? null,
    [state.goals],
  );
  const isFirstRecordedCheckin = (state.checkinHistory || []).length === 1;

  useEffect(() => {
    setDailyIntention(getSavedDailyIntention(dayContext.localDate, state.checkinHistory || []));
  }, [dayContext.localDate, state.checkinHistory]);

  useEffect(() => {
    const key = pushUserId || state.email || null;
    if (shouldShowFirstDayTour({ userKey: key, accountCreatedAt: state.accountCreatedAt })) {
      const timer = window.setTimeout(() => setTourOpen(true), 420);
      return () => window.clearTimeout(timer);
    }
  }, [pushUserId, state.email, state.accountCreatedAt]);

  const latestRecordedCheckin = useMemo(
    () => (state.checkinHistory || [])[0] ?? null,
    [state.checkinHistory],
  );
  const recentFlowRating = useMemo(() => {
    const sessions = getFlowSessions();
    const todayMatch = sessions.find((s) => s.date === dayContext.localDate);
    return todayMatch?.rating ?? null;
  }, [dayContext.localDate, state.goals]);
  const presenceFlowReading = useMemo(
    () => computePresenceFlowReading({
      humor: latestRecordedCheckin?.humor ?? null,
      energia: latestRecordedCheckin?.energia ?? null,
      presenceState: extractPresenceState(latestRecordedCheckin),
      recentFlowRating,
    }),
    [latestRecordedCheckin, recentFlowRating],
  );

  // ── Relatório semanal (domingo) ──────────────────────────
  const weeklyReport = useMemo(() => {
    const today = new Date();
    const weekday = today.getDay(); // 0 = domingo
    // Mostrar domingo (0) e segunda (1) até meio-dia
    const showOnMonday = weekday === 1 && today.getHours() < 13;
    if (weekday !== 0 && !showOnMonday) return null;

    const history = state.checkinHistory || [];
    const sevenDaysAgo = Date.now() - 7 * 86_400_000;
    const weekEntries = history.filter(h => {
      const ts = h.recordedAt ? new Date(h.recordedAt).getTime() : new Date(`${h.date}T12:00`).getTime();
      return ts >= sevenDaysAgo;
    });
    if (weekEntries.length < 3) return null;

    // Gerar chave da semana para dismissal
    const yr = today.getFullYear();
    const weekNum = Math.ceil((Math.floor((today.getTime() - new Date(yr, 0, 1).getTime()) / 86_400_000) + new Date(yr, 0, 1).getDay() + 1) / 7);
    const weekKey = `${yr}-W${weekNum}`;
    const dismissed = localStorage.getItem(`airia_weekly_report_dismissed_${weekKey}`) === "1";
    if (dismissed) return null;

    const avgMood = weekEntries.reduce((s, h) => s + h.humor, 0) / weekEntries.length;
    const avgEnergy = weekEntries.reduce((s, h) => s + h.energia, 0) / weekEntries.length;
    const sleepEntries = weekEntries.filter((checkin) => (checkin.sleepHours ?? 0) > 0);
    const avgSleep = sleepEntries.length > 0
      ? sleepEntries.reduce((sum, checkin) => sum + (checkin.sleepHours ?? 0), 0) / sleepEntries.length
      : null;

    // Fase dominante
    const phaseCounts: Record<string, number> = {};
    weekEntries.forEach(h => {
      const phase = h.cyclePhase;
      if (phase) phaseCounts[phase] = (phaseCounts[phase] ?? 0) + 1;
    });
    const dominantPhase = Object.entries(phaseCounts).sort(([,a],[,b]) => b-a)[0]?.[0] ?? null;

    // Fator mais frequente
    const factorCounts: Record<string, number> = {};
    weekEntries.forEach(h => {
      (h.factors ?? []).forEach((factor) => {
        factorCounts[factor] = (factorCounts[factor] ?? 0) + 1;
      });
    });
    const topFactor = Object.entries(factorCounts).sort(([,a],[,b]) => b-a)[0]?.[0] ?? null;

    // Tendência: comparar primeira metade vs segunda metade da semana
    const half = Math.floor(weekEntries.length / 2);
    const sorted = [...weekEntries].sort((a,b) => a.date.localeCompare(b.date));
    const firstHalfAvg = sorted.slice(0, half).reduce((s,h) => s+h.humor, 0) / Math.max(half, 1);
    const secondHalfAvg = sorted.slice(half).reduce((s,h) => s+h.humor, 0) / Math.max(sorted.length - half, 1);
    const moodTrend: "up" | "down" | "stable" =
      secondHalfAvg - firstHalfAvg > 0.5 ? "up" :
      firstHalfAvg - secondHalfAvg > 0.5 ? "down" : "stable";

    return { weekKey, avgMood, avgEnergy, avgSleep, dominantPhase, topFactor, moodTrend, count: weekEntries.length };
   
  }, [state.checkinHistory, weeklyReportDismissed]);

  // ── Motor de Ciclagem de Humor ────────────────────────────
  const cycleReport = useMemo(
    () => computeMoodCycle(aggregatedCheckinHistory),
    [aggregatedCheckinHistory]
  );
  // Ciclo menstrual — modulador secundário, nunca foco principal
  const menstrualReport = useMemo(
    () => computeMenstrualPhase({
      cycleStart: state.cycleStart,
      cycleLength: state.cycleLength,
      lutealLength: state.lutealLength,
    }),
    [state.cycleStart, state.cycleLength, state.lutealLength],
  );
  const moodCycleContextForAi = useMemo(() => {
    const parts = [cycleReport.aiContext];
    if (menstrualReport?.aiContext) parts.push(menstrualReport.aiContext);
    return parts.filter(Boolean).join(" · ");
  }, [cycleReport.aiContext, menstrualReport?.aiContext]);
  const daysSinceLastCheckin = useMemo(
    () => computeDaysSinceLastCheckin(aggregatedCheckinHistory, dayContext.localDate),
    [aggregatedCheckinHistory, dayContext.localDate],
  );
  const isCheckinReentry = (daysSinceLastCheckin ?? 0) >= REENTRY_GAP_DAYS;
  const phaseColor = getPhaseColor(cycleReport.phase);
  const currentPhaseLabel = t(`phases.${cycleReport.phase}.label`, cycleReport.phaseLabel);
  const moodForecast = useMemo(() => forecastMood7d(aggregatedCheckinHistory), [aggregatedCheckinHistory]);
  const energyForecast = useMemo(() => forecastEnergy7d(aggregatedCheckinHistory), [aggregatedCheckinHistory]);

  // Sync adaptive snapshot global — api.ts injeta em todo POST/PATCH/PUT pra Aura calibrar
  useEffect(() => {
    const forecastValues = Array.isArray(moodForecast) ? moodForecast.slice(0, 3) : [];
    const forecastSummary = forecastValues.length > 0
      ? `Mood próximos 3 dias: ${forecastValues.map((v) => (typeof v === "number" ? v.toFixed(1) : "-")).join(", ")}`
      : null;
    setAdaptiveSnapshot({
      phase: cycleReport.phase,
      warningFlags: cycleReport.warningFlags,
      forecast7dSummary: forecastSummary,
    });
  }, [cycleReport.phase, cycleReport.warningFlags, moodForecast]);
  const dailyPhaseMap = useMemo(() => computeDailyPhaseMap(aggregatedCheckinHistory, 400), [aggregatedCheckinHistory]);
  const todayDateKey = useMemo(() => getLocalDateKey(clockTime), [
    clockTime.getFullYear(),
    clockTime.getMonth(),
    clockTime.getDate(),
  ]);
  const monthlyWindow = useMemo(() => {
    const endDate = todayDateKey;
    const startDate = shiftDateKey(endDate, -29);
    return { startDate, endDate };
  }, [todayDateKey]);
  const monthlyWindowDailyHistory = useMemo(
    () => [...aggregatedCheckinHistory]
      .filter((entry) => entry.date >= monthlyWindow.startDate && entry.date <= monthlyWindow.endDate)
      .sort((a, b) => a.date.localeCompare(b.date)),
    [aggregatedCheckinHistory, monthlyWindow.endDate, monthlyWindow.startDate],
  );
  const monthlyHistory = monthlyWindowDailyHistory;
  const monthlyPointPhaseMap = useMemo(() => {
    const out: Record<string, MoodPhase> = {};
    monthlyHistory.forEach((entry) => {
      out[entry.date] = dailyPhaseMap[entry.date] ?? phaseFromMoodValue(entry.humor);
    });
    return out;
  }, [dailyPhaseMap, monthlyHistory]);
  const goalTitles = useMemo(
    () => (state.goals || []).filter((goal) => goal.completedPct < 100).map((goal) => goal.title),
    [state.goals],
  );
  const activeGoalCount = useMemo(
    () => (state.goals || []).filter((goal) => goal.completedPct < 100).length,
    [state.goals],
  );
  const pendingGoalActionCount = useMemo(
    () => (state.goals || [])
      .flatMap((goal) => goal.subtasks || [])
      .filter((action) => !action.done)
      .length,
    [state.goals],
  );

  // ── Gráfico semanal — média diária dos últimos 7 dias ─────────────────────
  const weeklyCheckinData = useMemo<ChartPoint[]>(() => {
    const history = aggregatedCheckinHistory;
    const today = new Date();
    const X_START = 16, X_END = 264;
    const X_STEP = (X_END - X_START) / 6;
    return Array.from({ length: 7 }, (_, i) => {
      const d = new Date(today);
      d.setDate(today.getDate() - (6 - i));
      const dateStr = getLocalDateKey(d);
      const weekdayLabel = d.toLocaleDateString(resolveIntlLocale(i18n.language), { weekday: "short" }).replace(".", "");
      const entry = history.find(h => h.date === dateStr);
      const x = X_START + i * X_STEP;
      if (!entry) return { x, humorY: null, energiaY: null, label: weekdayLabel, isHighlight: i === 6 };
      return {
        x,
        humorY: valueToChartY(entry.humor),
        energiaY: valueToChartY(entry.energia),
        label: weekdayLabel,
        phase: dailyPhaseMap[dateStr] ?? phaseFromMoodValue(entry.humor),
        isHighlight: i === 6,
      };
    });
  }, [aggregatedCheckinHistory, dailyPhaseMap, i18n.language]);

  const todayCheckinData = useMemo<ChartPoint[]>(() => {
    const todayEntries = [...(state.checkinHistory || [])]
      .filter((entry) => normalizeDateKey(entry.date) === dayContext.localDate)
      .sort((a, b) => getCheckinMoment(a) - getCheckinMoment(b));

    if (todayEntries.length === 0) return [];

    const X_START = 40;
    const X_END = 240;
    const step = todayEntries.length > 1 ? (X_END - X_START) / (todayEntries.length - 1) : 0;

    return todayEntries.map((entry, index) => ({
      x: todayEntries.length === 1 ? 140 : X_START + step * index,
      humorY: valueToChartY(entry.humor),
      energiaY: valueToChartY(entry.energia),
      label: formatCheckinMomentLabel(entry, resolveIntlLocale(i18n.language), {
        morning: t("home.momentMorning"),
        afternoon: t("home.momentAfternoon"),
        evening: t("home.momentEvening"),
        now: t("home.momentNow"),
      }),
      phase: cycleReport.phase !== "insufficient_data" ? cycleReport.phase : phaseFromMoodValue(entry.humor),
      isHighlight: index === todayEntries.length - 1,
    }));
  }, [cycleReport.phase, dayContext.localDate, i18n.language, state.checkinHistory, t]);

  // ── 1 ação principal por momento do dia ────────────────────────────────────
  const hasEveningCheckinToday = useMemo(
    () => (state.checkinHistory || []).some(
      (entry) => normalizeDateKey(entry.date) === dayContext.localDate && getCheckinMoment(entry) === 2,
    ),
    [dayContext.localDate, state.checkinHistory],
  );
  const primaryAction = useMemo(
    () => deriveHomePrimaryAction({
      hour: clockTime.getHours(),
      hasCheckinToday: todayCheckinData.length > 0,
      hasEveningCheckinToday,
      isReentry: isCheckinReentry,
      // Chave aplicada aqui, no chamador: deriveHomePrimaryAction e pura e tem
      // suite propria — contamina-la com estado de produto quebraria os testes.
      // Sem Planner não existe "próximo bloco com horário": a Home só conhece
      // objetivo em foco e próximas ações, e nenhum dos dois tem relógio.
      nextTask: null,
      dueHabit: null,
    }),
    [clockTime, hasEveningCheckinToday, isCheckinReentry, todayCheckinData.length],
  );

  // ── UI adaptativa por fase (Onda 3) ─────────────────────────────────────────
  const density = useMemo(() => resolveHomeDensity(cycleReport.phase), [cycleReport.phase]);

  // ── Primeiro ponto: abre o gráfico em Hoje automaticamente ──────────────────
  const firstChartOpenedRef = useRef(false);
  useEffect(() => {
    if (!isFirstRecordedCheckin || firstChartOpenedRef.current) return;
    firstChartOpenedRef.current = true;
    setHomeChartMode("day");
    setDayDetailsOpen(true);
  }, [isFirstRecordedCheckin]);

  // ── Primeiro insight após 7 dias — mostrado uma única vez ───────────────────
  const FIRST_INSIGHT_SEEN_KEY = "airia.firstInsight.seen.v1";
  const [firstInsightDismissed, setFirstInsightDismissed] = useState(false);
  useEffect(() => {
    try { setFirstInsightDismissed(localStorage.getItem(FIRST_INSIGHT_SEEN_KEY) === "1"); } catch { /* ignore */ }
  }, []);
  const firstInsight = useMemo<FirstInsight | null>(
    () => (firstInsightDismissed ? null : computeFirstInsight(aggregatedCheckinHistory, dayContext.localDate)),
    [aggregatedCheckinHistory, dayContext.localDate, firstInsightDismissed],
  );
  function dismissFirstInsight() {
    try { localStorage.setItem(FIRST_INSIGHT_SEEN_KEY, "1"); } catch { /* ignore */ }
    setFirstInsightDismissed(true);
  }

  // ── Resumo semanal automático (domingo à noite / segunda) ───────────────────
  const WEEKLY_SUMMARY_DISMISS_KEY = "airia.weeklySummary.dismissedWeek.v1";
  const weekKey = useMemo(() => weekKeyOf(clockTime), [clockTime]);
  const [weeklySummary, setWeeklySummary] = useState<{ analysis: string; recommendation: string | null } | null>(null);
  const [weeklySummaryDismissed, setWeeklySummaryDismissed] = useState(true);
  useEffect(() => {
    try { setWeeklySummaryDismissed(localStorage.getItem(WEEKLY_SUMMARY_DISMISS_KEY) === weekKey); } catch { /* ignore */ }
  }, [weekKey]);
  const offerWeeklySummary = shouldOfferWeeklySummary(clockTime) && !weeklySummaryDismissed && cycleReport.phase !== "insufficient_data";
  useEffect(() => {
    if (!offerWeeklySummary || weeklySummary) return;
    let cancelled = false;
    (async () => {
      try {
        const res = await api.get("/insights/weekly") as { aiAnalysis?: string; recommendations?: Array<{ text?: string }> };
        if (cancelled) return;
        const analysis = (res?.aiAnalysis ?? "").trim();
        if (!analysis) return;
        setWeeklySummary({ analysis, recommendation: res?.recommendations?.[0]?.text?.trim() || null });
      } catch { /* silencioso: resumo é bônus, não bloqueia a home */ }
    })();
    return () => { cancelled = true; };
  }, [offerWeeklySummary, weeklySummary]);
  function dismissWeeklySummary() {
    try { localStorage.setItem(WEEKLY_SUMMARY_DISMISS_KEY, weekKey); } catch { /* ignore */ }
    setWeeklySummaryDismissed(true);
  }

  function buildSparkPath(points: ChartPoint[], getter: (p: ChartPoint) => number | null): string {
    const valid = points
      .map(p => ({ x: p.x, y: getter(p) }))
      .filter((p): p is { x: number; y: number } => p.y !== null);
    if (valid.length === 0) return "";
    if (valid.length === 1) return `M ${valid[0].x} ${valid[0].y}`;
    let path = `M ${valid[0].x} ${valid[0].y}`;
    for (let i = 1; i < valid.length; i++) {
      const prev = valid[i - 1], curr = valid[i];
      const cp = (curr.x - prev.x) * 0.45;
      path += ` C ${prev.x + cp} ${prev.y} ${curr.x - cp} ${curr.y} ${curr.x} ${curr.y}`;
    }
    return path;
  }

  const activeChartData = homeChartMode === "day" ? todayCheckinData : weeklyCheckinData;
  const hasActiveChartData = activeChartData.some(
    (point) => point.humorY !== null || point.energiaY !== null,
  );
  const homeChartSubtitle = (() => {
    if (homeChartMode === "monthly") return l("Histórico — últimos 30 dias", "History — last 30 days");
    if (homeChartMode === "forecast") return l("Previsão — próximos 7 dias", "Forecast — next 7 days");
    if (homeChartMode === "day") {
      return todayCheckinData.length > 0
        ? l(`${todayCheckinData.length} check-in${todayCheckinData.length > 1 ? "s" : ""} hoje`, `${todayCheckinData.length} check-in${todayCheckinData.length > 1 ? "s" : ""} today`)
        : l("Hoje ainda não há check-ins registrados", "There are no check-ins logged today");
    }
    return t("home.moodEnergyAvg");
  })();

  useEffect(() => {
    const t = setInterval(() => setClockTime(new Date()), 60_000);
    return () => clearInterval(t);
  }, []);

  const [homeAiMsg, setHomeAiMsg] = useState<HomeAiMsg | null>(null);
  const [homeAiLoading, setHomeAiLoading] = useState(true);
  const [autonomyExpanded, setAutonomyExpanded] = useState(true);
  const [dismissedAlerts, setDismissedAlerts] = useState<Set<string>>(new Set());
  const [homeAutonomyFeedbackTick, setHomeAutonomyFeedbackTick] = useState(0);
  const previousHomeAiMsgRef = useRef<HomeAiMsg | null>(null);
  const lastHomeAiRequestKeyRef = useRef<string | null>(null);
  const homeAutonomyBlockedTitles = useMemo(() => {
    const feedback = readHomeAutonomyFeedback();
    return [
      ...extractBlockedHomeAutonomyTitles(feedback),
      ...(state.goals || []).filter((goal) => goal.completedPct >= 100).map((goal) => goal.title),
      ...(state.goals || []).flatMap((goal) => goal.subtasks || []).filter((subgoal) => subgoal.done).map((subgoal) => subgoal.title),
    ].filter(Boolean);
  }, [homeAutonomyFeedbackTick, state.goals]);
  const isHomeAutonomyActionBlocked = useCallback(
    (title: string) => isHomeAutonomyTitleBlocked(title, homeAutonomyBlockedTitles),
    [homeAutonomyBlockedTitles],
  );
  const recordHomeAutonomyFeedback = useCallback(
    (title: string, status: "done" | "dismissed" | "deleted" | "scheduled" | "accepted") => {
      rememberHomeAutonomyActionFeedback(title, status);
      void api.post("/ai/action-feedback", {
        title,
        status,
        surface: "home",
        sourceType: "stability-analysis",
        localDate: dayContext.localDate,
      }).catch(() => undefined);
      setHomeAutonomyFeedbackTick((value) => value + 1);
    },
    [dayContext.localDate],
  );
  const hasCanonicalDecision = Boolean(canonicalReading?.decision);
  const hasProactiveNudge = Boolean(state.proactiveNudge?.action);
  const visibleAutonomyActions = useMemo(
    () => (state.autonomousInsight?.actions ?? []).filter(
      (action) => !skippedActionTitles.has(action.title)
        && !addedActionTitles.has(action.title)
        && !isHomeAutonomyActionBlocked(action.title),
    ),
    [addedActionTitles, isHomeAutonomyActionBlocked, skippedActionTitles, state.autonomousInsight?.actions],
  );
  // A Home pode gerar recomendações de fontes diferentes, mas só uma recebe
  // destaque por vez: leitura canônica > nudge contextual > autonomia > ação
  // de momento. Assim o próximo passo não disputa espaço nem se contradiz.
  // A próxima ação mora no hero (estado → ação → gráfico). O card antigo,
  // mais abaixo, repetiria a mesma decisão e quebraria a hierarquia.
  const showMomentPrimaryAction = false;
  const latestCheckinKey = useMemo(() => {
    const history = state.checkinHistory || [];
    if (history.length === 0) return null;
    const latest = history.reduce<{
      stamp: number;
      key: string;
    } | null>((acc, entry) => {
      const baseStamp = getCheckinMoment(entry);
      const stamp = Number.isFinite(baseStamp) ? baseStamp : 0;
      const key = entry.recordedAt || `${normalizeDateKey(entry.date)}:${entry.checkinSlot || "agora"}`;
      if (!acc || stamp > acc.stamp) return { stamp, key };
      if (stamp === acc.stamp && key > acc.key) return { stamp, key };
      return acc;
    }, null);
    return latest?.key ?? null;
  }, [state.checkinHistory]);
  const latestTodayCheckin = useMemo(() => {
    const todayEntries = [...(state.checkinHistory || [])]
      .filter((entry) => normalizeDateKey(entry.date) === dayContext.localDate)
      .sort((a, b) => getCheckinMoment(a) - getCheckinMoment(b));

    return todayEntries[todayEntries.length - 1] ?? null;
  }, [dayContext.localDate, state.checkinHistory]);
  const homeAiRequestKey = useMemo(
    () =>
      buildHomeAiRequestKey({
        localDate: dayContext.localDate,
        partOfDay: dayContext.partOfDay,
        mood: state.mood,
        taskCount: 0,
        goalTitles,
        pendingTaskTitles: EMPTY_HOME_TASK_TITLES,
        latestCheckinKey,
        refreshBucket,
      }),
    [
      dayContext.localDate,
      dayContext.partOfDay,
      goalTitles,
      latestCheckinKey,
      refreshBucket,
      state.mood,
    ],
  );

  useEffect(() => {
    if (!hydrated) return;

    postNativeWidgetSync(
      createNativeTodayWidgetPayload({
        stateLabel: latestTodayCheckin?.stateLabel,
        stateType: latestTodayCheckin?.stateLabelType ?? latestTodayCheckin?.emotion,
        moodScore: latestTodayCheckin?.humor,
        energyScore: latestTodayCheckin?.energia,
        updatedAt: latestTodayCheckin?.recordedAt ?? new Date().toISOString(),
        planner: [],
      }),
    );
  }, [hydrated, latestTodayCheckin]);

  useEffect(() => {
    if (!hydrated) return;
    if (lastHomeAiRequestKeyRef.current === homeAiRequestKey) return;

    let cancelled = false;
    const previousHomeContext = extractHomeRepeatContext(previousHomeAiMsgRef.current);
    if (!homeAiMsg) {
      setHomeAiLoading(true);
    }

    const timer = setTimeout(async () => {
      try {
        const res = await api.post("/ai/suggest", {
          type: "home-messages",
          context: {
            mood: state.mood,
            moodLabel: mood.label,
            energia: state.energia,
            taskCount: 0,
            pendingTaskTitles: EMPTY_HOME_TASK_TITLES,
            goals: goalTitles,
            hour: dayContext.hour,
            partOfDay: dayContext.partOfDay,
            weekday: dayContext.weekday,
            localDate: dayContext.localDate,
            emotions: latestTodayCheckin?.emotions || [],
            factors: latestTodayCheckin?.factors || [],
            note: latestTodayCheckin?.note || "",
            sleepScore: latestTodayCheckin?.sono ?? null,
            bodyScore: latestTodayCheckin?.fisico ?? null,
            checkinHumor: latestTodayCheckin?.humor ?? null,
            checkinEnergy: latestTodayCheckin?.energia ?? null,
            moodCycleContext: moodCycleContextForAi,
            previousMotivacional: previousHomeContext.previousMotivacional,
            previousAutocuidado: previousHomeContext.previousAutocuidado,
            refreshBucket,
          },
        });
        const suggestion = res && typeof res === 'object' && 'suggestion' in res
          ? (res as { suggestion?: unknown }).suggestion
          : undefined;
        const parsed = tryParseAiSuggestion<unknown>(suggestion);
        const normalizedMessage = normalizeHomeAiMessage(parsed);
        if (!cancelled && normalizedMessage) {
          previousHomeAiMsgRef.current = normalizedMessage;
          lastHomeAiRequestKeyRef.current = homeAiRequestKey;
          setHomeAiMsg(normalizedMessage);
        }
      } catch {
        /* IA indisponível — sem fallback estático */
      } finally {
        if (!cancelled) {
          setHomeAiLoading(false);
        }
      }
    }, 450);
    return () => {
      cancelled = true;
      clearTimeout(timer);
    };
  }, [
    cycleReport.aiContext,
    dayContext.hour,
    dayContext.localDate,
    dayContext.partOfDay,
    dayContext.weekday,
    goalTitles,
    homeAiRequestKey,
    hydrated,
    latestTodayCheckin,
    mood.label,
    refreshBucket,
    state.energia,
    state.mood,
  ]);

  useEffect(() => {
    if (!hydrated || homeOpenedRef.current) return;
    homeOpenedRef.current = true;
    const observedDays = new Set((state.checkinHistory || []).map((entry) => normalizeDateKey(entry.date))).size;
    trackProductEvent("home.opened.v1", "home", {
      hasCheckinToday: (state.checkinHistory || []).some((entry) => normalizeDateKey(entry.date) === getLocalDateKey()),
      evidenceBand: observedDays >= 7 ? "supported" : observedDays >= 3 ? "limited" : "insufficient",
    });
  }, [hydrated, state.checkinHistory]);

  function selectNextStep(destination: "checkin" | "journal" | "goals" | "patterns", sourceCard: "reading" | "empty_state" | "quick_action" | "unknown", path: string) {
    trackProductEvent("home.next_step_selected.v1", "home", { destination, sourceCard });
    navigate(path);
  }

  // Mensagem motivacional — apenas IA
  const motivacionalFinal = homeAiMsg?.motivacional ?? null;
  /**
   * Aceitar uma sugestão da Home = registrar nas Próximas ações.
   *
   * Antes isso abria um modal de data e hora e virava bloco no Planner. Sem
   * Planner, marcar horário para quem está sem combustível só cria um prazo a
   * mais para estourar: a ação entra sem relógio e fica até ser concluída.
   */
  async function acceptHomeAction(action: { title: string; category: string }) {
    // Ações da Home não criam um inbox local. Sem decisão canônica, a pessoa
    // segue para o objetivo que já contém as ações persistidas.
    recordHomeAutonomyFeedback(action.title, "accepted");
    setAddedActionTitles((prev) => new Set([...prev, action.title]));
    trackProductEvent("home.next_step_selected.v1", "home", { destination: "goals", sourceCard: "reading" });
    navigate("/goals", { state: buildGoalSuggestionRouteState(`${action.title} ${action.category}`, state.goals || []) });
  }

  async function acceptCanonicalDecision() {
    const decision = canonicalReading?.decision;
    if (!decision || canonicalFeedbackPending) return;
    setCanonicalFeedbackPending(true);
    await sendAiriaDecisionFeedback(decision.id, "accepted", "home");
    await reloadCanonicalReading();
    setCanonicalFeedbackPending(false);
  }

  const importantAlerts = useMemo(() => {
    const alerts: ImportantAlert[] = [];
    const stagnantGoals = state.goals.filter((goal) => goal.completedPct === 0 && goal.subtasks.length > 0);

    if (stagnantGoals.length > 0) {
      alerts.push({
        key: "stagnant-goals",
        title: stagnantGoals.length === 1
          ? l("Um objetivo está parado", "One goal is stuck")
          : l(`${stagnantGoals.length} objetivos estão parados`, `${stagnantGoals.length} goals are stuck`),
        description:
          stagnantGoals.length === 1
            ? l(
              `"${stagnantGoals[0].title}" ainda não saiu do lugar, mesmo já tendo próximos passos definidos.`,
              `"${stagnantGoals[0].title}" has not moved yet, even though its next steps are already defined.`,
            )
            : l(
              "Há objetivos com próximos passos definidos, mas sem avanço real. Vale reduzir o escopo ou destravar a primeira ação.",
              "Some goals have next steps defined but no real progress. It may be time to shrink the scope or unblock the first action.",
            ),
        context:
          stagnantGoals.length === 1
            ? l(
              "O primeiro passo já está definido. Você pode fazê-lo, ajustá-lo ou deixá-lo para depois.",
              "The first step is already defined. You can do it, adjust it, or leave it for later.",
            )
            : l(
              "Comece por apenas um. O restante pode esperar sem perder seu lugar.",
              "Start with just one. The rest can wait without losing their place.",
            ),
        tone: "warning",
        actionLabel: l("Ver objetivos", "See goals"),
        actionPath: "/goals",
      });
    }

    const moodIsActivelyPositive = ["recovering", "stable", "flowing", "elevated"].includes(cycleReport.phase) || cycleReport.trend7d > 0.4;
    if (!moodIsActivelyPositive && (cycleReport.warningFlags.includes("sustained_low") || cycleReport.warningFlags.includes("rapid_drop") || cycleReport.stabilityScore <= 35)) {
      const sustainedLow = cycleReport.warningFlags.includes("sustained_low");
      const rapidDrop = cycleReport.warningFlags.includes("rapid_drop");
      alerts.push({
        key: "mood-risk",
        title: sustainedLow
          ? l(
            `Seu padrão pessoal entrou em ${currentPhaseLabel.toLowerCase()} há ${cycleReport.daysInPhase} ${cycleReport.daysInPhase !== 1 ? "dias" : "dia"}`,
            `Your personal pattern has been in ${currentPhaseLabel.toLowerCase()} for ${cycleReport.daysInPhase} ${cycleReport.daysInPhase !== 1 ? "days" : "day"}`,
          )
          : rapidDrop
            ? l(
              `Desvio brusco do seu padrão pessoal — fase ${currentPhaseLabel}`,
              `Sharp deviation from your personal pattern — ${currentPhaseLabel} phase`,
            )
            : l(
              `Estabilidade baixa — fase ${currentPhaseLabel}`,
              `Low stability — ${currentPhaseLabel} phase`,
            ),
        description: sustainedLow
          ? l(
            "Se isso conversa com o que você está sentindo, vale aliviar a carga de hoje e registrar o que está pesando.",
            "If this matches how you are feeling, it may help to lighten today’s load and note what feels heavy.",
          )
          : rapidDrop
            ? l(
            "Houve uma mudança nos seus registros recentes. Antes de decidir algo exigente, faça uma pausa e perceba o que está pesando agora.",
            "There has been a change in your recent records. Before taking on something demanding, pause and notice what feels heavy now.",
            )
            : l(
            "Seus registros estão menos consistentes do que o habitual. Escolha menos coisas para hoje e observe como seu ritmo responde.",
            "Your records are less consistent than usual. Choose fewer things for today and notice how your rhythm responds.",
          ),
        context: l(
          "É uma leitura dos seus registros recentes, não uma previsão ou diagnóstico.",
          "This is a reading of your recent records, not a prediction or diagnosis.",
        ),
        tone: sustainedLow || cycleReport.stabilityScore <= 30 ? "critical" : "warning",
        actionLabel: l("Abrir meu diário", "Open my journal"),
        actionPath: "/journal",
      });
    }

    return alerts.slice(0, 4);
  }, [
    clockTime,
    currentPhaseLabel,
    cycleReport.daysInPhase,
    cycleReport.phase,
    cycleReport.stabilityScore,
    cycleReport.trend7d,
    cycleReport.warningFlags,
    // `l` muda de identidade a cada render, então entra aqui de propósito: sem
    // ele o painel ficava preso no idioma que estava valendo quando o memo
    // rodou pela primeira vez, mesmo depois de trocar o idioma em Preferências.
    l,
    state.goals,
    state.tasks,
  ]);
  const displayName = homeDisplayName(state.name);
  const quickAccessSection = (
    <section
      aria-label={t("home.quickAccess")}
      style={{
        background: "#ffffff",
        border: "1px solid #e7e1df",
        borderRadius: 24,
        padding: "20px 18px",
        boxSizing: "border-box",
        width: "100%",
      }}
    >
      <p style={{ margin: "0 0 14px", fontSize: 12, lineHeight: 1.4, fontWeight: 800, letterSpacing: ".08em", textTransform: "uppercase", color: "#3d674d" }}>
        {t("home.quickAccess")}
      </p>
      <div style={{ display: "grid", gridTemplateColumns: "repeat(3, minmax(0, 1fr))", gap: 10 }}>
        {[
          {
            key: "journal",
            icon: <MessageSquareText size={19} color="#3d674d" />,
            iconBg: "#d8f0df",
            label: t("nav.journal"),
            sub: t("home.talkToAi"),
            onClick: () => selectNextStep("journal", "quick_action", "/journal"),
          },
          {
            key: "insights",
            icon: <Activity size={19} color="#8a5a12" />,
            iconBg: "#fdeec9",
            label: t("nav.insights"),
            sub: t("home.harmony"),
            onClick: () => selectNextStep("patterns", "quick_action", "/insights"),
          },
          {
            key: "goals",
            icon: <Target size={19} color="#51212b" />,
            iconBg: "#ffd9de",
            label: t("home.objectives"),
            sub: t("home.yourGoals"),
            onClick: () => selectNextStep("goals", "quick_action", "/goals"),
          },
        ].map((item) => (
          <button
            key={item.key}
            type="button"
            onClick={item.onClick}
            style={{
              appearance: "none",
              WebkitAppearance: "none",
              display: "flex",
              flexDirection: "column",
              alignItems: "center",
              justifyContent: "flex-start",
              gap: 7,
              minWidth: 0,
              minHeight: 112,
              padding: "16px 8px 14px",
              borderRadius: 20,
              border: "1px solid #e7e1df",
              background: "#fef8f6",
              color: "#1d1b1a",
              cursor: "pointer",
              fontFamily: "'Plus Jakarta Sans', sans-serif",
              textAlign: "center",
              boxSizing: "border-box",
            }}
          >
            <span style={{ display: "grid", placeItems: "center", width: 42, height: 42, borderRadius: "50%", background: item.iconBg, flexShrink: 0 }}>
              {item.icon}
            </span>
            <span style={{ display: "block", fontSize: 13, lineHeight: 1.3, fontWeight: 800, overflowWrap: "anywhere" }}>
              {item.label}
            </span>
            <span style={{ display: "block", fontSize: 11, lineHeight: 1.4, fontWeight: 600, color: "#57423d", overflowWrap: "anywhere" }}>
              {item.sub}
            </span>
          </button>
        ))}
      </div>
    </section>
  );
  // ── Hierarquia da Home: frase do estado → uma próxima ação → gráfico ──
  const homeStateSentence = latestTodayCheckin
    ? l(
      `Hoje, humor ${latestTodayCheckin.humor}/10 e energia ${latestTodayCheckin.energia}/10${latestTodayCheckin.factors?.length?`, com ${latestTodayCheckin.factors.slice(0,3).join(", ")} no seu registro`:""}${firstActiveGoal?`, ligado a “${firstActiveGoal.title}”`:""}.`,
      `Today, your mood is ${latestTodayCheckin.humor} out of 10 and your energy is ${latestTodayCheckin.energia} out of 10.`,
    )
    : latestRecordedCheckin
      ? l(
        `No seu último registro, humor ${latestRecordedCheckin.humor} de 10 e energia ${latestRecordedCheckin.energia} de 10. Hoje pode estar diferente.`,
        `In your last entry, mood was ${latestRecordedCheckin.humor} out of 10 and energy ${latestRecordedCheckin.energia} out of 10. Today may feel different.`,
      )
      : l("Ainda não sei como você está hoje.", "I do not know how you feel today yet.");

  const canonicalDecision = canonicalReading?.decision;
  const homeNextAction: {
    title: string;
    subtitle: string;
    cta: string;
    disabled?: boolean;
    onClick: () => void;
  } = (() => {
    if ((todayCheckinData.length === 0 || showActivationHome) && primaryAction) {
      return {
        title: firstCheckinPending
          ? l("Conte como você está agora", "Say how you feel now")
          : primaryAction.title,
        subtitle: firstCheckinPending && firstActiveGoal
          ? l(`Seu objetivo “${firstActiveGoal.title}” já está guardado. Leva poucos segundos e a Airia ajusta o dia ao seu estado.`, `Your goal “${firstActiveGoal.title}” is saved. It takes a few seconds and Airia adjusts the day to your state.`)
          : l("Leva poucos segundos e a Airia ajusta o dia ao seu estado.", "It takes a few seconds and Airia adjusts the day to your state."),
        cta: firstCheckinPending
          ? l("Fazer meu primeiro check-in", "Do my first check-in")
          : l("Fazer check-in agora", "Check in now"),
        onClick: () => selectNextStep("checkin", firstCheckinPending ? "empty_state" : "reading", primaryAction.route),
      };
    }
    if (canonicalDecision && (canonicalDecision.status === "proposed" || canonicalDecision.status === "accepted")) {
      return {
        title: polishHomeActionTitle(canonicalDecision.title),
        subtitle: canonicalDecision.reason,
        cta: canonicalDecision.requiresConfirmation && canonicalDecision.status === "proposed"
          ? l("Fazer isso agora", "Do this now")
          : l("Abrir meu objetivo", "Open my goal"),
        disabled: canonicalFeedbackPending,
        onClick: () => {
          if (canonicalDecision.requiresConfirmation && canonicalDecision.status === "proposed") {
            void acceptCanonicalDecision();
          } else {
            selectNextStep("goals", "reading", "/goals");
          }
        },
      };
    }
    if (state.proactiveNudge?.action) {
      const nudge = state.proactiveNudge;
      return {
        title: nudge.title,
        subtitle: nudge.message,
        cta: nudge.action!.label,
        onClick: () => {
          dismissProactiveNudgeForToday(nudge);
          setProactiveNudge(null);
          navigate(nudge.action!.path);
        },
      };
    }
    const autonomyAction = visibleAutonomyActions[0];
    if (autonomyAction) {
      return {
        title: polishHomeActionTitle(autonomyAction.title),
        subtitle: autonomyAction.why,
        cta: l("Colocar nas minhas próximas ações", "Add to my next actions"),
        onClick: () => void acceptHomeAction(autonomyAction),
      };
    }
    if (primaryAction) {
      return {
        title: primaryAction.title,
        subtitle: primaryAction.subtitle,
        cta: l("Fazer agora", "Do it now"),
        onClick: () => navigate(primaryAction.route),
      };
    }
    if (firstActiveGoal) {
      return {
        title: l(`Continuar: ${firstActiveGoal.title}`, `Continue: ${firstActiveGoal.title}`),
        subtitle: l("Um passo pequeno já mantém o objetivo andando.", "One small step keeps the goal moving."),
        cta: l("Ver meu objetivo", "See my goal"),
        onClick: () => selectNextStep("goals", "reading", "/goals"),
      };
    }
    return {
      title: l("Escrever como você está", "Write how you feel"),
      subtitle: l("Poucas linhas já ajudam a Airia a entender seu dia.", "A few lines already help Airia understand your day."),
      cta: l("Abrir o diário", "Open journal"),
      onClick: () => selectNextStep("journal", "reading", "/journal"),
    };
  })();

  return (
    <>
    <div ref={containerRef as React.RefObject<HTMLDivElement>} style={{ flex: 1, overflowY: "auto", background: "var(--warm-bg)", position: "relative", WebkitOverflowScrolling: "touch" }}>
      {/* Watermark híbrida — logo da Airia quase transparente */}
      <div style={{ position: "fixed", top: "50%", left: "50%", transform: "translate(-50%, -50%)", pointerEvents: "none", zIndex: 0 }}>
        <AiriaLogoBg size={420} opacity={0.055} />
      </div>
      {/* Pull-to-refresh indicator */}
      {(pullDistance > 0 || isRefreshing) && (
        <div className={`pull-indicator${isReady ? " ready" : ""}`} style={{ height: isRefreshing ? 44 : pullDistance, overflow: "hidden" }}>
          <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round">
            <polyline points="1 4 1 10 7 10" /><path d="M3.51 15a9 9 0 1 0 .49-3.54" />
          </svg>
          {isRefreshing ? t("home.updating") : isReady ? t("home.releaseRefresh") : t("home.pullRefresh")}
        </div>
      )}
      <div className={`screen-content home-stitch${showMoreHome ? " home-expanded" : " home-collapsed"}`} style={{ position: "relative", zIndex: 1 }}>
        <SafetyProtocolCard riskSafety={canonicalReading?.riskSafety} surface="home" />
        {/* A caixa "O que cabe hoje" mora só no resultado do check-in.
            Aqui ela errava o lugar: a Home responde "o que eu faço agora", e uma
            caixa de explicação acima da ação empurra a ação para baixo e compete
            com ela. A coerência entre as telas continua garantida pelo envelope
            — quem calcula é o mesmo servidor —, só deixa de ser dita duas vezes. */}

        {/* Header com relógio */}
        <div className="home-header" style={{ position: "relative", paddingBottom: "18px", order: 1 }}>
          <div style={{ display: "flex", alignItems: "flex-start", justifyContent: "space-between" }}>
            <div>
              <p className="stitch-eyebrow">{l(`Hoje, ${clockTime.getDate()} de ${clockTime.toLocaleDateString("pt-BR", { month: "long" })}`, `Today, ${clockTime.toLocaleDateString("en-US", { month: "long", day: "numeric" })}`)}</p>
              <h1 className="stitch-display">{displayName ? l(`Olá, ${displayName}`, `Hello, ${displayName}`) : l("Olá", "Hello")}</h1>
            </div>
            {/* Config (gear) + Relógio */}
            <div style={{ display: "flex", alignItems: "center", gap: 8 }}>
              <button
                type="button"
                onClick={() => navigate("/preferences")}
                    aria-label={t("home.settingsAria")}
                style={{
                  width: 38,
                  height: 38,
                  borderRadius: "50%",
                  background: "rgba(255,255,255,.76)",
                  border: "1px solid rgba(17,24,39,.05)",
                  boxShadow: "0 10px 18px rgba(17,24,39,.05)",
                  backdropFilter: "blur(8px)",
                  display: "flex",
                  alignItems: "center",
                  justifyContent: "center",
                  cursor: "pointer",
                  color: "var(--text-2)",
                  flexShrink: 0,
                }}
              >
                <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
                  <circle cx="12" cy="12" r="3" />
                  <path d="M19.4 15a1.65 1.65 0 0 0 .33 1.82l.06.06a2 2 0 1 1-2.83 2.83l-.06-.06a1.65 1.65 0 0 0-1.82-.33 1.65 1.65 0 0 0-1 1.51V21a2 2 0 1 1-4 0v-.09a1.65 1.65 0 0 0-1-1.51 1.65 1.65 0 0 0-1.82.33l-.06.06a2 2 0 1 1-2.83-2.83l.06-.06a1.65 1.65 0 0 0 .33-1.82 1.65 1.65 0 0 0-1.51-1H3a2 2 0 1 1 0-4h.09a1.65 1.65 0 0 0 1.51-1 1.65 1.65 0 0 0-.33-1.82l-.06-.06a2 2 0 1 1 2.83-2.83l.06.06a1.65 1.65 0 0 0 1.82.33h0A1.65 1.65 0 0 0 10.91 3H11a2 2 0 1 1 4 0h.09a1.65 1.65 0 0 0 1.51 1h0a1.65 1.65 0 0 0 1.82-.33l.06-.06a2 2 0 1 1 2.83 2.83l-.06.06a1.65 1.65 0 0 0-.33 1.82v0A1.65 1.65 0 0 0 21 10.91V11a2 2 0 1 1 0 4h-.09a1.65 1.65 0 0 0-1.51 1Z" />
                </svg>
              </button>
            </div>
          </div>
        </div>

          {/* Hero de fase — o centro da today view. Respira no ritmo da fase:
              fases altas = respiração mais viva; fases baixas/turbulência =
              respiração lenta (co-regulação, nunca excitação).

              O mascote ocupa o lugar do emoji dentro do círculo. Um emoji e uma
              criatura desenhada seriam dois indicadores da mesma fase empilhados
              — e o nome dela já vem escrito logo abaixo, por isso o mascote
              entra como decoração para leitor de tela. */}
          <section className="stitch-hero" data-home-step="state" style={{ order: 2 }} aria-label={l("Seu estado agora", "Your state now")}>
            {/* Mascote exatamente como no HTML do Stitch (tela Hoje):
                blob creme sem anel/círculo/halo nem contorno, brilhos, bochechas rosas. */}
        {checkinSyncUnavailable && (
          <Card accent="sky" style={{ marginBottom: "calc(var(--a))", width: "100%", maxWidth: 420, textAlign: "left" }}>
            <p role="status">{l("Não foi possível atualizar seus check-ins. Os últimos registros disponíveis podem estar desatualizados.", "Your check-ins could not be refreshed. The last available entries may be outdated.")}</p>
            <AuraButtonV2 onClick={() => void refreshData()}>{l("Tentar novamente", "Try again")}</AuraButtonV2>
          </Card>
        )}

            <div className="stitch-mascot" aria-hidden="true">
              <svg viewBox="0 0 220 200" className="stitch-mascot-svg">
                <path d="M 38 56 L 42 46 L 46 56 L 56 60 L 46 64 L 42 74 L 38 64 L 28 60 Z" fill="#88B696" />
                <path d="M 176 42 L 179 35 L 182 42 L 189 45 L 182 48 L 179 55 L 176 48 L 169 45 Z" fill="#88B696" />
                <path d="M 110 28 C 152 28, 182 60, 182 104 C 182 146, 154 162, 110 162 C 66 162, 38 146, 38 104 C 38 60, 68 28, 110 28 Z" fill="#FFFDF9" />
                <ellipse cx="68" cy="110" rx="14" ry="8.5" fill="#FDB2BF" opacity="0.9" />
                <ellipse cx="152" cy="110" rx="14" ry="8.5" fill="#FDB2BF" opacity="0.9" />
                <path d="M 78 92 Q 86 82 94 92" fill="none" stroke="#1D1B1A" strokeWidth="3.5" strokeLinecap="round" />
                <path d="M 126 92 Q 134 82 142 92" fill="none" stroke="#1D1B1A" strokeWidth="3.5" strokeLinecap="round" />
                <path d="M 98 108 Q 110 120 122 108" fill="none" stroke="#1D1B1A" strokeWidth="3.5" strokeLinecap="round" />
              </svg>
            </div>
            <h2 className="stitch-headline">
              {currentPhaseLabel}
            </h2>
            <p className="stitch-hero-sub">
              {homeStateSentence}
            </p>
            {menstrualReport && (
              <div style={{
                display: "inline-flex", alignItems: "center", gap: 5, marginTop: 12,
                background: "rgba(247,230,230,.55)",
                border: "1px solid rgba(184,109,124,.12)",
                borderRadius: 999, padding: "4px 10px",
                opacity: 0.88,
              }}
              title={`Ciclo menstrual: ${menstrualReport.label} · dia ${menstrualReport.dayOfCycle}/${menstrualReport.cycleLength}`}
              >
                <span style={{ fontSize: 11 }}>{menstrualReport.emoji}</span>
                <span style={{ fontSize: 10, fontWeight: 600, color: "#8B5B68", letterSpacing: ".01em" }}>
                  {menstrualReport.label} · d{menstrualReport.dayOfCycle}
                </span>
              </div>
            )}
            <div
              data-home-step="next-action"
              style={{
                width: "100%",
                maxWidth: 420,
                display: "grid",
                gap: 8,
                textAlign: "left",
                padding: "16px",
                borderRadius: 24,
                background: "#ffffff",
                border: "1px solid #e7e1df",
                boxSizing: "border-box",
              }}
            >
              <p style={{ margin: 0, fontSize: 12, fontWeight: 800, letterSpacing: ".08em", textTransform: "uppercase", color: "#3d674d" }}>
                {l("Próxima ação", "Next action")}
              </p>
              <p style={{ margin: 0, fontSize: 18, lineHeight: 1.3, fontWeight: 800, color: "#1d1b1a", overflowWrap: "anywhere" }}>
                {homeNextAction.title}
              </p>
              <p style={{ margin: 0, fontSize: 14, lineHeight: 1.5, color: "#57423d" }}>
                {homeNextAction.subtitle}
              </p>
              <button
                type="button"
                className="stitch-primary-cta"
                disabled={homeNextAction.disabled}
                onClick={homeNextAction.onClick}
                style={{ marginTop: 4, opacity: homeNextAction.disabled ? 0.65 : 1 }}
              >
                {homeNextAction.cta}
              </button>
            </div>
          </section>

        <button type="button" className="home-more-toggle" style={{ order: 4 }} aria-expanded={showMoreHome} onClick={() => setShowMoreHome((v) => !v)}>
          {showMoreHome ? l("Mostrar menos", "Show less") : l("Ver mais do seu dia", "See more of your day")}
        </button>

        {/* ── Momentum sem cobrança (design emocional P2): 14 dias, dias com
            registro acendem na cor da fase; dias vazios ficam neutros —
            ausência é dado, nunca dívida. ── */}
        {(() => {
          const registered = new Set(aggregatedCheckinHistory.map((entry) => entry.date));
          const days = Array.from({ length: 14 }, (_, i) => shiftDateKey(todayDateKey, i - 13));
          const count = days.filter((d) => registered.has(d)).length;
          if (count === 0) return null;
          return (
            <div style={{ margin: "14px 2px 4px", textAlign: "center" }}>
              <div style={{ display: "inline-flex", alignItems: "center", gap: 5 }}>
                {days.map((d) => {
                  const has = registered.has(d);
                  const isToday = d === todayDateKey;
                  return (
                    <span
                      key={d}
                      title={d}
                      style={{
                        width: isToday ? 8 : 6,
                        height: isToday ? 8 : 6,
                        borderRadius: "50%",
                        background: has ? phaseColor : "transparent",
                        border: has ? "none" : "1.5px solid rgba(17,24,39,.12)",
                        opacity: has ? 0.9 : 1,
                        transition: "background .3s",
                      }}
                    />
                  );
                })}
              </div>
              <p style={{ margin: "6px 0 0", fontSize: 10.5, color: "var(--text-3)", fontWeight: 600, letterSpacing: ".02em" }}>
                {l(
                  `Seu ritmo se construindo — ${count} ${count === 1 ? "dia com registro" : "dias com registro"} nos últimos 14 dias`,
                  `Your rhythm taking shape — ${count} ${count === 1 ? "day with an entry" : "days with entries"} in the last 14 days`,
                )}
              </p>
            </div>
          );
        })()}

        {/* Nível, XP e sequência. */}
        <div style={{ margin: "0 0 12px" }}>
          <ProgressStrip />
        </div>

        {/* ── Estado presente, Flow & Intenção do dia ── */}
        <section
          data-tour="presence"
          style={{
            marginBottom: 12,
            borderRadius: 22,
            padding: "13px 15px",
            background: presenceFlowReading ? presenceFlowReading.surfaceBg : "rgba(255,255,255,.76)",
            border: `1px solid ${presenceFlowReading ? `${presenceFlowReading.accent}2E` : "rgba(17,24,39,.07)"}`,
            boxShadow: presenceFlowReading ? `0 8px 22px ${presenceFlowReading.glow}` : "0 8px 20px rgba(17,24,39,.04)",
            transition: "background .35s ease, border-color .35s ease, box-shadow .35s ease",
          }}
        >
          <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", gap: 10 }}>
            <div style={{ display: "flex", alignItems: "center", gap: 10, minWidth: 0 }}>
              <motion.span
                animate={{ scale: [1, 1.32, 1], opacity: [0.65, 1, 0.65] }}
                transition={{ duration: presenceFlowReading?.breathSeconds ?? 5, repeat: Infinity, ease: "easeInOut" }}
                style={{
                  width: 11,
                  height: 11,
                  borderRadius: "50%",
                  background: presenceFlowReading?.accent ?? "var(--phase-accent-solid)",
                  flexShrink: 0,
                  boxShadow: `0 0 10px ${presenceFlowReading?.glow ?? "var(--phase-aura-glow)"}`,
                }}
              />
              <div style={{ minWidth: 0 }}>
                <p style={{ margin: 0, fontSize: 13.5, fontWeight: 800, color: presenceFlowReading?.accent ?? "var(--text-1)", lineHeight: 1.2 }}>
                  {presenceFlowReading
                    ? l(presenceFlowReading.labelPt, presenceFlowReading.labelEn)
                    : l("Estado presente", "Present state")}
                </p>
                <p style={{ margin: "2px 0 0", fontSize: 11.5, color: "var(--text-2)", lineHeight: 1.3 }}>
                  {presenceFlowReading
                    ? l(presenceFlowReading.shortCuePt, presenceFlowReading.shortCueEn)
                    : l("Faça um check-in para ver seu nível de flow.", "Log a check-in to read your flow state.")}
                </p>
              </div>
            </div>

            <motion.button
              type="button"
              whileTap={{ scale: 0.94 }}
              onClick={() => {
                tapHaptic();
                setAnchorOpen(true);
              }}
              style={{
                minHeight: 38,
                padding: "0 12px",
                borderRadius: 999,
                border: "1px solid var(--phase-border)",
                background: "var(--airia-surface-strong)",
                color: "var(--phase-accent-text)",
                fontSize: 12,
                fontWeight: 800,
                cursor: "pointer",
                display: "inline-flex",
                alignItems: "center",
                gap: 5,
                flexShrink: 0,
              }}
            >
              <Wind size={13} />
              <span>{l("Agora", "Ground")}</span>
            </motion.button>
          </div>

          {/* Intenção do dia (1 linha editável) */}
          <div style={{ marginTop: 10, paddingTop: 9, borderTop: "1px solid rgba(17,24,39,.06)" }}>
            {editingIntention ? (
              <div style={{ display: "flex", alignItems: "center", gap: 6 }}>
                <input
                  type="text"
                  autoFocus
                  maxLength={140}
                  value={intentionDraft}
                  onChange={(e) => setIntentionDraft(e.target.value)}
                  onKeyDown={(e) => {
                    if (e.key === "Enter") {
                      const clean = intentionDraft.trim();
                      setDailyIntention(clean);
                      saveDailyIntentionLocal(dayContext.localDate, clean);
                      setEditingIntention(false);
                      tapHaptic();
                    } else if (e.key === "Escape") {
                      setEditingIntention(false);
                    }
                  }}
                  placeholder={l("O que você escolhe manifestar hoje?", "What do you choose to manifest today?")}
                  style={{
                    flex: 1,
                    minHeight: 34,
                    borderRadius: 10,
                    border: "1px solid var(--phase-border)",
                    background: "var(--airia-surface-strong)",
                    padding: "4px 10px",
                    fontSize: 12.5,
                    color: "var(--text-1)",
                    outline: "none",
                  }}
                />
                <button
                  type="button"
                  aria-label={l("Salvar intenção", "Save intention")}
                  onClick={() => {
                    const clean = intentionDraft.trim();
                    setDailyIntention(clean);
                    saveDailyIntentionLocal(dayContext.localDate, clean);
                    setEditingIntention(false);
                    tapHaptic();
                  }}
                  style={{
                    width: 34,
                    height: 34,
                    borderRadius: 10,
                    border: 0,
                    background: "var(--phase-accent-solid)",
                    color: "#fff",
                    display: "grid",
                    placeItems: "center",
                    cursor: "pointer",
                    flexShrink: 0,
                  }}
                >
                  <Check size={14} />
                </button>
              </div>
            ) : (
              <button
                type="button"
                onClick={() => {
                  tapHaptic();
                  setIntentionDraft(dailyIntention);
                  setEditingIntention(true);
                }}
                style={{
                  width: "100%",
                  border: 0,
                  background: "transparent",
                  padding: "2px 0",
                  display: "flex",
                  alignItems: "center",
                  justifyContent: "space-between",
                  gap: 8,
                  cursor: "pointer",
                  textAlign: "left",
                }}
              >
                <span style={{ display: "inline-flex", alignItems: "center", gap: 6, fontSize: 12, color: dailyIntention ? "var(--text-1)" : "var(--text-3)", fontWeight: dailyIntention ? 700 : 600, minWidth: 0 }}>
                  <Sparkles size={12} color="var(--phase-accent-text)" style={{ flexShrink: 0 }} />
                  <span style={{ overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>
                    {dailyIntention
                      ? dailyIntention
                      : l("Definir intenção de hoje...", "Set today's intention...")}
                  </span>
                </span>
                <Pencil size={11} color="var(--text-3)" style={{ flexShrink: 0 }} />
              </button>
            )}
          </div>
        </section>

        {dayDetailsOpen && isFirstRecordedCheckin && (<p style={{fontSize:12,color:"var(--text-2)",textAlign:"center"}}>{l("Seu primeiro ponto já está no gráfico de hoje.", "Your first point is already on today's chart.")}</p>)}
        {firstActiveGoal !== null && firstCheckinPending && (<p style={{fontSize:13,fontWeight:700,textAlign:"center"}}>{firstActiveGoal.title}</p>)}

        <JornadaHomeCard />

        {/* Ação principal do momento — 1 só, conforme hora do dia e estado real */}
        {showMomentPrimaryAction && primaryAction && (
          <>
            <button
              type="button"
              onClick={() => navigate(primaryAction.route)}
              style={{
                display: "flex",
                alignItems: "center",
                justifyContent: "space-between",
                width: "100%",
                minHeight: density.primaryActionMinHeight,
                padding: "15px 16px",
                marginBottom: density.toneNote ? 8 : "calc(var(--a) * 1.1)",
                borderRadius: 16,
                border: "1.5px solid rgba(215,137,127,0.35)",
                background: "rgba(215,137,127,0.08)",
                cursor: "pointer",
                textAlign: "left",
              }}
            >
              <div style={{ display: "flex", alignItems: "center", gap: 10, minWidth: 0 }}>
                <span style={{ fontSize: 20, flexShrink: 0 }}>{primaryAction.emoji}</span>
                <div style={{ minWidth: 0 }}>
                  <p style={{ margin: 0, fontSize: 13.5, fontWeight: 800, color: "var(--accent-peach-ink)", overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>
                    {primaryAction.title}
                  </p>
                  <p style={{ margin: 0, fontSize: 11, color: "var(--text-3)", lineHeight: 1.4 }}>
                    {primaryAction.subtitle}
                  </p>
                </div>
              </div>
              <span style={{ fontSize: 18, color: "var(--accent-peach)", fontWeight: 800, flexShrink: 0, marginLeft: 8 }}>→</span>
            </button>
            {density.toneNote && (
              <p style={{ margin: "0 0 calc(var(--a) * 1.1)", fontSize: 11, color: "var(--text-3)", lineHeight: 1.4, paddingLeft: 4 }}>
                {density.toneNote}
              </p>
            )}
          </>
        )}

        {/* ── Primeiro insight (após 7 dias) — momento "isso funciona" ── */}
        {firstInsight && (
          <Card accent="sage" style={{ marginBottom: "calc(var(--a) * 1.1)" }}>
            <SectionTitle
              eyebrow={l("Primeiro padrão que a Airia notou", "The first pattern Airia noticed")}
              accent="sage"
              icon="🔎"
              action={
                <button
                  type="button"
                  onClick={dismissFirstInsight}
                  aria-label="Dispensar insight"
                  style={{ background: "none", border: "none", cursor: "pointer", color: "var(--text-3)", fontSize: 16, lineHeight: 1, padding: 2, flexShrink: 0 }}
                >
                  ×
                </button>
              }
            />
            <p style={{ margin: "8px 0 4px", fontSize: 15, fontWeight: 800, color: "var(--text-1)", lineHeight: 1.3 }}>
              {firstInsight.headline}
            </p>
            <p style={{ margin: 0, fontSize: 12.5, color: "var(--text-2)", lineHeight: 1.55 }}>
              {firstInsight.detail}
            </p>
          </Card>
        )}

        {/* ── Resumo semanal automático (domingo à noite / segunda) ── */}
        {offerWeeklySummary && weeklySummary && (
          <Card accent="sky" style={{ marginBottom: "calc(var(--a) * 1.1)" }}>
            <SectionTitle
              eyebrow={l("Sua semana, em 1 leitura", "Your week in one reading")}
              accent="sky"
              icon="🗓️"
              action={
                <button
                  type="button"
                  onClick={dismissWeeklySummary}
                  aria-label="Dispensar resumo"
                  style={{ background: "none", border: "none", cursor: "pointer", color: "var(--text-3)", fontSize: 16, lineHeight: 1, padding: 2, flexShrink: 0 }}
                >
                  ×
                </button>
              }
            />
            <p style={{ margin: "8px 0 0", fontSize: 12.5, color: "var(--text-2)", lineHeight: 1.6 }}>
              {weeklySummary.analysis}
            </p>
            {weeklySummary.recommendation && (
              <p style={{ margin: "8px 0 0", fontSize: 12.5, color: "var(--text-1)", lineHeight: 1.55, fontWeight: 600 }}>
                ↳ {weeklySummary.recommendation}
              </p>
            )}
            <button
              type="button"
              onClick={() => navigate("/insights")}
              style={{ marginTop: 12, background: "none", border: "none", cursor: "pointer", color: "var(--accent-sky)", fontSize: 12.5, fontWeight: 800, padding: 0 }}
            >
              Ver detalhes da semana →
            </button>
          </Card>
        )}


        {/* ── Gráfico real de Humor e Energia — SEMPRE visível (inclusive vazio) ── */}
        <div
          className="mini-chart-area"
          data-tour="chart"
          data-home-step="chart"
          style={{
            order: 3,
            marginTop: 4,
            marginBottom: 12,
            borderRadius: 22,
            padding: "14px 14px 12px",
            background: "var(--airia-surface)",
            border: "1px solid var(--airia-border)",
            boxShadow: "0 10px 24px color-mix(in srgb, var(--phase-accent) 12%, transparent)",
          }}
        >
          <div style={{ display: "flex", flexDirection: "column", gap: 10, marginBottom: 14 }}>
            <div style={{ display: "flex", alignItems: "center", flexWrap: "wrap", gap: 8, minWidth: 0 }}>
              <TrendingUp size={16} color="#3d674d" style={{ flexShrink: 0 }} />
              <span style={{ fontSize: 18, lineHeight: 1.3, fontWeight: 800, color: "#1d1b1a", overflowWrap: "anywhere" }}>{l("Seu humor e sua energia", "Your mood and energy")}</span>
              <span style={{ display: "inline-flex", alignItems: "center", padding: "6px 12px", borderRadius: 999, background: "#d8f0df", color: "#254f36", fontSize: 12, lineHeight: 1.3, fontWeight: 800, whiteSpace: "nowrap" }}>{l("Zona boa: 7 ou mais", "Good zone: 7 or more")}</span>
            </div>
            <div style={{ width: "100%", display: "flex", alignItems: "center", justifyContent: "space-between", flexWrap: "wrap", gap: "8px 14px" }}>
              <span style={{ fontSize: 12, lineHeight: 1.45, color: "#57423d", fontWeight: 600 }}>
                {homeChartSubtitle}
              </span>
              <div style={{ display: "flex", alignItems: "center", flexWrap: "wrap", gap: "6px 16px" }}>
                <span style={{ display: "inline-flex", alignItems: "center", gap: 7, fontSize: 12, lineHeight: 1.4, fontWeight: 700, color: "#32302f", whiteSpace: "nowrap" }}>
                  <span aria-hidden="true" style={{ width: 9, height: 9, borderRadius: "50%", background: "#3d674d", display: "inline-block", flexShrink: 0 }} />
                  <span>{l("Humor", "Mood")}</span>
                </span>
                <span style={{ display: "inline-flex", alignItems: "center", gap: 7, fontSize: 12, lineHeight: 1.4, fontWeight: 700, color: "#32302f", whiteSpace: "nowrap" }}>
                  <span aria-hidden="true" style={{ width: 14, height: 3, borderRadius: 999, background: "#88b696", display: "inline-block", flexShrink: 0 }} />
                  <span>{l("Energia", "Energy")}</span>
                </span>
              </div>
            </div>
          </div>

          {(homeChartMode === "week" || homeChartMode === "day") && (() => {
            const fallbackLabels = homeChartMode === "day"
              ? [l("Manhã", "Morning"), l("Tarde", "Afternoon"), l("Noite", "Evening")]
              : activeChartData.length > 0
                ? activeChartData.map((p) => p.label)
                : Array.from({ length: 7 }, (_, i) => {
                    const d = new Date();
                    d.setDate(d.getDate() - (6 - i));
                    if (i === 6) return l("Hoje", "Today");
                    return ["Dom", "Seg", "Ter", "Qua", "Qui", "Sex", "Sáb"][d.getDay()];
                  });
            const yTicks = [
              { label: "10", y: 12 },
              { label: "7", y: 29 },
              { label: "4", y: 46 },
              { label: "1", y: 63 },
            ];
            const energiaPath = hasActiveChartData ? buildSparkPath(activeChartData, (point) => point.energiaY) : "";
            const humorPath = hasActiveChartData ? buildSparkPath(activeChartData, (point) => point.humorY) : "";

            return (
              <>
                <svg
                  width="100%"
                  viewBox="0 0 280 76"
                  style={{ overflow: "visible", touchAction: "pan-y", display: "block" }}
                  aria-label={l("Gráfico de humor e energia", "Mood and energy chart")}
                  onPointerMove={(event) => {
                    if (!hasActiveChartData) return;
                    const rect = event.currentTarget.getBoundingClientRect();
                    const xView = ((event.clientX - rect.left) / rect.width) * 280;
                    let best: number | null = null;
                    let bestDist = Infinity;
                    activeChartData.forEach((point, index) => {
                      if (point.humorY === null) return;
                      const dist = Math.abs(point.x - xView);
                      if (dist < bestDist) { bestDist = dist; best = index; }
                    });
                    setChartFocusIdx(best);
                  }}
                  onPointerLeave={() => setChartFocusIdx(null)}
                >
                  <defs>
                    <linearGradient id="moodLineGradient" x1="0%" y1="0%" x2="100%" y2="0%">
                      <stop offset="0%" stopColor="var(--horizon)" />
                      <stop offset="50%" stopColor="var(--sweet-mint)" />
                      <stop offset="100%" stopColor="var(--atomic-tangerine)" />
                    </linearGradient>
                    <linearGradient id="moodFillGradient" x1="0" y1="0" x2="0" y2="1">
                      <stop offset="0%" stopColor="var(--horizon)" stopOpacity={0.2} />
                      <stop offset="100%" stopColor="var(--horizon)" stopOpacity={0} />
                    </linearGradient>
                  </defs>

                  {/* Faixa da zona positiva 7+ (casca aprovada) */}
                  <rect x="20" y="8" width="238" height="21" rx="6" fill="var(--mint-zone, #d8f0df)" opacity="0.55" />
                  <text x="252" y="18" textAnchor="end" fontSize="8.5" fontWeight="800" fill="var(--cta-primary, #3d674d)">{l("zona 7+", "zone 7+")}</text>
                  {/* Eixo Y real e grade tracejada — sempre visíveis */}
                  <line x1="20" y1="8" x2="20" y2="66" stroke="rgba(17,24,39,.10)" strokeWidth="1" />
                  <line x1="20" y1="66" x2="268" y2="66" stroke="rgba(17,24,39,.12)" strokeWidth="1" />
                  {yTicks.map((tick) => (
                    <g key={tick.label}>
                      <text
                        x="15"
                        y={tick.y + 3}
                        textAnchor="end"
                        fontSize="7.5"
                        fontWeight="700"
                        fill="rgba(17,24,39,.42)"
                        style={{ fontVariantNumeric: "tabular-nums" }}
                      >
                        {tick.label}
                      </text>
                      <line
                        x1="20"
                        y1={tick.y}
                        x2="268"
                        y2={tick.y}
                        stroke="rgba(17,24,39,.07)"
                        strokeWidth="1"
                        strokeDasharray="3,3"
                      />
                    </g>
                  ))}

                  {energiaPath && (
                    <motion.path
                      key={`e-${homeChartMode}-${energiaPath.length}`}
                      d={energiaPath}
                      fill="none"
                      stroke="var(--olive)"
                      strokeWidth="1.6"
                      strokeDasharray="4,3"
                      strokeLinecap="round"
                      initial={{ opacity: 0 }}
                      animate={{ opacity: 0.62 }}
                      transition={{ duration: 0.55, ease: [0.22, 1, 0.36, 1] }}
                    />
                  )}

                  {humorPath && (
                    <>
                      <motion.path
                        key={`h-${homeChartMode}-${humorPath.length}`}
                        d={humorPath}
                        fill="none"
                        stroke="url(#moodLineGradient)"
                        strokeWidth="2.6"
                        strokeLinecap="round"
                        initial={{ opacity: 0 }}
                        animate={{ opacity: 1 }}
                        transition={{ duration: 0.65, ease: [0.22, 1, 0.36, 1] }}
                      />
                      {(() => {
                        const validPts = activeChartData.filter((point) => point.humorY !== null);
                        if (validPts.length < 2) return null;
                        const first = validPts[0];
                        const last = validPts[validPts.length - 1];
                        return (
                          <path
                            d={`${humorPath} L ${last.x} 66 L ${first.x} 66 Z`}
                            fill="url(#moodFillGradient)"
                            opacity={0.38}
                          />
                        );
                      })()}
                    </>
                  )}

                  {hasActiveChartData && activeChartData.map((point, index) => (
                    <g key={index}>
                      {point.energiaY !== null && (
                        <circle
                          cx={point.x}
                          cy={point.energiaY}
                          r="2.8"
                          fill="var(--olive)"
                          stroke="white"
                          strokeWidth="1.2"
                          opacity={0.78}
                        />
                      )}
                      {point.humorY !== null && (
                        point.isHighlight ? (
                          <>
                            <circle cx={point.x} cy={point.humorY} r="4.8" fill="var(--atomic-tangerine)" stroke="white" strokeWidth="2" />
                            <circle cx={point.x} cy={point.humorY} r="9" fill="none" stroke="var(--atomic-tangerine)" strokeWidth="1.5" opacity={0.35}>
                              <animate attributeName="r" values="9;14;9" dur="2.5s" repeatCount="indefinite" />
                              <animate attributeName="opacity" values=".4;0;.4" dur="2.5s" repeatCount="indefinite" />
                            </circle>
                          </>
                        ) : (
                          <circle cx={point.x} cy={point.humorY} r="3.6" fill="var(--horizon)" stroke="white" strokeWidth="1.5" opacity={0.85} />
                        )
                      )}
                    </g>
                  ))}

                  {chartFocusIdx !== null && activeChartData[chartFocusIdx]?.humorY != null && (() => {
                    const focusPoint = activeChartData[chartFocusIdx];
                    return (
                      <g pointerEvents="none">
                        <circle cx={focusPoint.x} cy={focusPoint.humorY!} r="11" fill={phaseColor} opacity={0.16} />
                        <circle cx={focusPoint.x} cy={focusPoint.humorY!} r="5" fill="white" stroke={phaseColor} strokeWidth="2" />
                        {focusPoint.energiaY !== null && (
                          <circle cx={focusPoint.x} cy={focusPoint.energiaY} r="4" fill="var(--olive)" opacity={0.65} />
                        )}
                      </g>
                    );
                  })()}
                </svg>

                <div style={{ display: "flex", justifyContent: "space-between", gap: 6, marginTop: 6, paddingLeft: 18, paddingRight: 4 }}>
                  {(hasActiveChartData ? activeChartData : fallbackLabels.map((label, idx) => ({
                    label,
                    isHighlight: homeChartMode === "week" && idx === fallbackLabels.length - 1,
                    phase: undefined,
                  }))).map((point, index) => (
                    <div key={`${point.label}-${index}`} style={{ flex: 1, textAlign: "center" }}>
                      <span style={{
                        fontSize: 11,
                        fontWeight: point.isHighlight || chartFocusIdx === index ? 700 : 500,
                        color: point.isHighlight || chartFocusIdx === index ? "var(--text-1)" : "var(--text-3)",
                        transition: "color .15s",
                      }}>
                        {point.label}
                      </span>
                      {point.phase && (
                        <span style={{ display: "block", marginTop: 1, fontSize: 10, lineHeight: 1 }}>
                          {PHASE_CONFIG[point.phase].emoji}
                        </span>
                      )}
                    </div>
                  ))}
                </div>

                {!hasActiveChartData && (
                  <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", marginTop: 10, paddingTop: 8, borderTop: "1px solid rgba(17,24,39,.05)", gap: 8 }}>
                    <span style={{ fontSize: 11.5, color: "var(--text-3)" }}>
                      {homeChartMode === "day"
                        ? l("Sem registro hoje ainda", "No entry today yet")
                        : l(...homeChartEmptyCopy(homeChartMode))}
                    </span>
                    <button
                      type="button"
                      onClick={() => {
                        tapHaptic();
                        selectNextStep("checkin", "empty_state", "/checkin");
                      }}
                      style={{ border: 0, background: "transparent", color: "var(--phase-accent-text)", fontSize: 12, fontWeight: 800, cursor: "pointer", padding: 0, whiteSpace: "nowrap" }}
                    >
                      {l("Registrar →", "Log now →")}
                    </button>
                  </div>
                )}
              </>
            );
          })()}

          {homeChartMode === "monthly" && (() => {
            if (monthlyHistory.length === 0) {
              const emptyTicks = [29, 22, 15, 7, 0].map((ago) => {
                const dt = new Date();
                dt.setDate(dt.getDate() - ago);
                return ago === 0 ? l("Hoje", "Today") : `${dt.getDate()}/${dt.getMonth() + 1}`;
              });
              return (
                <>
                  <svg width="100%" viewBox="0 0 300 92" style={{ overflow: "visible", display: "block" }} aria-label={l("Gráfico mensal de humor e energia", "Monthly mood and energy chart")}>
                    <line x1="22" y1="10" x2="22" y2="70" stroke="rgba(17,24,39,.10)" strokeWidth="1" />
                    <line x1="22" y1="70" x2="286" y2="70" stroke="rgba(17,24,39,.12)" strokeWidth="1" />
                    {[
                      { label: "10", y: 14 },
                      { label: "7", y: 32 },
                      { label: "4", y: 50 },
                      { label: "1", y: 68 },
                    ].map((tick) => (
                      <g key={tick.label}>
                        <text x="16" y={tick.y + 3} textAnchor="end" fontSize="8" fontWeight="700" fill="rgba(17,24,39,.42)">{tick.label}</text>
                        <line x1="22" x2="286" y1={tick.y} y2={tick.y} stroke="rgba(17,24,39,.07)" strokeWidth="1" strokeDasharray="3,3" />
                      </g>
                    ))}
                    {emptyTicks.map((lbl, i) => {
                      const x = 30 + (i / (emptyTicks.length - 1)) * 248;
                      return (
                        <text key={lbl} x={x} y="85" textAnchor="middle" fontSize="8.5" fontWeight={i === emptyTicks.length - 1 ? "700" : "500"} fill="rgba(17,24,39,.5)">
                          {lbl}
                        </text>
                      );
                    })}
                  </svg>
                  <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", marginTop: 8, paddingTop: 8, borderTop: "1px solid rgba(17,24,39,.05)" }}>
                    <span style={{ fontSize: 11.5, color: "var(--text-3)" }}>
                      {l("Sem registros nos últimos 30 dias", "No entries in the last 30 days")}
                    </span>
                    <button
                      type="button"
                      onClick={() => selectNextStep("checkin", "empty_state", "/checkin")}
                      style={{ border: 0, background: "transparent", color: "var(--phase-accent-text)", fontSize: 12, fontWeight: 800, cursor: "pointer", padding: 0 }}
                    >
                      {l("Registrar →", "Log now →")}
                    </button>
                  </div>
                </>
              );
            }

            const DAY_NAMES = ["Dom","Seg","Ter","Qua","Qui","Sex","Sáb"];
            const monthlySummary = summarizeHomeChartValues(monthlyHistory);
            const formatRecordedScore = (score: number | null) => score === null ? l("Sem registro", "No entry") : `${score.toFixed(1)}/10`;
            const MW = 300, MH = 174, MPX = 22, MPY = 14, MBOT = 72;
            const mh = MH - MPY - MBOT;
            const n = monthlyHistory.length;
            const mxToX = (i: number) => MPX + (n > 1 ? (i / (n - 1)) : 0.5) * (MW - MPX * 2);
            const mVals = monthlyHistory.map(e => e.humor);
            const eVals = monthlyHistory.map(e => e.energia);
            const combinedVals = [...mVals, ...eVals];
            const mRawMin = Math.min(...combinedVals), mRawMax = Math.max(...combinedVals);
            const moodRawMin = Math.min(...mVals), moodRawMax = Math.max(...mVals);
            const mPad = Math.max(0.6, (mRawMax - mRawMin) * 0.25);
            const mMin = Math.max(1, mRawMin - mPad), mMax = Math.min(10, mRawMax + mPad);
            const mRange = mMax - mMin || 1;
            const mToY = (v: number) => MPY + mh - ((v - mMin) / mRange) * mh;

            const mLine = monthlyHistory.reduce((acc, e, i) => {
              const x = mxToX(i), y = mToY(e.humor);
              if (i === 0) return `M${x.toFixed(1)} ${y.toFixed(1)}`;
              const px = mxToX(i - 1), py = mToY(monthlyHistory[i - 1].humor);
              const cp = (x - px) * 0.45;
              return `${acc} C${(px + cp).toFixed(1)} ${py.toFixed(1)} ${(x - cp).toFixed(1)} ${y.toFixed(1)} ${x.toFixed(1)} ${y.toFixed(1)}`;
            }, '');
            const mEnergyLine = monthlyHistory.reduce((acc, e, i) => {
              const x = mxToX(i), y = mToY(e.energia);
              if (i === 0) return `M${x.toFixed(1)} ${y.toFixed(1)}`;
              const px = mxToX(i - 1), py = mToY(monthlyHistory[i - 1].energia);
              const cp = (x - px) * 0.45;
              return `${acc} C${(px + cp).toFixed(1)} ${py.toFixed(1)} ${(x - cp).toFixed(1)} ${y.toFixed(1)} ${x.toFixed(1)} ${y.toFixed(1)}`;
            }, '');
            const mArea = mLine
              + ` L${mxToX(n - 1).toFixed(1)} ${(MPY + mh).toFixed(1)} L${mxToX(0).toFixed(1)} ${(MPY + mh).toFixed(1)} Z`;

            const maxIdx = mVals.indexOf(moodRawMax);
            const minIdx = mVals.indexOf(moodRawMin);
            const lastIdx = n - 1;
            const keyIdxs = new Set([maxIdx, minIdx, lastIdx]);
            const tickStep = Math.max(1, Math.floor(n / 5));
            const tickIdxs = Array.from({ length: n }, (_, i) => i).filter(i => i % tickStep === 0 || i === lastIdx);

            return (
              <>
                <svg width="100%" viewBox={`0 0 ${MW} ${MH}`} style={{ overflow: "visible", display: "block" }}>
                  {[0.2, 0.5, 0.8].map(pct => {
                    const v = mMin + pct * mRange;
                    return <line key={pct} x1={MPX} x2={MW - MPX} y1={mToY(v)} y2={mToY(v)}
                      stroke="rgba(0,0,0,.055)" strokeWidth={0.7} strokeDasharray="3,3" />;
                  })}
                  <path d={mArea} fill="var(--accent-primary-a1)" />
                  <path d={mEnergyLine} fill="none" stroke="var(--olive)" strokeWidth="1.5" strokeDasharray="4,3" opacity={0.5} strokeLinecap="round" strokeLinejoin="round" />
                  <path d={mLine} fill="none" stroke="var(--accent-sage)" strokeWidth={1.8} strokeLinecap="round" strokeLinejoin="round" />

                  {monthlyHistory.map((e, i) => {
                    const x = mxToX(i), y = mToY(e.humor);
                    const isKey = keyIdxs.has(i);
                    const phase: MoodPhase = monthlyPointPhaseMap[e.date] ?? phaseFromMoodValue(e.humor);
                    const dotColor = PHASE_CONFIG[phase].color;
                    return (
                      <circle key={i} cx={x} cy={y} r={isKey ? 0 : 2.5}
                        fill={dotColor} stroke="white" strokeWidth={isKey ? 0 : 1} opacity={0.85} />
                    );
                  })}

                  {monthlyHistory.map((e, i) => {
                    if (!keyIdxs.has(i)) return null;
                    const x = mxToX(i), y = mToY(e.humor);
                    const emoji = getMoodFaceEmoji(e.humor);
                    return (
                      <g key={`key-${i}`}>
                        <text x={x} y={y + 6} textAnchor="middle" fontSize={15} style={{ userSelect: "none" }}>{emoji}</text>
                        <text x={x} y={y > MPY + mh / 2 ? y - 14 : y + 28} textAnchor="middle" fontSize={15} fill="var(--text-2)"
                          fontWeight="800" fontFamily="Plus Jakarta Sans, sans-serif">{e.humor.toFixed(1)}</text>
                      </g>
                    );
                  })}

                  {tickIdxs.map(i => {
                    const x = mxToX(i);
                    const dt = new Date(monthlyHistory[i].date + "T12:00:00");
                    const phase = monthlyPointPhaseMap[monthlyHistory[i].date] ?? phaseFromMoodValue(monthlyHistory[i].humor);
                    const primaryLabel = String(dt.getDate());
                    const secondaryLabel = DAY_NAMES[dt.getDay()];
                    return (
                      <g key={`tick-${i}`}>
                        <text x={x} y={MH - 42} textAnchor="middle" fontSize={15} fill="var(--text-2)"
                          fontWeight="800" fontFamily="Plus Jakarta Sans, sans-serif">{primaryLabel}</text>
                        <text x={x} y={MH - 24} textAnchor="middle" fontSize={15} fill="var(--text-2)"
                          fontWeight="600" fontFamily="Plus Jakarta Sans, sans-serif">{secondaryLabel}</text>
                        <text x={x} y={MH - 1} textAnchor="middle" fontSize={10} style={{ userSelect: "none" }}>{PHASE_CONFIG[phase].emoji}</text>
                      </g>
                    );
                  })}
                </svg>

                <div style={{ display: "flex", flexWrap: "wrap", justifyContent: "center", alignItems: "center", gap: 8, marginTop: 14 }}>
                  <span style={{ fontSize: 12, lineHeight: 1.4, fontWeight: 700, color: "#57423d" }}>{l("Médias na janela", "Window averages")}</span>
                  {[
                    { label: l("Humor", "Mood"), value: formatRecordedScore(monthlySummary.mood) },
                    { label: l("Energia", "Energy"), value: formatRecordedScore(monthlySummary.energy) },
                  ].map((item) => (
                    <span key={item.label} style={{ display: "inline-flex", alignItems: "baseline", gap: 7, padding: "8px 13px", borderRadius: 999, background: "#eff9f1", border: "1px solid #d8f0df", whiteSpace: "nowrap" }}>
                      <span style={{ fontSize: 12, lineHeight: 1.3, fontWeight: 700, color: "#254f36" }}>{item.label}</span>
                      <strong style={{ fontSize: 15, lineHeight: 1.2, fontWeight: 800, color: "#1d1b1a", fontVariantNumeric: "tabular-nums" }}>{item.value}</strong>
                    </span>
                  ))}
                </div>

                {(() => {
                  // Conta fases visíveis no período mensal
                  const phaseCounts = new Map<MoodPhase, number>();
                  monthlyHistory.forEach(e => {
                    const ph = monthlyPointPhaseMap[e.date] ?? phaseFromMoodValue(e.humor);
                    phaseCounts.set(ph, (phaseCounts.get(ph) ?? 0) + 1);
                  });
                  const topPhases = Array.from(phaseCounts.entries())
                    .sort((a, b) => b[1] - a[1])
                    .slice(0, 6);
                  return (
                    <div style={{
                      display: "flex",
                      gap: 8,
                      marginTop: 14,
                      justifyContent: "center",
                      alignItems: "center",
                      flexWrap: "wrap",
                      padding: "14px 12px",
                      borderRadius: 20,
                      background: "#fef8f6",
                      border: "1px solid #e7e1df",
                      boxSizing: "border-box",
                    }}>
                      {topPhases.map(([p, count]) => (
                        <button
                          key={p}
                          type="button"
                          onClick={() => setPhaseLegendOpen(true)}
                          style={{
                            appearance: "none",
                            WebkitAppearance: "none",
                            display: "inline-flex", alignItems: "center", gap: 7,
                            minHeight: 38,
                            fontSize: 12, lineHeight: 1.3, color: "#32302f", fontWeight: 800,
                            background: "#ffffff",
                            border: "1px solid #e7e1df",
                            padding: "8px 13px", borderRadius: 999,
                            cursor: "pointer",
                            fontFamily: "'Plus Jakarta Sans', sans-serif",
                            whiteSpace: "nowrap",
                          }}
                        >
                          <span aria-hidden="true">{PHASE_CONFIG[p].emoji}</span>
                          <span>{t(`phases.${p}.label`, PHASE_CONFIG[p].label)}</span>
                          <span style={{ color: "#57423d", fontWeight: 700, fontVariantNumeric: "tabular-nums" }}>{count} {count === 1 ? l("dia", "day") : l("dias", "days")}</span>
                        </button>
                      ))}
                      <button
                        type="button"
                        onClick={() => setPhaseLegendOpen(true)}
                        style={{
                          appearance: "none",
                          WebkitAppearance: "none",
                          display: "inline-flex", alignItems: "center", gap: 6,
                          minHeight: 38,
                          padding: "8px 16px", borderRadius: 999,
                          border: 0, background: "#3d674d", color: "#ffffff",
                          fontSize: 12, lineHeight: 1.3, fontWeight: 800,
                          cursor: "pointer", whiteSpace: "nowrap",
                          fontFamily: "'Plus Jakarta Sans', sans-serif",
                        }}
                      >
                        {t("phases.viewAllShort")} →
                      </button>
                    </div>
                  );
                })()}
                <p style={{ fontSize: 12, color: "var(--text-2)", textAlign: "center", margin: "8px 0 0", lineHeight: 1.5, fontStyle: "italic" }}>
                  {l(`${monthlyWindowDailyHistory.length} dia${monthlyWindowDailyHistory.length !== 1 ? "s" : ""} com registro · carinhas por humor, fase abaixo da data`, `${monthlyWindowDailyHistory.length} recorded day${monthlyWindowDailyHistory.length !== 1 ? "s" : ""} · faces show mood, phase appears below the date`)}
                </p>
              </>
            );
          })()}

          {homeChartMode === "forecast" && (() => {
            if (moodForecast.length !== 7 || energyForecast.length !== 7) {
              const DAY_NAMES_SHORT = ["Dom", "Seg", "Ter", "Qua", "Qui", "Sex", "Sáb"];
              const baseDay = new Date();
              const remaining = Math.max(1, 3 - aggregatedCheckinHistory.length);
              return (
                <>
                  <svg width="100%" viewBox="0 0 300 92" style={{ overflow: "visible", display: "block" }} aria-label={l("Gráfico de previsão dos próximos 7 dias", "Next 7 days forecast chart")}>
                    <line x1="22" y1="10" x2="22" y2="70" stroke="rgba(17,24,39,.10)" strokeWidth="1" />
                    <line x1="22" y1="70" x2="286" y2="70" stroke="rgba(17,24,39,.12)" strokeWidth="1" />
                    {[
                      { label: "10", y: 14 },
                      { label: "7", y: 32 },
                      { label: "4", y: 50 },
                      { label: "1", y: 68 },
                    ].map((tick) => (
                      <g key={tick.label}>
                        <text x="16" y={tick.y + 3} textAnchor="end" fontSize="8" fontWeight="700" fill="rgba(17,24,39,.42)">{tick.label}</text>
                        <line x1="22" x2="286" y1={tick.y} y2={tick.y} stroke="rgba(17,24,39,.07)" strokeWidth="1" strokeDasharray="3,3" />
                      </g>
                    ))}
                    {Array.from({ length: 7 }, (_, i) => {
                      const d = new Date(baseDay);
                      d.setDate(baseDay.getDate() + i + 1);
                      const x = 32 + (i / 6) * 244;
                      return (
                        <text key={i} x={x} y="85" textAnchor="middle" fontSize="8.5" fontWeight="600" fill="rgba(17,24,39,.5)">
                          {DAY_NAMES_SHORT[d.getDay()]}
                        </text>
                      );
                    })}
                  </svg>
                  <p style={{ margin: "8px 0 0", paddingTop: 8, borderTop: "1px solid rgba(17,24,39,.05)", fontSize: 11.5, color: "var(--text-3)", textAlign: "center", fontVariantNumeric: "tabular-nums" }}>
                    {l(
                      `Faltam ${remaining} ${remaining === 1 ? "dia" : "dias"} de check-in para projetar os próximos 7 dias.`,
                      `${remaining} more check-in ${remaining === 1 ? "day" : "days"} needed to estimate the next 7 days.`,
                    )}
                  </p>
                </>
              );
            }

            const DAY_NAMES = ["Dom","Seg","Ter","Qua","Qui","Sex","Sáb"];
            const today = new Date();
            const W = 300, H = 140, PX = 22, PY = 14;
            const BOTTOM_RESERVE = 44;
            const h = H - PY - BOTTOM_RESERVE;
            const combinedVals = [...moodForecast, ...energyForecast];
            const rawMin = Math.min(...combinedVals);
            const rawMax = Math.max(...combinedVals);
            const padding = Math.max(0.6, (rawMax - rawMin) * 0.3);
            const scaleMin = Math.max(1, rawMin - padding);
            const scaleMax = Math.min(10, rawMax + padding);
            const range = scaleMax - scaleMin || 1;
            const toX = (i: number) => PX + (i / 6) * (W - PX * 2);
            const toY = (v: number) => PY + h - ((v - scaleMin) / range) * h;

            const areaPath = moodForecast.map((v, i) => `${i === 0 ? 'M' : 'L'}${toX(i).toFixed(1)} ${toY(v).toFixed(1)}`).join(' ')
              + ` L${toX(6).toFixed(1)} ${(PY + h).toFixed(1)} L${toX(0).toFixed(1)} ${(PY + h).toFixed(1)} Z`;
            const linePath = moodForecast.reduce((acc, v, i) => {
              const x = toX(i), y = toY(v);
              if (i === 0) return `M${x.toFixed(1)} ${y.toFixed(1)}`;
              const px = toX(i - 1), py = toY(moodForecast[i - 1]);
              const cp = (x - px) * 0.45;
              return `${acc} C${(px + cp).toFixed(1)} ${py.toFixed(1)} ${(x - cp).toFixed(1)} ${y.toFixed(1)} ${x.toFixed(1)} ${y.toFixed(1)}`;
            }, '');
            const energyLinePath = energyForecast.reduce((acc, v, i) => {
              const x = toX(i), y = toY(v);
              if (i === 0) return `M${x.toFixed(1)} ${y.toFixed(1)}`;
              const px = toX(i - 1), py = toY(energyForecast[i - 1]);
              const cp = (x - px) * 0.45;
              return `${acc} C${(px + cp).toFixed(1)} ${py.toFixed(1)} ${(x - cp).toFixed(1)} ${y.toFixed(1)} ${x.toFixed(1)} ${y.toFixed(1)}`;
            }, '');

            return (
              <>
                <svg width="100%" viewBox={`0 0 ${W} ${H}`} style={{ overflow: "visible", display: "block" }}>
                  {[0.2, 0.5, 0.8].map(pct => {
                    const v = scaleMin + pct * range;
                    return <line key={pct} x1={PX} x2={W - PX} y1={toY(v)} y2={toY(v)}
                      stroke="rgba(0,0,0,.055)" strokeWidth={0.7} strokeDasharray="3,3" />;
                  })}
                  <path d={areaPath} fill="rgba(99,152,169,.08)" />
                  <path d={energyLinePath} fill="none" stroke="var(--olive)" strokeWidth="1.5" strokeDasharray="4,3" opacity={0.5} strokeLinecap="round" strokeLinejoin="round" />
                  <path d={linePath} fill="none" stroke="rgba(99,152,169,.45)" strokeWidth={2} strokeDasharray="6,3" strokeLinecap="round" strokeLinejoin="round" />
                  {moodForecast.map((val, i) => {
                    const x = toX(i), y = toY(val);
                    const d = new Date(today); d.setDate(today.getDate() + i + 1);
                    const dayName = DAY_NAMES[d.getDay()];
                    const phase = phaseFromMoodValue(val);
                    const emoji = getMoodFaceEmoji(val);
                    const scoreColor = PHASE_CONFIG[phase].color;
                    const midY = PY + h / 2;
                    const labelsAbove = y > midY;
                    const emojiY = labelsAbove ? y - 18 : y + 6;
                    const scoreY = labelsAbove ? y - 5 : y + 20;
                    return (
                      <g key={i}>
                        <circle cx={x} cy={y} r={3} fill={scoreColor} opacity={0.8} />
                        <text x={x} y={emojiY} textAnchor="middle" fontSize={13} style={{ userSelect: "none" }}>{emoji}</text>
                        <text x={x} y={scoreY} textAnchor="middle" fontSize={8.5} fill={scoreColor}
                          fontWeight="800" fontFamily="Plus Jakarta Sans, sans-serif">{val.toFixed(1)}</text>
                        <text x={x} y={H - 23} textAnchor="middle" fontSize={8.5} fill="var(--text-2)"
                          fontWeight="800" fontFamily="Plus Jakarta Sans, sans-serif">{d.getDate()}</text>
                        <text x={x} y={H - 13} textAnchor="middle" fontSize={7} fill="var(--text-3)"
                          fontWeight="600" fontFamily="Plus Jakarta Sans, sans-serif">{dayName}</text>
                        <text x={x} y={H - 1} textAnchor="middle" fontSize={10} style={{ userSelect: "none" }}>{PHASE_CONFIG[phase].emoji}</text>
                      </g>
                    );
                  })}
                </svg>
                {(() => {
                  const phaseCounts = new Map<MoodPhase, number>();
                  moodForecast.forEach(v => {
                    const ph = phaseFromMoodValue(v);
                    phaseCounts.set(ph, (phaseCounts.get(ph) ?? 0) + 1);
                  });
                  const topPhases = Array.from(phaseCounts.entries())
                    .sort((a, b) => b[1] - a[1])
                    .slice(0, 4);
                  return (
                    <div style={{
                      display: "flex",
                      gap: 8,
                      marginTop: 14,
                      justifyContent: "center",
                      alignItems: "center",
                      flexWrap: "wrap",
                      padding: "14px 12px",
                      borderRadius: 20,
                      background: "#fef8f6",
                      border: "1px solid #e7e1df",
                      boxSizing: "border-box",
                    }}>
                      {topPhases.map(([p, count]) => (
                        <button
                          key={p}
                          type="button"
                          onClick={() => setPhaseLegendOpen(true)}
                          style={{
                            appearance: "none",
                            WebkitAppearance: "none",
                            display: "inline-flex", alignItems: "center", gap: 7,
                            minHeight: 38,
                            fontSize: 12, lineHeight: 1.3, color: "#32302f", fontWeight: 800,
                            background: "#ffffff",
                            border: "1px solid #e7e1df",
                            padding: "8px 13px", borderRadius: 999,
                            cursor: "pointer",
                            fontFamily: "'Plus Jakarta Sans', sans-serif",
                            whiteSpace: "nowrap",
                          }}
                        >
                          <span aria-hidden="true">{PHASE_CONFIG[p].emoji}</span>
                          <span>{t(`phases.${p}.label`, PHASE_CONFIG[p].label)}</span>
                          <span style={{ color: "#57423d", fontWeight: 700, fontVariantNumeric: "tabular-nums" }}>{count} {count === 1 ? l("dia", "day") : l("dias", "days")}</span>
                        </button>
                      ))}
                      <button
                        type="button"
                        onClick={() => setPhaseLegendOpen(true)}
                        style={{
                          appearance: "none",
                          WebkitAppearance: "none",
                          display: "inline-flex", alignItems: "center", gap: 6,
                          minHeight: 38,
                          padding: "8px 16px", borderRadius: 999,
                          border: 0, background: "#3d674d", color: "#ffffff",
                          fontSize: 12, lineHeight: 1.3, fontWeight: 800,
                          cursor: "pointer", whiteSpace: "nowrap",
                          fontFamily: "'Plus Jakarta Sans', sans-serif",
                        }}
                      >
                        {t("phases.viewAllShort")} →
                      </button>
                    </div>
                  );
                })()}
                <p style={{ fontSize: 10, color: "var(--text-3)", textAlign: "center", margin: "8px 0 0", lineHeight: 1.5, fontStyle: "italic" }}>
                  {t("home.patternPrecision")}
                </p>
              </>
            );
          })()}

        </div>

          <div style={{ marginTop: 4, marginBottom: 12, display: "flex", justifyContent: "center" }}>
            <AuraButtonV2
              variant="primary"
              size="md"
              onClick={() => {
                tapHaptic();
                if (firstCheckinPending) { selectNextStep("checkin", "empty_state", "/checkin"); } else { selectNextStep("checkin", "reading", "/checkin"); }
              }}
            >
              {firstCheckinPending ? l("Fazer meu primeiro check-in", "Do my first check-in") : l("Check-in", "Check-in")}
            </AuraButtonV2>
          </div>

        <DailyPrioritiesCards
          dailyIntention={dailyIntention}
          currentMood={latestRecordedCheckin?.humor ?? null}
          currentEnergy={latestRecordedCheckin?.energia ?? null}
          cyclePhase={menstrualReport?.label ?? null}
        />

        {/* ── Presença sem cobrança ── */}
        {(state.checkinHistory || []).length > 0 && (
          <PresenceCard checkinHistory={state.checkinHistory || []} />
        )}

        <AdaptiveDayLine />
        <StateReportCard variant="compact" />

        {quickAccessSection}

        {/* ── Banner de notificação contextual ── */}
        <NotificationPromptBanner
          userId={pushUserId}
          checkinCount={(state.checkinHistory || []).length}
        />

        {/* ── Card compacto: Ritmo + Autonomia ── */}
        {(() => {
          const ins = state.autonomousInsight;
          const canonicalDecision = canonicalReading?.decision;
          const usesCanonicalDecision = Boolean(canonicalDecision);
          const currentCanonicalObservation = usesCanonicalDecision && homeCanonicalObservationIsToday(canonicalReading?.currentState.observedAt, dayContext.localDate);
          const rhythmWindow = homeRhythmHistoryWindow(aggregatedCheckinHistory);
          const hasInsight = Boolean(ins);
          const cfg = hasInsight ? (STATE_CONFIG[ins!.state] ?? STATE_CONFIG.stable) : STATE_CONFIG.stable;
          const score = hasInsight ? ins!.stabilityScore : cycleReport.stabilityScore;
          const isUrgent = hasInsight && score < 40;
          const visibleActions = !usesCanonicalDecision && !hasProactiveNudge && hasInsight
            ? visibleAutonomyActions
            : [];
          const primaryAction = visibleActions[0] ?? null;
          const hasCycleData = cycleReport.phase !== "insufficient_data";
          const rhythmCopy = usesCanonicalDecision
            ? canonicalDecision!.reason
            : hasInsight
            ? ins!.insight
            : hasCycleData
              ? t(`phases.${cycleReport.phase}.tip`, cycleReport.phaseTip)
              : l("Faça um check-in para a Airia calibrar seu ritmo de hoje.", "Do a check-in so Airia can calibrate today's rhythm.");

          return (
            <div style={{ position: "relative", overflow: "hidden", background: "#ffffff", border: `1px solid ${isUrgent ? cfg.color : phaseColor}33`, borderRadius: 24, padding: "20px 18px 20px 22px", marginBottom: 12, boxSizing: "border-box", width: "100%" }}>
              <div aria-hidden="true" style={{ position: "absolute", left: 0, top: 0, bottom: 0, width: 5, background: isUrgent ? cfg.color : phaseColor }} />
              <div>
                <div style={{ display: "flex", alignItems: "flex-start", justifyContent: "space-between", flexWrap: "wrap", gap: "12px 14px", marginBottom: 10 }}>
                  <div style={{ minWidth: 0 }}>
                    <span style={{ display: "block", fontSize: 12, lineHeight: 1.4, fontWeight: 800, letterSpacing: ".08em", textTransform: "uppercase", color: "#3d674d" }}>{currentCanonicalObservation ? t("home.rhythmToday") : l("Seu ritmo registrado", "Your recorded rhythm")}</span>
                    <div style={{ display: "flex", alignItems: "center", gap: 10, marginTop: 10, minWidth: 0 }}>
                      <span aria-hidden="true" style={{ fontSize: 28, lineHeight: 1, flexShrink: 0 }}>{hasCycleData ? cycleReport.phaseEmoji : mood.emoji}</span>
                      <div style={{ minWidth: 0 }}>
                        <p style={{ margin: 0, fontSize: 20, lineHeight: 1.3, fontWeight: 800, color: "#1d1b1a", overflowWrap: "anywhere" }}>
                          {hasCycleData
                            ? l(`${cycleReport.daysInPhase} dia${cycleReport.daysInPhase !== 1 ? "s" : ""} nesta fase`, `${cycleReport.daysInPhase} ${cycleReport.daysInPhase === 1 ? "day" : "days"} in this phase`)
                            : l("Ainda calibrando", "Still calibrating")}
                        </p>
                        {/* Quando check-in de hoje difere da fase de ciclo, mostra contexto */}
                        {hasCycleData && latestTodayCheckin && (
                          <p style={{ fontSize: 10, color: "var(--text-3)", margin: "2px 0 0", lineHeight: 1.4 }}>
                            {cycleReport.phase === "mixed"
                              ? l(`Check-in hoje: ${mood.emoji} ${mood.label} · padrão reflete 14 dias`, `Today's check-in: ${mood.emoji} ${mood.label} · pattern reflects 14 days`)
                              : l(`Check-in hoje: ${mood.emoji} ${mood.label}`, `Today's check-in: ${mood.emoji} ${mood.label}`)}
                          </p>
                        )}
                        {!hasCycleData && (
                          <p style={{ margin: "4px 0 0", fontSize: 12, lineHeight: 1.45, color: "#57423d" }}>
                            {l("A Home fica mais precisa depois do primeiro check-in", "Home becomes more accurate after your first check-in")}
                          </p>
                        )}
                      </div>
                    </div>
                  </div>
                  <div style={{ display: "flex", alignItems: "center", flexWrap: "wrap", gap: 8, minWidth: 0 }}>
                    <span style={{ display: "inline-flex", alignItems: "center", padding: "8px 13px", borderRadius: 999, background: "#eff9f1", border: "1px solid #d8f0df", color: "#254f36", fontSize: 12, lineHeight: 1.35, fontWeight: 800, fontVariantNumeric: "tabular-nums" }}>
                      {l(formatStabilityStatus(score), `Stability ${score >= 80 ? "very high" : score >= 60 ? "moderate" : score >= 40 ? "low" : score >= 20 ? "very low" : "critical"} · ${score}/100`)}
                    </span>
                    <button
                      type="button"
                      className="home-touch-button"
                      onClick={() => setAutonomyExpanded(!autonomyExpanded)}
                      aria-label={autonomyExpanded ? l("Recolher detalhes do ritmo", "Collapse rhythm details") : l("Ver detalhes do ritmo", "View rhythm details")}
                      title={autonomyExpanded ? l("Recolher detalhes", "Collapse details") : l("Ver detalhes", "View details")}
                      style={{
                        appearance: "none",
                        WebkitAppearance: "none",
                        display: "grid",
                        placeItems: "center",
                        width: 44,
                        height: 44,
                        flexShrink: 0,
                        borderRadius: "50%",
                        border: "1px solid #e7e1df",
                        background: "#fef8f6",
                        cursor: "pointer",
                        padding: 0,
                      }}
                    >
                      <svg
                        width="14"
                        height="14"
                        viewBox="0 0 24 24"
                        fill="none"
                        stroke="var(--text-3)"
                        strokeWidth="2"
                        style={{ transform: autonomyExpanded ? "rotate(180deg)" : "rotate(0deg)", transition: "transform .18s ease" }}
                      >
                        <polyline points="6 9 12 15 18 9" />
                      </svg>
                    </button>
                  </div>
                </div>

                <p style={{ margin: "12px 0 0", fontSize: 14, lineHeight: 1.6, color: "#32302f" }}>
                  {rhythmCopy}
                </p>
                <p style={{ margin: "6px 0 0", fontSize: 11, color: "var(--text-3)", lineHeight: 1.5 }}>
                  {l(...homeRhythmWindowCopy(rhythmWindow))}
                </p>

                {isUrgent && (
                  <div className="home-cycle-warning">
                    <p className="home-cycle-warning-text">
                      {t("home.stabilityWarning")}
                    </p>
                  </div>
                )}

                {usesCanonicalDecision && canonicalDecision?.requiresConfirmation ? (
                  <AuraButtonV2
                    variant="primary"
                    size="md"
                    onClick={() => void acceptCanonicalDecision()}
                    disabled={canonicalFeedbackPending}
                    style={{ width: "100%", minHeight: 44, marginTop: 12 }}
                  >
                    {canonicalDecision.title}
                  </AuraButtonV2>
                ) : primaryAction ? (
                  <AuraButtonV2
                    variant="primary"
                    size="md"
                    onClick={() => void acceptHomeAction(primaryAction)}
                    style={{ width: "100%", minHeight: 44, marginTop: 12 }}
                  >
                    {l("Colocar nas minhas próximas ações", "Add to my next actions")}
                  </AuraButtonV2>
                ) : (
                  <AuraButtonV2
                    variant="outline"
                    size="md"
                    onClick={() => navigate(hasCycleData ? "/insights" : "/checkin")}
                    style={{ width: "100%", minHeight: 44, marginTop: 12 }}
                  >
                    {hasCycleData ? l("Ver padrões", "View patterns") : l("Fazer check-in", "Do a check-in")}
                  </AuraButtonV2>
                )}

                {autonomyExpanded && (
                  <div className="home-ai-card-body" style={{ padding: "12px 0 0" }}>
                    {hasCycleData && (
                      <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(104px, 1fr))", gap: 10, marginBottom: 14 }}>
                        {[
                          { label: l("Humor · registros", "Mood · entries"), val: cycleReport.avgMood7d, color: "var(--accent-sage)" },
                          { label: l("Energia · registros", "Energy · entries"), val: cycleReport.avgEnergy7d, color: "var(--accent-sky)" },
                          ...(cycleReport.avgSleep7d ? [{ label: l("Sono · registros", "Sleep · entries"), val: cycleReport.avgSleep7d, color: "var(--accent-peach)" }] : []),
                        ].map(m => (
                          <div key={m.label} style={{ minWidth: 0, padding: "14px 14px 12px", borderRadius: 18, background: "#fef8f6", border: "1px solid #e7e1df", boxSizing: "border-box" }}>
                            <p style={{ margin: 0, fontSize: 11, lineHeight: 1.4, fontWeight: 800, letterSpacing: ".05em", textTransform: "uppercase", color: "#57423d", overflowWrap: "anywhere" }}>{m.label}</p>
                            <p style={{ margin: "8px 0 0", display: "flex", alignItems: "baseline", gap: 5, whiteSpace: "nowrap" }}>
                              <strong style={{ fontSize: 22, lineHeight: 1.15, fontWeight: 800, color: "#1d1b1a", fontVariantNumeric: "tabular-nums" }}>{m.val.toFixed(1)}</strong>
                              <span style={{ fontSize: 12, lineHeight: 1.3, fontWeight: 700, color: "#57423d" }}>/ 10</span>
                            </p>
                            <div aria-hidden="true" style={{ height: 6, marginTop: 10, borderRadius: 999, background: "#e7e1df", overflow: "hidden" }}>
                              <div style={{ height: "100%", borderRadius: 999, background: m.color, width: `${Math.min(100, Math.max(0, (m.val / 10) * 100))}%` }} />
                            </div>
                          </div>
                        ))}
                      </div>
                    )}

                    {hasInsight && ins!.pattern && (
                      <p style={{ fontSize: 11, color: "var(--text-3)", lineHeight: 1.5, margin: "0 0 10px" }}>
                        {ins!.pattern}
                      </p>
                    )}

                    {visibleActions.length > 0 && (
                      <div style={{ display: "flex", flexDirection: "column", gap: 6 }}>
                        <p style={{ fontSize: 9, fontWeight: 800, letterSpacing: ".12em", textTransform: "uppercase", color: "var(--text-3)", margin: 0 }}>
                          {t("home.nextMoves")}
                        </p>
                        {visibleActions.slice(0, 2).map((action) => {
                          const routeState = buildGoalSuggestionRouteState(`${action.title} ${action.why}`, state.goals || []);
                          return (
                            <div key={action.title} style={{
                              display: "flex", alignItems: "center", gap: 8,
                              padding: "8px 10px", borderRadius: 10,
                              background: "rgba(255,255,255,.62)",
                              border: `1px solid ${cfg.color}30`,
                            }}>
                              <div
                                style={{ flex: 1, minWidth: 0, cursor: routeState ? "pointer" : "default" }}
                                onClick={() => routeState && navigate("/goals", { state: routeState })}
                              >
                                <p style={{ fontSize: 12, fontWeight: 700, color: "var(--text-1)", margin: 0 }}>{polishHomeActionTitle(action.title)}</p>
                                <p style={{ fontSize: 10, color: "var(--text-3)", margin: "1px 0 0" }}>{action.category} · {action.why}</p>
                              </div>
                              <button
                                className="home-touch-button"
                                onClick={(event) => {
                                  event.stopPropagation();
                                  void acceptHomeAction(action);
                                }}
              aria-label={t("home.addToNextActions")}
              title={t("home.addToNextActions")}
                              >
                                +
                              </button>
                              <button
                                className="home-touch-button"
                                onClick={(event) => {
                                  event.stopPropagation();
                                  recordHomeAutonomyFeedback(action.title, "done");
                                  setAddedActionTitles(prev => new Set([...prev, action.title]));
                                }}
                                aria-label="Marcar como cumprido"
                                title="Marcar como cumprido"
                              >
                                ✓
                              </button>
                              <button
                                className="home-touch-button"
                                onClick={(event) => {
                                  event.stopPropagation();
                                  recordHomeAutonomyFeedback(action.title, "dismissed");
                                  const remaining = ins!.actions.filter(
                                    a => !skippedActionTitles.has(a.title) && !addedActionTitles.has(a.title) && !isHomeAutonomyActionBlocked(a.title) && a.title !== action.title
                                  );
                                  if (remaining.length === 0) {
                                    setSkippedActionTitles(new Set());
                                  } else {
                                    setSkippedActionTitles(prev => new Set([...prev, action.title]));
                                  }
                                }}
              aria-label={t("home.replaceSuggestion")}
              title={t("home.replaceSuggestion")}
                              >
                                ↻
                              </button>
                            </div>
                          );
                        })}
                      </div>
                    )}
                  </div>
                )}
              </div>
            </div>
          );
        })()}

        {/* ── Relatório semanal (domingo / segunda cedo) ────────── */}
        {weeklyReport && (() => {
          const { weekKey, avgMood, avgEnergy, avgSleep, dominantPhase, topFactor, moodTrend, count } = weeklyReport;
          const PHASE_LABEL: Record<string, string> = {
            "voo-alto": "Voo Alto", "fluindo": "Fluindo", "estavel": "Estável",
            "desacelerando": "Desacelerando", "recolhimento": "Recolhimento",
            "pausa": "Pausa", "retomada": "Retomada", "turbulencia": "Turbulência",
          };
          const FACTOR_LABEL: Record<string, string> = {
            exercicio: "Exercício", sono_bom: "Sono bom", meditacao: "Meditação",
            alimentacao: "Alimentação", social: "Convívio social", trabalho_intenso: "Trabalho intenso",
            conflito: "Conflito", ciclo: "Ciclo", cansaco: "Cansaço", ansiedade: "Ansiedade",
          };
          const trendIcon = moodTrend === "up" ? "📈" : moodTrend === "down" ? "📉" : "➡️";
          const trendText = moodTrend === "up" ? "humor subiu" : moodTrend === "down" ? "humor caiu" : "humor estável";
          return (
            <div style={{
              background: "linear-gradient(135deg, var(--phase-accent-soft) 0%, color-mix(in srgb, var(--phase-ambient-secondary) 16%, transparent) 100%)",
              border: "1.5px solid var(--phase-border)",
              borderLeft: "4px solid var(--phase-accent-solid)",
              borderRadius: 16, padding: "14px 16px", marginBottom: 12,
              boxShadow: "0 4px 16px color-mix(in srgb, var(--phase-accent) 14%, transparent)",
            }}>
              <div style={{ display: "flex", alignItems: "flex-start", justifyContent: "space-between", marginBottom: 10 }}>
                <div>
                  <p style={{ fontWeight: 700, fontSize: 13, color: "var(--text-1)", margin: "0 0 2px" }}>
                    {t("home.weeklySummary")}
                  </p>
                  <p style={{ fontSize: 11, color: "var(--text-3)", margin: 0 }}>
                    {count} check-ins registrados
                  </p>
                </div>
                <button
                  onClick={() => {
                    localStorage.setItem(`airia_weekly_report_dismissed_${weekKey}`, "1");
                    // force re-render via state trick — navigate then back would work, but simpler:
                    window.dispatchEvent(new Event("airia-weekly-dismissed"));
                  }}
                  style={{ background: "none", border: "none", cursor: "pointer", color: "var(--text-3)", padding: 2 }}
                >✕</button>
              </div>
              <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: "8px 16px" }}>
                <div>
                  <p style={{ fontSize: 11, color: "var(--text-3)", margin: "0 0 2px" }}>{t("home.averageMood")}</p>
                  <p style={{ fontSize: 15, fontWeight: 700, color: "var(--text-1)", margin: 0 }}>
                    {avgMood.toFixed(1)}<span style={{ fontSize: 11, color: "var(--text-3)", fontWeight: 400 }}>/10</span>
                    {" "}{trendIcon}
                  </p>
                  <p style={{ fontSize: 10, color: "var(--text-3)", margin: "1px 0 0" }}>{trendText}</p>
                </div>
                <div>
                    <p style={{ fontSize: 11, color: "var(--text-3)", margin: "0 0 2px" }}>{t("home.averageEnergy")}</p>
                  <p style={{ fontSize: 15, fontWeight: 700, color: "var(--text-1)", margin: 0 }}>
                    {avgEnergy.toFixed(1)}<span style={{ fontSize: 11, color: "var(--text-3)", fontWeight: 400 }}>/10</span>
                  </p>
                </div>
                {dominantPhase && (
                  <div>
                    <p style={{ fontSize: 11, color: "var(--text-3)", margin: "0 0 2px" }}>Fase dominante</p>
                    <p style={{ fontSize: 13, fontWeight: 600, color: "var(--text-1)", margin: 0 }}>
                      {PHASE_LABEL[dominantPhase] ?? dominantPhase}
                    </p>
                  </div>
                )}
                {avgSleep !== null && (
                  <div>
                    <p style={{ fontSize: 11, color: "var(--text-3)", margin: "0 0 2px" }}>{t("home.averageSleep")}</p>
                    <p style={{ fontSize: 13, fontWeight: 600, color: "var(--text-1)", margin: 0 }}>
                      {avgSleep.toFixed(1)}h
                    </p>
                  </div>
                )}
              </div>
              {topFactor && (
                <div style={{ marginTop: 10, padding: "8px 10px", background: "var(--accent-primary-a1)", borderRadius: 10 }}>
                  <p style={{ fontSize: 11, color: "var(--text-3)", margin: "0 0 2px" }}>Fator mais presente</p>
                  <p style={{ fontSize: 13, fontWeight: 600, color: "var(--text-1)", margin: 0 }}>
                    {FACTOR_LABEL[topFactor] ?? topFactor}
                  </p>
                </div>
              )}
              <button
                onClick={() => navigate("/insights")}
                style={{
                  marginTop: 12, display: "block", width: "100%", padding: "8px 0",
                  background: "var(--phase-accent-soft)", border: "1px solid var(--phase-border)",
                  borderRadius: 10, fontSize: 12, fontWeight: 700, color: "var(--phase-accent-text)",
                  cursor: "pointer",
                }}
              >
                {t("home.fullPatterns")}
              </button>
            </div>
          );
        })()}

        {/* ── Nudge proativo da Airia ──────────────────────────── */}
        {state.proactiveNudge && !hasCanonicalDecision && (() => {
          const nudge = state.proactiveNudge!;
          const colorMap = {
            checkin_missing: "#F3B08C",
            goal_stagnant:   "var(--accent-sky)",
            inbox_overdue:   "var(--accent-sage)",
            weekly_review:   "var(--accent-sage)",
            phase_warning:   "var(--accent-peach)",
          };
          const color = colorMap[nudge.type] ?? "#F3B08C";
          return (
            <div style={{
              backdropFilter: "blur(16px)", WebkitBackdropFilter: "blur(16px)",
              background: "rgba(255,255,255,0.65)",
              border: `1.5px solid ${color}40`,
              borderLeft: `4px solid ${color}`,
              borderRadius: 16, padding: "12px 14px", marginBottom: 12,
              boxShadow: `0 4px 16px ${color}18`,
            }}>
              <div style={{ display: "flex", alignItems: "flex-start", gap: 10 }}>
                <div style={{ flex: 1 }}>
                  <p style={{ fontWeight: 700, fontSize: 13, color: "var(--text-1)", margin: "0 0 3px" }}>
                    {nudge.title}
                  </p>
                  <p style={{ fontSize: 12, color: "var(--text-2)", margin: "0 0 10px", lineHeight: 1.5 }}>
                    {nudge.message}
                  </p>
                  {nudge.action && (
                    <AuraButtonV2
                      variant="primary"
                      size="sm"
                      onClick={() => {
                        if (nudge.type === "weekly_review") {
                          localStorage.setItem("aura_last_weekly_review", new Date().toISOString());
                        }
                        dismissProactiveNudgeForToday(nudge);
                        setProactiveNudge(null);
                        navigate(nudge.action!.path);
                      }}
                      style={{ borderRadius: 10 }}
                    >
                      {nudge.action.label}
                    </AuraButtonV2>
                  )}
                </div>
                <button
                  onClick={() => {
                    dismissProactiveNudgeForToday(nudge);
                    setProactiveNudge(null);
                  }}
                  style={{ background: "none", border: "none", cursor: "pointer", color: "var(--text-3)", padding: 2, flexShrink: 0 }}
                >
                  ✕
                </button>
              </div>
            </div>
          );
        })()}

        {/* ── Como está seu dia? — card de pressão, oculto em fase baixa ── */}
        {!density.hidePressureCards && (
        <div className="aura-card" style={{ marginBottom: "calc(var(--a))", padding: "14px" }}>
          <div style={{ display: "flex", alignItems: "center", gap: 6, marginBottom: 12 }}>
            <span style={{ fontSize: 15 }}>♡</span>
              <p style={{ fontSize: 13, fontWeight: 800, color: "var(--accent-peach-ink)", margin: 0 }}>{t("home.howIsYourDay")}</p>
          </div>
          <div style={{ display: "flex", flexDirection: "column", gap: 7 }}>
                <Stat label={t("home.checkinsToday")} value={todayCheckinData.length} accent="sky" />
            <div style={{ height: 1, background: "var(--warm-border)" }} />
                <Stat label={t("home.activeGoals")} value={activeGoalCount} accent="sage" />
            <div style={{ height: 1, background: "var(--warm-border)" }} />
            <Stat label={t("home.nextActions")} value={pendingGoalActionCount} accent="peach" />
          </div>
          <div style={{ marginTop: 12, padding: "10px 12px", background: "rgba(197,165,147,.06)", borderRadius: 10, border: "1px solid var(--accent-peach-a5)" }}>
            {homeAiLoading ? (
              <>
                <div style={{ height: 10, width: "40%", background: "var(--accent-peach-a3)", borderRadius: 6, marginBottom: 8 }} />
                <div style={{ height: 9, width: "90%", background: "rgba(0,0,0,.05)", borderRadius: 5, marginBottom: 5 }} />
                <div style={{ height: 9, width: "70%", background: "rgba(0,0,0,.05)", borderRadius: 5 }} />
              </>
            ) : motivacionalFinal ? (
              <>
                <div style={{ display: "flex", alignItems: "center", gap: 6, marginBottom: 3 }}>
              <p style={{ fontSize: 11, fontWeight: 700, color: "var(--accent-peach-ink)", margin: 0 }}>{t("home.auraSays")}</p>
                  <span style={{ fontSize: 9, background: "var(--accent-peach-a3)", color: "var(--accent-peach-ink)", borderRadius: 999, padding: "1px 6px", fontWeight: 700 }}>IA</span>
                </div>
                <p style={{ fontSize: 12, color: "var(--text-2)", margin: 0, lineHeight: 1.6, fontStyle: "italic" }}>{motivacionalFinal}</p>
              </>
            ) : (
              <p style={{ fontSize: 11, color: "var(--text-3)", margin: 0, fontStyle: "italic", textAlign: "center" }}>
                {t("home.personalizedAfterCheckin")}
              </p>
            )}
          </div>
        </div>
        )}

        {/* ── Alertas Importantes ── */}
        {importantAlerts.filter(a => !dismissedAlerts.has(a.key)).length > 0 && (
          <Card surface="panel" style={{ border: "1.5px solid rgba(161,140,120,.3)" }}>
            <div className="home-panel-header">
              <div style={{ display: "flex", alignItems: "center", gap: 6 }}>
                <p className="home-panel-title" style={{ color: "var(--earth-11)" }}>
                  {t("home.alertsTitle")}
                </p>
              </div>
            </div>
            <div className="home-panel-body" style={{ display: "flex", flexDirection: "column", gap: 6 }}>
              {importantAlerts.filter(a => !dismissedAlerts.has(a.key)).map((alert) => {
                const cfg = IMPORTANT_ALERT_CONFIG[alert.tone];
                return (
                  <div
                    key={alert.key}
                    className="home-soft-row"
                    style={{
                      alignItems: "flex-start",
                      gap: 10,
                      background: cfg.bg,
                      border: `1px solid ${cfg.border}`,
                      padding: "11px 12px",
                    }}
                  >
                    <span style={{ fontSize: 14, flexShrink: 0 }}>{cfg.emoji}</span>
                    <div style={{ flex: 1, minWidth: 0 }}>
                      <p style={{ fontSize: 12, fontWeight: 700, color: cfg.accent, margin: "0 0 4px" }}>{alert.title}</p>
                      <p style={{ fontSize: 12, color: "var(--text-2)", margin: 0, lineHeight: 1.5 }}>{alert.description}</p>
                      {alert.context && (
                        <p style={{ fontSize: 10.5, color: "var(--text-3)", margin: "7px 0 0", lineHeight: 1.45 }}>
                          {alert.context}
                        </p>
                      )}
                      {alert.actionPath && alert.actionLabel && (
                        <button
                          onClick={() => navigate(alert.actionPath!)}
                          style={{
                            marginTop: 8,
                            border: "none",
                            background: "transparent",
                            padding: 0,
                            cursor: "pointer",
                            color: cfg.accent,
                            fontSize: 11,
                            fontWeight: 700,
                          }}
                        >
                          {alert.actionLabel} →
                        </button>
                      )}
                    </div>
                    <button
                      className="home-touch-button"
                      type="button"
                      onClick={() => {
                        setDismissedAlerts(prev => new Set([...prev, alert.key]));
                      }}
                      title={l("Dispensar alerta", "Dismiss alert")}
                      aria-label={l("Dispensar alerta", "Dismiss alert")}
                      style={{
                        width: 18, height: 18, borderRadius: "50%",
                        border: "none",
                        background: "transparent",
                        cursor: "pointer",
                        display: "flex", alignItems: "center", justifyContent: "center",
                        flexShrink: 0,
                        marginLeft: "auto",
                      }}
                    >
                      <svg width="9" height="9" viewBox="0 0 24 24" fill="none" stroke="var(--text-3)" strokeWidth="2" strokeLinecap="round">
                        <line x1="18" y1="6" x2="6" y2="18" />
                        <line x1="6" y1="6" x2="18" y2="18" />
                      </svg>
                    </button>
                  </div>
                );
              })}
            </div>
          </Card>
        )}

      </div>
      <PhaseLegendSheet
        open={phaseLegendOpen}
        onClose={() => setPhaseLegendOpen(false)}
        currentPhase={cycleReport.phase}
      />
      <PresenceAnchorSheet
        open={anchorOpen}
        onClose={() => setAnchorOpen(false)}
      />
      <FirstDayTour
        open={tourOpen}
        onDismiss={() => {
          markFirstDayTourSeen(pushUserId || state.email || null);
          setTourOpen(false);
        }}
      />
    </div>
    </>
  );
}
