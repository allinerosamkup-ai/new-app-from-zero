// Insights Page v4 — Analytics profundo + Line chart + Correlações + Export + Relatório mensal
import { AuraButtonV2 } from "../components/editorial/AuraButtonV2";
import { useEffect, useMemo, useRef, useState } from "react";
import { useTranslation } from "react-i18next";
import { useNavigate } from "react-router-dom";
import { useAuraStore } from "../features/aura/store";
import { api } from "../lib/api";
import { trackProductEvent } from "../lib/track";
import { useToast } from "../components/Toast";
import { SafetyProtocolCard } from "../components/aura/SafetyProtocolCard";
import {
  localizeAiriaCapacityReason,
  localizeVisibleConcreteAction,
  sendAiriaDecisionFeedback,
  useAiriaReading,
} from "../lib/airia-reading";
import { computeConsistencyScore, computeMoodCycle, computePhaseHistory, getPhaseColor, PHASE_CONFIG } from "../utils/mood-cycle-engine";
import { PhaseLegendSheet } from "../components/PhaseLegendSheet";
import { AiriaMascot } from "../components/airia/AiriaMascot";
import { buildPeriodReportData, resolvePeriodRange, type PeriodPreset } from "../utils/period-report";
import { getLocalDateKey, normalizeDateKey } from "../utils/day-context";
import { computeFlowInsights, getFlowSessions } from "../features/aura/presence-flow";
import { ClipboardCheck, Network, Sparkles } from "lucide-react";
import {
  buildInsightActionDecision,
  buildTemporalRhythmSignal,
  buildWeekdayChartData,
  formatEstimatedMenstrualPhase,
  type InsightActionDecision,
} from "./insights-page.helpers";
import {
  buildFactorAssociations,
  buildMoodReportEvidence,
  buildNumericAssociation,
  classifyStability,
} from "./mood-reporting";
import { buildInitialPattern } from "./initial-pattern";
import { WeeklyShareCard } from "../components/WeeklyShareCard";
import { EnergyMoodPatterns } from "../components/airia/EnergyMoodPatterns";
import { StateReportCard } from "../components/airia/StateReportCard";
import { resolveIntlLocale, useLocalizedCopy } from "../i18n";
import { motion } from "framer-motion";
import { AnimatedScore } from "../components/airia/AnimatedScore";
import { blurFade, blurFadeTransition, staggerDelay } from "../lib/motion-tokens";
import "../styles/aura.css";
import "../styles/editorial.css";

type AiInsight = { insight: string; action: string; category: string; actionTitle: string };
type InsightPhase = "idle" | "loading" | "done";
type WeeklyInsightsResponse = {
  insights: {
    aiAnalysis: string;
    recommendations: Array<{
      category: "planning" | "self-care" | "social";
      text: string;
      priority: "high" | "medium" | "low";
    }>;
    weeklyQuestion?: string;
    highlights?: string[];
  };
};

const CAT_COLOR: Record<string, string> = {
  energia: "var(--atomic-tangerine)",
  humor: "var(--sweet-mint)",
  rotina: "var(--atomic-tangerine)",
  autocuidado: "var(--sweet-mint)",
};

const STAT_ACCENT: Record<string, string> = {
  Humor: "var(--accent-sage)",
  Energia: "var(--accent-sky)",
  "Check-ins": "var(--accent-peach)",
};

const toPoint = (angle: number, r: number, cx = 180, cy = 150) => ({
  x: cx + r * Math.cos(angle),
  y: cy + r * Math.sin(angle),
});

const harmonyAngles = Array.from(
  { length: 6 },
  (_, i) => -Math.PI / 2 + (2 * Math.PI * i) / 6
);

function toLocalNoon(dateKey: string): Date {
  return new Date(`${normalizeDateKey(dateKey)}T12:00:00`);
}

function formatPhaseHistoryRange(startDate: string, endDate: string, locale: string) {
  const phaseHistoryDateFormatter = new Intl.DateTimeFormat(locale, { day: "2-digit", month: "2-digit" });
  const start = phaseHistoryDateFormatter.format(toLocalNoon(startDate));
  const end = phaseHistoryDateFormatter.format(toLocalNoon(endDate));
  return start === end ? start : `${start}-${end}`;
}

function polygonPoints(r: number): string {
  return harmonyAngles
    .map((angle) => {
      const point = toPoint(angle, r);
      return `${point.x},${point.y}`;
    })
    .join(" ");
}

// ── SVG Line Chart ─────────────────────────────────────────────────
// Gráfico completo Stitch: faixa mint 7+ positivo atrás das linhas,
// humor sólido, energia tracejada e tooltip ao tocar num ponto.
function MoodLineChart({ data }: { data: Array<{ date: string; humor: number; energia: number }> }) {
  const { i18n } = useTranslation();
  const l = useLocalizedCopy();
  const locale = resolveIntlLocale(i18n.language);
  const shortDate = new Intl.DateTimeFormat(locale, { day: "numeric", month: "numeric" });
  const weekdayFmt = new Intl.DateTimeFormat(locale, { weekday: "short" });
  const sorted = [...data].sort((a, b) => a.date.localeCompare(b.date));
  const [selected, setSelected] = useState<number | null>(null);
  const W = 320, H = 150, PX = 28, PY = 26, PB = 18;
  const w = W - PX * 2, h = H - PY - PB;
  const toY = (v: number) => PY + h - (v / 10) * h;
  const toX = (i: number) => sorted.length === 1 ? PX + w / 2 : PX + (i / (sorted.length - 1)) * w;
  const activeIdx = sorted.length === 0 ? -1 : Math.min(selected ?? sorted.length - 1, sorted.length - 1);
  const active = activeIdx >= 0 ? sorted[activeIdx] : null;
  const tooltipLabel = active
    ? `${weekdayFmt.format(new Date(active.date + "T12:00:00")).replace(".", "")} · ${l("Humor", "Mood")} ${active.humor} · ${l("Energia", "Energy")} ${active.energia}`
    : "";
  const tooltipW = Math.max(118, tooltipLabel.length * 5.6);
  const tooltipX = active ? Math.min(Math.max(toX(activeIdx) - tooltipW / 2, PX - 8), W - PX - tooltipW + 8) : 0;

  const humorPath = sorted.map((d, i) => `${i === 0 ? "M" : "L"}${toX(i).toFixed(1)} ${toY(d.humor).toFixed(1)}`).join(" ");
  const energyPath = sorted.map((d, i) => `${i === 0 ? "M" : "L"}${toX(i).toFixed(1)} ${toY(d.energia).toFixed(1)}`).join(" ");
  const xIdxs = sorted.length === 0 ? [] : [...new Set([0, Math.floor((sorted.length - 1) / 3), Math.floor((2 * (sorted.length - 1)) / 3), sorted.length - 1])];

  return (
    <div>
      <svg width="100%" viewBox={`0 0 ${W} ${H}`} style={{ overflow: "visible", display: "block" }} role="img" aria-label={l("Gráfico de humor e energia", "Mood and energy chart")}>
        {/* faixa 7+ positivo */}
        <rect x={PX} y={toY(10)} width={w} height={toY(7) - toY(10)} rx={6} fill="#d8f0df" opacity={0.75} />
        <line x1={PX} x2={W - PX} y1={toY(7)} y2={toY(7)} stroke="#D8B7C8" strokeWidth={1} strokeDasharray="4,3" />
        {[10, 7, 5, 3].map((v) => (
          <text key={v} x={PX - 5} y={toY(v) + 3} textAnchor="end" fontSize={8.5} fill="#57423d" fontFamily="Nunito, sans-serif">{v}</text>
        ))}
        {sorted.length >= 2 && (
          <>
            <path d={energyPath} fill="none" stroke="#8b716c" strokeWidth={1.6} strokeLinecap="round" strokeLinejoin="round" strokeDasharray="4,3" />
            <path d={humorPath} fill="none" stroke="#1d1b1a" strokeWidth={2.4} strokeLinecap="round" strokeLinejoin="round" />
          </>
        )}
        {active && (
          <line x1={toX(activeIdx)} x2={toX(activeIdx)} y1={toY(Math.max(active.humor, active.energia))} y2={PY + h} stroke="#C98A9B" strokeWidth={1} strokeDasharray="3,3" />
        )}
        {sorted.map((d, i) => (
          <g key={`${d.date}-${i}`}>
            <circle cx={toX(i)} cy={toY(d.energia)} r={2} fill="#8b716c" />
            <circle cx={toX(i)} cy={toY(d.humor)} r={i === activeIdx ? 4.5 : 2.6} fill={i === activeIdx ? "#C98A9B" : "#1d1b1a"} stroke="#fff" strokeWidth={i === activeIdx ? 1.6 : 0} />
            <circle
              cx={toX(i)} cy={toY(d.humor)} r={13} fill="transparent"
              style={{ cursor: "pointer" }}
              onClick={() => setSelected(i)}
            >
              <title>{`${weekdayFmt.format(new Date(d.date + "T12:00:00")).replace(".", "")} · ${l("Humor", "Mood")} ${d.humor} · ${l("Energia", "Energy")} ${d.energia}`}</title>
            </circle>
          </g>
        ))}
        {active && (
          <g pointerEvents="none">
            <rect x={tooltipX} y={2} width={tooltipW} height={19} rx={9.5} fill="#7A4658" />
            <text x={tooltipX + tooltipW / 2} y={14.5} textAnchor="middle" fontSize={9} fontWeight={700} fill="#ffffff" fontFamily="Nunito, sans-serif">{tooltipLabel}</text>
          </g>
        )}
        {xIdxs.map((i) => (
          <text key={i} x={toX(i)} y={H - 3} textAnchor="middle" fontSize={8.5} fontWeight={i === sorted.length - 1 ? 800 : 500} fill="#57423d" fontFamily="Nunito, sans-serif">
            {i === sorted.length - 1 ? l("Hoje", "Today") : shortDate.format(new Date(sorted[i].date + "T12:00:00"))}
          </text>
        ))}
      </svg>
      <div style={{ display: "flex", gap: 18, marginTop: 4, fontSize: 12, color: "#57423d", fontWeight: 600 }}>
        <span><span aria-hidden="true" style={{ display: "inline-block", width: 16, borderTop: "2.4px solid #1d1b1a", verticalAlign: "middle", marginRight: 6 }} />{l("Humor", "Mood")}</span>
        <span><span aria-hidden="true" style={{ display: "inline-block", width: 16, borderTop: "2px dashed #8b716c", verticalAlign: "middle", marginRight: 6 }} />{l("Energia", "Energy")}</span>
      </div>
    </div>
  );
}

const dateInputStyle = {
  marginLeft: 6,
  minHeight: 34,
  padding: "0 10px",
  borderRadius: 999,
  border: "1.5px solid var(--warm-border-2)",
  background: "rgba(255,255,255,.72)",
  fontSize: 12,
  color: "var(--text-1)",
} as const;

export function InsightsPage() {
  const { t, i18n } = useTranslation();
  const l = useLocalizedCopy();
  const { state, refreshData } = useAuraStore();
  const { reading: canonicalReading, reload: reloadCanonicalReading } = useAiriaReading();

  const navigate = useNavigate();
  const { showError, showSuccess } = useToast();
  const locale = resolveIntlLocale(i18n.language);
  const phaseLabel = (phase: string, fallback: string) => t(`phases.${phase}.label`, { defaultValue: fallback });
  const weekdayNarrow = useMemo(
    () => new Intl.DateTimeFormat(locale, { weekday: "narrow" }),
    [locale],
  );

  const [insightPhase, setInsightPhase] = useState<InsightPhase>("idle");
  const [aiInsight, setAiInsight] = useState<AiInsight | null>(null);
  const [insightDecision, setInsightDecision] = useState<InsightActionDecision | null>(null);
  const [weeklyQuestion, setWeeklyQuestion] = useState<string | null>(null);
  const [highlights, setHighlights] = useState<string[]>([]);
  const [taskAdded, setTaskAdded] = useState(false);
  const [canonicalFeedbackPending, setCanonicalFeedbackPending] = useState(false);
  const [period, setPeriod] = useState<PeriodPreset>('30d');
  // Intervalo personalizado: só é usado quando period === 'custom'.
  const [customStart, setCustomStart] = useState('');
  const [customEnd, setCustomEnd] = useState('');
  const [insightTab, setInsightTab] = useState<'agora' | 'padroes'>('padroes');
  const [monthlyReport, setMonthlyReport] = useState<string | null>(null);
  const [monthlyReportPhase, setMonthlyReportPhase] = useState<'idle' | 'loading' | 'done'>('idle');
  const goals = state.goals || [];

  // Derive data from checkinHistory (fallback to empty if missing)
  const allHistory = state.checkinHistory || [];
  const habits = state.habits || [];
  const journalSessions = state.journal?.trim() ? 1 : 0;
  const periodRange = useMemo(
    () => resolvePeriodRange(period, { customStart, customEnd }),
    [period, customStart, customEnd],
  );
  const periodDays = useMemo(() => (
    Math.round(
      (new Date(`${periodRange.end}T12:00:00.000Z`).getTime()
        - new Date(`${periodRange.start}T12:00:00.000Z`).getTime()) / 86_400_000,
    ) + 1
  ), [periodRange]);
  // Atualiza na montagem, ao trocar de janela e ao recuperar o foco. A consulta
  // nunca pede além do máximo que o backend suporta para o semestre.
  useEffect(() => {
    const historyDays = Math.min(Math.max(periodDays, 90), 180);
    void refreshData(historyDays);
    const onFocus = () => { void refreshData(historyDays); };
    window.addEventListener("focus", onFocus);
    return () => window.removeEventListener("focus", onFocus);
  }, [periodDays, refreshData]);
  // Filtra pelos dois extremos do intervalo, não só pelo início: com período
  // personalizado a data final pode ser no passado, e um corte só por início
  // deixaria entrar tudo que veio depois.
  const history = useMemo(
    () => allHistory.filter((h) => h.date >= periodRange.start && h.date <= periodRange.end),
    [allHistory, periodRange],
  );
  const periodData = useMemo(
    () => buildPeriodReportData(allHistory, periodRange),
    [allHistory, periodRange],
  );
  const flowInsights = useMemo(() => {
    const sessions = getFlowSessions().filter((s) => s.date >= periodRange.start && s.date <= periodRange.end);
    return computeFlowInsights(sessions, history);
  }, [history, periodRange]);
  // #4 — CycleEstimate via MoodCycleEngine
  const cycleReport = useMemo(() => computeMoodCycle(history), [history]);
  const localizedCanonicalDecisionTitle = canonicalReading?.decision
    ? localizeVisibleConcreteAction(canonicalReading.decision.title, l)
    : "";
  const localizedCanonicalDecisionReason = canonicalReading?.decision
    ? localizeAiriaCapacityReason(
        canonicalReading.capacity,
        canonicalReading.currentState.energyScore,
        l,
      ) || canonicalReading.decision.reason
    : "";
  const localizedPhaseDescription = t(`phases.${cycleReport.phase}.description`, {
    defaultValue: cycleReport.phaseDescription,
  });
  const localizedPhaseTip = t(`phases.${cycleReport.phase}.tip`, {
    defaultValue: cycleReport.phaseTip,
  });
  const localizedEnergyForecast = {
    high: l("Alta — aproveite o pico", "High — use the momentum"),
    moderate: l("Moderada — ritmo sustentável", "Moderate — sustainable pace"),
    low: l("Baixa — preserve energia", "Low — protect your energy"),
    rest: l("Recuperação — descanse", "Recovery — rest"),
  }[cycleReport.energyForecast];
  const localizeWarningFlag = (flag: string) => ({
    high_volatility: l("Alta volatilidade", "High volatility"),
    sustained_low: l("Baixo sustentado", "Sustained low"),
    rapid_drop: l("Queda rápida", "Rapid drop"),
    sustained_elevated: l("Elevado sustentado", "Sustained elevated"),
    sleep_impact_high: l("Impacto do sono", "Sleep impact"),
    low_checkin_frequency: l("Poucos check-ins", "Few check-ins"),
    mixed_features: l("Sinais mistos", "Mixed signals"),
    reduced_sleep_need: l("Menor necessidade de sono", "Reduced sleep need"),
  }[flag] ?? flag);
  const reportEvidence = useMemo(() => buildMoodReportEvidence(history, periodDays), [history, periodDays]);
  const insightsOpenedRef = useRef(false);
  useEffect(() => {
    if (insightsOpenedRef.current) return;
    insightsOpenedRef.current = true;
    trackProductEvent("patterns.opened.v1", "patterns", {
      evidenceBand: reportEvidence.confidence === "high" ? "supported" : reportEvidence.confidence === "medium" ? "limited" : "insufficient",
      observedDays: reportEvidence.observedDays,
    });
  }, [reportEvidence.confidence, reportEvidence.observedDays]);
  const stabilityReading = useMemo(() => classifyStability(history), [history]);
  const factorAssociations = useMemo(() => buildFactorAssociations(history), [history]);
  const consistencyScore = useMemo(
    () => computeConsistencyScore(history, habits, journalSessions),
    [history, habits, journalSessions],
  );
  const phaseHistory = useMemo(() => computePhaseHistory(allHistory, 30), [allHistory]);
  const phaseColor = getPhaseColor(cycleReport.phase);
  // O seletor muda o relatório histórico, nunca a leitura atual da Airia.
  const currentPhaseLabel = phaseLabel(cycleReport.phase, cycleReport.phaseLabel);
  const stabilityScoreLabel = cycleReport.stabilityScore >= 80
    ? l("muito alta", "very high")
    : cycleReport.stabilityScore >= 60
      ? l("moderada", "moderate")
      : cycleReport.stabilityScore >= 40
        ? l("baixa", "low")
        : cycleReport.stabilityScore >= 20
          ? l("muito baixa", "very low")
          : l("crítica", "critical");
  const [phaseLegendOpen, setPhaseLegendOpen] = useState(false);

  // Sparkline: últimos 7 dias ordenados por data
  const sparklineData = useMemo(() => {
    const sorted = [...allHistory]
      .sort((a, b) => a.date.localeCompare(b.date))
      .slice(-7);
    return sorted.map(h => ({ date: h.date, humor: h.humor, energia: h.energia }));
  }, [allHistory]);

  // Média por dia da semana a partir de dias distintos na janela selecionada
  const chartData = useMemo(
    () => buildWeekdayChartData(history.map((h) => ({ date: h.date, humor: h.humor, energia: h.energia }))),
    [history],
  );

  // ── Distribuição descritiva — sem inferência de calendário ───
  const patterns = useMemo(() => {
    if (history.length < 3) return null;
    let streak = 0;
    const today = new Date();
    for (let i = 0; i < 60; i++) {
      const d = new Date(today);
      d.setDate(today.getDate() - i);
      if (history.find(h => h.date === getLocalDateKey(d))) streak++;
      else break;
    }

    const lowDays    = history.filter(h => h.humor <= 4).length;
    const highDays   = history.filter(h => h.humor >= 8).length;
    const stableDays = history.length - lowDays - highDays;
    const total      = history.length;

    // Correlation: check-in days have better mood?
    const checkinDaysAvg = history.length > 0
      ? history.reduce((s, h) => s + h.humor, 0) / history.length
      : 0;

    return { streak, lowDays, highDays, stableDays, total, checkinDaysAvg };
  }, [history]);
  const temporalRhythm = useMemo(
    () => buildTemporalRhythmSignal(history.map((entry) => ({ date: entry.date, humor: entry.humor, energia: entry.energia }))),
    [history],
  );

  function avg(values: number[]): number {
    return values.length > 0 ? values.reduce((sum, value) => sum + value, 0) / values.length : 0;
  }

  const avgHarmonyMood = history.length > 0 ? avg(history.map((entry) => entry.humor)) / 10 : null;
  const avgHarmonyEnergy = history.length > 0 ? avg(history.map((entry) => entry.energia)) / 10 : null;
  const avgGoalPct = goals.length > 0 ? goals.reduce((sum, goal) => sum + goal.completedPct, 0) / goals.length / 100 : null;
  const socialVals = history.filter((entry) => entry.social != null).map((entry) => entry.social!);
  const fisicoVals = history.filter((entry) => entry.fisico != null).map((entry) => entry.fisico!);
  const sonoVals = history.filter((entry) => entry.sono != null).map((entry) => entry.sono!);
  const avgHarmonySocial = socialVals.length > 0 ? avg(socialVals) / 10 : null;
  const avgHarmonyFisico = fisicoVals.length > 0 ? avg(fisicoVals) / 10 : null;
  const avgHarmonySono = sonoVals.length > 0 ? avg(sonoVals) / 10 : null;
  const harmonyValues = [avgHarmonyMood, avgHarmonyEnergy, avgGoalPct, avgHarmonySocial, avgHarmonyFisico, avgHarmonySono].filter((value): value is number => value !== null);
  const overallHarmonyPct = harmonyValues.length > 0 ? Math.round((harmonyValues.reduce((sum, value) => sum + value, 0) / harmonyValues.length) * 100) : 0;
  // Paleta Stitch fixa (sálvia/menta/rosa): o radar NÃO herda a cor da fase,
  // que escurecia o hexágono até preto em fases de queda.
  const harmonyDimensions = [
    { emoji: "😊", label: l("Humor", "Mood"), cor: "#D8B7C8", ink: "#7A4658", soft: "#d8f0df", valor: avgHarmonyMood ?? 0, noData: avgHarmonyMood === null },
    { emoji: "⚡", label: l("Energia", "Energy"), cor: "#fdb2bf", ink: "#7d444f", soft: "#ffd9de", valor: avgHarmonyEnergy ?? 0, noData: avgHarmonyEnergy === null },
    { emoji: "🎯", label: l("Objetivos", "Goals"), cor: "#C98A9B", ink: "#7A4658", soft: "#d8f0df", valor: avgGoalPct ?? 0, noData: avgGoalPct === null },
    { emoji: "👥", label: l("Social", "Social"), cor: "#fdb2bf", ink: "#7d444f", soft: "#ffd9de", valor: avgHarmonySocial ?? 0, noData: avgHarmonySocial === null },
    { emoji: "💪", label: l("Força", "Strength"), cor: "#D8B7C8", ink: "#7A4658", soft: "#d8f0df", valor: avgHarmonyFisico ?? 0, noData: avgHarmonyFisico === null },
    { emoji: "🌙", label: l("Sono", "Sleep"), cor: "#7d444f", ink: "#7d444f", soft: "#ffd9de", valor: avgHarmonySono ?? 0, noData: avgHarmonySono === null },
  ];

  // ── Comparativo semana a semana (7.3) ────────────────────────
  const weeklyCompare = useMemo(() => {
    const today = new Date();
    const startOfThisWeek = new Date(today);
    startOfThisWeek.setDate(today.getDate() - today.getDay()); // domingo
    const startOfLastWeek = new Date(startOfThisWeek);
    startOfLastWeek.setDate(startOfThisWeek.getDate() - 7);

    const thisWeekIso = getLocalDateKey(startOfThisWeek);
    const lastWeekIso = getLocalDateKey(startOfLastWeek);

    const thisWeek = allHistory.filter(h => h.date >= thisWeekIso);
    const lastWeek = allHistory.filter(h => h.date >= lastWeekIso && h.date < thisWeekIso);

    if (thisWeek.length === 0 && lastWeek.length === 0) return null;

    const avgOf = (arr: typeof allHistory, key: "humor" | "energia") =>
      arr.length > 0 ? arr.reduce((s, h) => s + h[key], 0) / arr.length : null;

    const tw = {
      humor: avgOf(thisWeek, "humor"),
      energia: avgOf(thisWeek, "energia"),
      checkins: thisWeek.length,
    };
    const lw = {
      humor: avgOf(lastWeek, "humor"),
      energia: avgOf(lastWeek, "energia"),
      checkins: lastWeek.length,
    };

    return { thisWeek: tw, lastWeek: lw };
  }, [allHistory]);

  const avgHumorNum = history.length > 0
    ? history.reduce((s, h) => s + h.humor, 0) / history.length
    : 0;
  const avgEnergiaNum = history.length > 0
    ? history.reduce((s, h) => s + h.energia, 0) / history.length
    : 0;
  const totalCheckins = String(history.length);

  function getWeekStartIso() {
    const now = new Date();
    const weekStart = new Date(now);
    const day = now.getDay();
    const offsetToMonday = day === 0 ? -6 : 1 - day;
    weekStart.setDate(now.getDate() + offsetToMonday);
    return weekStart.toISOString().slice(0, 10);
  }

  async function fetchInsight() {
    trackProductEvent("patterns.report_requested.v1", "patterns", {
      windowDays: Math.min(90, Math.max(7, periodDays)),
    });
    setInsightPhase("loading");
    const categoryMap: Record<string, string> = {
      planning: "rotina",
      "self-care": "autocuidado",
      social: "social",
    };

    try {
      const res = await api.get(`/insights/weekly?weekStart=${getWeekStartIso()}`) as WeeklyInsightsResponse;
      const topRecommendation = res.insights.recommendations[0];
      const parsed: AiInsight = {
        insight: res.insights.aiAnalysis,
        action: topRecommendation?.text ?? l("Continue observando seu ritmo e escolha um pequeno passo para esta semana.", "Keep observing your rhythm and pick one small step for this week."),
        category: categoryMap[topRecommendation?.category ?? "planning"] ?? "rotina",
        actionTitle: topRecommendation?.text?.slice(0, 40) ?? l("Revisar minha semana", "Review my week"),
      };
      setAiInsight(parsed);
      setInsightDecision(buildInsightActionDecision({
        ...parsed,
        checkins: history.length,
        distinctDays: reportEvidence.observedDays,
        source: "weekly_endpoint",
      }));
      setWeeklyQuestion(res.insights.weeklyQuestion ?? null);
      setHighlights(res.insights.highlights ?? []);
      setInsightPhase("done");
      trackProductEvent("patterns.report_resolved.v1", "patterns", { outcome: "ready" });
      return;
    } catch {
      // Fall through to dedicated server-side Gemini pattern reading endpoint.
    }

    // Fallback local: o endpoint /gemini/patterns-reading não existe no
    // backend publicado (404 no E2E). A leitura sai dos dados já em tela.
    const topFactor = factorAssociations[0];
    const parsed: AiInsight = {
      insight: history.length > 0
        ? l(
            `Nos últimos registros, humor médio ${avgHumorNum.toFixed(1)}/10 e energia média ${avgEnergiaNum.toFixed(1)}/10${topFactor ? `; o fator mais associado ao seu estado foi ${topFactor.factor}` : ""}. Continue registrando para a leitura ficar mais certeira.`,
            `In recent logs, average mood ${avgHumorNum.toFixed(1)}/10 and average energy ${avgEnergiaNum.toFixed(1)}/10${topFactor ? `; the factor most associated with your state was ${topFactor.factor}` : ""}. Keep logging so the reading gets sharper.`,
          )
        : l("Ainda não há registros suficientes para ler seu padrão. Faça o primeiro check-in e volte aqui.", "There are not enough logs yet to read your pattern. Do your first check-in and come back."),
      action: l("Continue registrando para consolidar a leitura antes de mudar a carga.", "Keep logging to consolidate this reading before shifting load."),
      category: "rotina",
      actionTitle: l("Revisar meu ritmo", "Review my rhythm"),
    };
    setAiInsight(parsed);
    setInsightDecision(buildInsightActionDecision({
      ...parsed,
      checkins: history.length,
      distinctDays: reportEvidence.observedDays,
      source: "weekly_endpoint",
    }));
    setInsightPhase("done");
    trackProductEvent("patterns.report_resolved.v1", "patterns", { outcome: "ready" });
  }

  function applyAction() {
    if (canonicalReading?.decision) {
      void applyCanonicalDecision();
      return;
    }
    if (!aiInsight) return;
    if (!insightDecision?.canSaveToPlanner) {
      showError(insightDecision?.reason ?? l("Ainda falta base para transformar isso em tarefa.", "There is not enough evidence to turn this into an action yet."));
      return;
    }
    // Padrões explicam e calibram; não criam tarefa por fora do contrato.
    setTaskAdded(true);
    navigate("/goals");
  }

  async function applyCanonicalDecision() {
    const decision = canonicalReading?.decision;
    if (!decision || canonicalFeedbackPending) return;
    setCanonicalFeedbackPending(true);
    const saved = await sendAiriaDecisionFeedback(decision.id, "accepted", "insights");
    if (saved) await reloadCanonicalReading();
    setCanonicalFeedbackPending(false);
  }

  function exportCSV() {
    if (allHistory.length === 0) { showError(t("insights.noExportData")); return; }
    const header = 'data,humor,energia,sono,social,fisico,fatores';
    const rows = allHistory.map(h => [
      h.date, h.humor, h.energia,
      h.sono ?? '', h.social ?? '', h.fisico ?? '',
      (h.factors ?? []).join('|'),
    ].join(','));
    const csv = [header, ...rows].join('\n');
    const blob = new Blob([csv], { type: 'text/csv' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `airia-dados-${new Date().toISOString().slice(0, 10)}.csv`;
    document.body.appendChild(a);
    a.click();
    document.body.removeChild(a);
    URL.revokeObjectURL(url);
    showSuccess(l("CSV exportado!", "CSV exported!"));
  }

  async function fetchMonthlyReport() {
    setMonthlyReportPhase('loading');
    try {
      const res = await api.post('/ai/suggest', {
        type: 'monthly-report',
        context: {
          period,
          // Agregados da janela inteira. A fase de hoje e o contexto "leitura
          // atual" saíram de propósito: eram eles que puxavam o relatório para
          // o dia atual e faziam o período virar nota de rodapé.
          periodData,
          evidence: {
            windowDays: reportEvidence.windowDays,
            observedDays: reportEvidence.observedDays,
            missingDays: reportEvidence.missingDays,
            confidence: reportEvidence.confidence,
          },
          stabilityReading: {
            kind: stabilityReading.kind,
            sampleCount: stabilityReading.sampleCount,
            volatility: stabilityReading.volatility,
            trend: stabilityReading.trend,
          },
          factorAssociations: factorAssociations.slice(0, 5).map((association) => ({
            factor: association.factor,
            difference: association.difference,
            sampleCount: association.sampleCount,
            confidence: association.confidence,
          })),
        },
      }) as { suggestion: string };
      setMonthlyReport(res.suggestion);
      setMonthlyReportPhase('done');
    } catch {
      showError(t("insights.reportError"));
      setMonthlyReportPhase('idle');
    }
  }

  // Melhores dias: dias da semana com maior humor médio na janela.
  const bestWeekdays = chartData
    .map((datum, index) => ({ ...datum, index }))
    .filter((datum) => datum.hasData && datum.avgHumor !== null)
    .sort((a, b) => (b.avgHumor ?? 0) - (a.avgHumor ?? 0))
    .slice(0, 2);
  const bestDaysAverage = bestWeekdays.length > 0
    ? bestWeekdays.reduce((sum, datum) => sum + (datum.avgHumor ?? 0), 0) / bestWeekdays.length
    : null;
  const weekdayPlural = [
    l("Domingos", "Sundays"), l("Segundas", "Mondays"), l("Terças", "Tuesdays"),
    l("Quartas", "Wednesdays"), l("Quintas", "Thursdays"), l("Sextas", "Fridays"),
    l("Sábados", "Saturdays"),
  ];
  const bestDaysLabel = bestWeekdays.map((datum) => weekdayPlural[datum.index]).join(l(" e ", " and "));
  const positiveFactor = factorAssociations.find((f) => f.compositeDifference > 0) ?? null;
  const negativeFactors = factorAssociations.filter((f) => f.compositeDifference < 0).slice(0, 2);
  const dipForecastActive = cycleReport.energyForecast === "low" || cycleReport.energyForecast === "rest" || cycleReport.warningFlags.length > 0;

  return (
    <div className="insights-page">
      <div className="screen-content">
        <SafetyProtocolCard riskSafety={canonicalReading?.riskSafety} surface="insights" />

        {/* ── Header Stitch: Seus ciclos / Padrões + 30/90 no topo ── */}
        <div style={{ display: "flex", alignItems: "flex-start", justifyContent: "space-between", gap: 12, marginBottom: 16 }}>
          <div>
            <p style={{ margin: 0, fontSize: 13, fontWeight: 600, color: "#57423d" }}>{l("Seus ciclos, em palavras simples", "Your cycles, in simple words")}</p>
            <h1 style={{ margin: "2px 0 0", fontSize: 34, lineHeight: 1.1, fontWeight: 800, color: "#1d1b1a", fontFamily: "'Nunito', sans-serif" }}>{l("Padrões", "Patterns")}</h1>
          </div>
          <div role="group" aria-label={l("Período", "Period")} style={{ display: "flex", gap: 4, padding: 4, borderRadius: 999, background: "#f5efed", flexShrink: 0, marginTop: 6 }}>
            {(['30d', '90d'] as const).map((p) => {
              const active = period === p;
              return (
                <button
                  key={p}
                  type="button"
                  aria-pressed={active}
                  onClick={() => setPeriod(p)}
                  style={{
                    border: 0, cursor: "pointer", borderRadius: 999, padding: "7px 14px",
                    fontSize: 13, fontWeight: 700, fontFamily: "'Nunito', sans-serif",
                    background: active ? "#d8f0df" : "transparent",
                    color: active ? "#7A4658" : "#57423d",
                  }}
                >
                  {p === '30d' ? l("30 dias", "30 days") : l("90 dias", "90 days")}
                </button>
              );
            })}
          </div>
        </div>

        {/* Visual primeiro (ordem da Alinê, 27/12/2026): notas/selos, frequência e gráficos em cima; relatório escrito lá no final da página. */}
        <StateReportCard variant="visual" />

        {/* ── Gráfico completo ── */}
        <section style={{ background: "#ffffff", borderRadius: 24, border: "1px solid #f2edeb", padding: "24px 20px", marginBottom: 20, boxShadow: "0 8px 24px rgba(87,66,61,.05)" }} aria-label={l("Humor × Energia completo", "Full mood × energy")}>
          <div style={{ display: "flex", alignItems: "flex-start", justifyContent: "space-between", gap: 12 }}>
            <div>
              <h2 style={{ margin: 0, fontSize: 20, fontWeight: 800, color: "#1d1b1a", fontFamily: "'Nunito', sans-serif" }}>{l("Humor × Energia completo", "Full mood × energy")}</h2>
              <p style={{ margin: "4px 0 0", fontSize: 13.5, color: "#57423d" }}>{l("Toque em um ponto para inspecionar", "Tap a point to inspect it")}</p>
            </div>
            <span style={{ flexShrink: 0, borderRadius: 999, background: "#d8f0df", color: "#7A4658", fontSize: 12.5, fontWeight: 800, padding: "6px 12px", textAlign: "center", lineHeight: 1.25 }}>
              7+<br />{l("positivo", "positive")}
            </span>
          </div>
          <div style={{ marginTop: 10 }}>
            <MoodLineChart data={history.map(h => ({ date: h.date, humor: h.humor, energia: h.energia }))} />
          </div>
        </section>

                <EnergyMoodPatterns history={history.map(h => ({ date: h.date, humor: h.humor, energia: h.energia }))} />

        {/* ── Extras abaixo, recolhidos ── */}
        <details open style={{ marginBottom: 14 }}>
          <summary style={{ cursor: "pointer", fontSize: 14, fontWeight: 800, color: "#C98A9B", padding: "10px 2px", fontFamily: "'Nunito', sans-serif" }}>
            {l("Ver mais leituras, se quiser", "See more readings, if you like")}
          </summary>
          <div style={{ marginTop: 8 }}>
        {canonicalReading?.decision && (
          <section style={{ marginBottom: 12, padding: 14, borderRadius: 16, background: "var(--airia-surface-strong)", border: "1.5px solid var(--phase-border)" }}>
            <p style={{ margin: "0 0 5px", fontSize: 10, fontWeight: 800, color: "var(--phase-accent-text)", textTransform: "uppercase", letterSpacing: ".1em" }}>{l("Proposta atual da Airia", "Airia's current proposal")}</p>
            <p style={{ margin: 0, fontSize: 14, fontWeight: 800, color: "var(--text-1)" }}>{localizedCanonicalDecisionTitle}</p>
            <p style={{ margin: "6px 0 10px", fontSize: 12, lineHeight: 1.45, color: "var(--text-2)" }}>{localizedCanonicalDecisionReason}</p>
            {canonicalReading.decision.requiresConfirmation && <AuraButtonV2 className="btn btn-primary btn-full" disabled={canonicalFeedbackPending} onClick={() => void applyCanonicalDecision()}>{l("Faz sentido", "That fits")}</AuraButtonV2>}
          </section>
        )}

        <div className="aura-page-header insights-header">
          {/* Seletor de período + Export */}
          <div style={{ display: "flex", gap: 8, marginTop: 14, alignItems: "center", flexWrap: "wrap" }}>
            {(['7d', '30d', '90d', '180d', 'custom'] as const).map(p => {
              const label = p === '7d' ? l('Semana', 'Week')
                : p === '30d' ? l('Mês', 'Month')
                  : p === '90d' ? l('90 dias', '90 days')
                    : p === '180d' ? l('Semestre', 'Semester')
                      : l('Escolher', 'Custom');
              const active = period === p;
              return (
                <button
                  key={p}
                  onClick={() => setPeriod(p)}
                  aria-pressed={active}
                  style={{
                    minHeight: 44, padding: "10px 16px", borderRadius: 999, fontSize: 13, fontWeight: 800,
                    fontFamily: "'Nunito', sans-serif", cursor: "pointer",
                    border: active ? "1.5px solid #C98A9B" : "1.5px solid #dec0b9",
                    background: active ? "#C98A9B" : "#ffffff",
                    color: active ? "#ffffff" : "#57423d",
                    boxShadow: active ? "0 6px 16px rgba(201,138,155,.25)" : "0 2px 8px rgba(87,66,61,.06)",
                    transition: "all 150ms",
                  }}
                >{label}</button>
              );
            })}
            <button
              onClick={exportCSV}
              data-export-csv
              style={{
                minHeight: 44, padding: "10px 16px", borderRadius: 999, fontSize: 13,
                fontWeight: 800, fontFamily: "'Nunito', sans-serif", cursor: "pointer",
                border: "1.5px solid #dec0b9", background: "#ffffff",
                color: "#57423d", boxShadow: "0 2px 8px rgba(87,66,61,.06)", transition: "all 150ms",
                display: "inline-flex", alignItems: "center", gap: 6,
              }}
            >
              ↓ CSV
            </button>
            <button
              onClick={() => navigate("/contexto")}
              style={{
                minHeight: 44, padding: "10px 16px", borderRadius: 999, fontSize: 13,
                fontWeight: 800, fontFamily: "'Nunito', sans-serif", cursor: "pointer",
                border: "1.5px solid #b9dcc4", background: "#d8f0df",
                color: "#7A4658", transition: "all 150ms",
                display: "inline-flex", alignItems: "center", gap: 6,
              }}
            >
              <Network size={15} strokeWidth={2.3} />
              {l("Contexto", "Context")}
            </button>
            <button
              onClick={() => navigate("/daily-summary")}
              style={{
                minHeight: 44, padding: "10px 16px", borderRadius: 999, fontSize: 13,
                fontWeight: 800, fontFamily: "'Nunito', sans-serif", cursor: "pointer",
                border: "1.5px solid #fdb2bf", background: "#ffd9de",
                color: "#7d444f", transition: "all 150ms",
                display: "inline-flex", alignItems: "center", gap: 6,
              }}
            >
              <ClipboardCheck size={15} strokeWidth={2.4} />
              {t("insights.closeDay")}
            </button>
          </div>

          <div
            style={{
              marginTop: 14,
              padding: "16px 18px",
              borderRadius: 20,
              background: "#ffffff",
              border: "1px solid #f2edeb",
              boxShadow: "0 8px 24px rgba(87,66,61,.05)",
              display: "flex",
              alignItems: "center",
              justifyContent: "space-between",
              gap: 14,
              flexWrap: "wrap",
            }}
          >
            <div style={{ minWidth: 0 }}>
              <p style={{ margin: 0, fontSize: 13.5, fontWeight: 800, color: "#7A4658" }}>
                {reportEvidence.label}
                {reportEvidence.sampleCount > 0
                  ? ` · ${reportEvidence.sampleCount} ${reportEvidence.sampleCount === 1 ? "check-in" : "check-ins"}`
                  : ""}
              </p>
              <p style={{ margin: "6px 0 0", fontSize: 12.5, color: "#57423d", lineHeight: 1.6, maxWidth: 420 }}>
                {l(
                  "Índice composto: 60% humor + 40% energia. Mínimo de 3 check-ins em 2 dias distintos para sugerir ação. Associação não prova causa.",
                  "Composite score: 60% mood + 40% energy. Minimum 3 check-ins across 2 distinct days before suggesting action. Association does not prove causation.",
                )}
              </p>
            </div>
            <button
              type="button"
              onClick={() => navigate("/contexto")}
              style={{
                minHeight: 44, padding: "10px 16px",
                borderRadius: 999,
                border: "1.5px solid #b9dcc4",
                background: "#d8f0df",
                color: "#7A4658",
                fontSize: 13,
                fontWeight: 800,
                fontFamily: "'Nunito', sans-serif",
                cursor: "pointer",
                whiteSpace: "nowrap",
              }}
            >
              {l("Revisar memória →", "Review memory →")}
            </button>
          </div>

          {/* Intervalo personalizado: só aparece quando escolhido, para não
              ocupar espaço em quem usa os presets. */}
          {period === "custom" && (
            <div style={{ display: "flex", gap: 8, marginTop: 10, alignItems: "center", flexWrap: "wrap" }}>
              <label style={{ fontSize: 11, color: "var(--text-3)", fontWeight: 700 }}>
                {l("De", "From")}
                <input
                  type="date"
                  value={customStart}
                  max={customEnd || undefined}
                  onChange={(event) => setCustomStart(event.target.value)}
                  style={dateInputStyle}
                />
              </label>
              <label style={{ fontSize: 11, color: "var(--text-3)", fontWeight: 700 }}>
                {l("até", "to")}
                <input
                  type="date"
                  value={customEnd}
                  min={customStart || undefined}
                  onChange={(event) => setCustomEnd(event.target.value)}
                  style={dateInputStyle}
                />
              </label>
              <span style={{ fontSize: 11, color: "var(--text-3)" }}>
                {periodData.windowDays} {l("dias", "days")} · {periodData.observedDays} {l("com registro", "with entries")}
              </span>
            </div>
          )}
        </div>


        {/* ── Abas: Agora / Padrões ── */}
        <div style={{ display: "flex", gap: 8, padding: 5, borderRadius: 999, background: "#f5efed", margin: "16px 0 14px" }}>
          {([
            { id: "agora", label: l("Agora", "Now") },
            { id: "padroes", label: l("Padrões", "Patterns") },
          ] as const).map(tab => {
            const active = insightTab === tab.id;
            return (
              <button
                key={tab.id}
                type="button"
                aria-pressed={active}
                onClick={() => setInsightTab(tab.id)}
                style={{
                  flex: 1, minHeight: 48, borderRadius: 999, cursor: "pointer",
                  fontSize: 14, fontWeight: 800, fontFamily: "'Nunito', sans-serif",
                  border: active ? "1.5px solid #C98A9B" : "1.5px solid transparent",
                  background: active ? "#C98A9B" : "transparent",
                  color: active ? "#ffffff" : "#57423d",
                  boxShadow: active ? "0 6px 16px rgba(201,138,155,.25)" : "none",
                  transition: "all 150ms",
                }}
              >
                {tab.label}
              </button>
            );
          })}
        </div>

        {insightTab === "padroes" && (
          <div style={{
            borderRadius: 20, border: "1px solid #f2edeb", background: "#ffffff",
            boxShadow: "0 8px 24px rgba(87,66,61,.05)",
            padding: "18px", marginBottom: 14,
          }}>
            <p style={{ fontSize: 11.5, fontWeight: 800, letterSpacing: ".08em", textTransform: "uppercase", color: "#C98A9B", margin: "0 0 8px" }}>
              {l("De onde vem essa leitura", "Where this reading comes from")}
            </p>
            <p style={{ fontSize: 14, color: "#32302f", lineHeight: 1.65, margin: 0 }}>
              {l(
                `Usei ${reportEvidence.observedDays} registros em uma janela de ${reportEvidence.windowDays} dias. ${reportEvidence.missingDays} dias ficaram sem registro — ${reportEvidence.confidence === "high" ? "há uma boa base para observar" : reportEvidence.confidence === "medium" ? "é uma base inicial para observar" : "ainda há poucos dados para afirmar"} algo com segurança.`,
                `I used ${reportEvidence.observedDays} records in a ${reportEvidence.windowDays}-day window. ${reportEvidence.missingDays} days had no record — ${reportEvidence.confidence === "high" ? "there is a solid base to observe" : reportEvidence.confidence === "medium" ? "this is an early base to observe" : "there is not enough data to say much with confidence"}.`,
              )}
            </p>
            <p style={{ fontSize: 13, color: "#57423d", lineHeight: 1.6, margin: "8px 0 0" }}>
              {stabilityReading.description}
            </p>
          </div>
        )}

        {/* ── Stats row — 3 cards ── */}
        {insightTab === "agora" && (
        <>
        <div className="insights-stats-row">
          {[
            { value: history.length > 0 ? avgHumorNum : null, decimals: 1, label: l("Humor", "Mood") },
            { value: history.length > 0 ? avgEnergiaNum : null, decimals: 1, label: l("Energia", "Energy") },
            { value: Number(totalCheckins), decimals: 0, label: "Check-ins" },
          ].map(({ value, decimals, label }, i) => (
            <motion.div key={label} className="insights-stat-card" {...blurFade} transition={blurFadeTransition(staggerDelay(i))}>
              <span
                className="insights-stat-accent"
                style={{ "--stat-accent": STAT_ACCENT[label] } as React.CSSProperties}
              />
              <span className="insights-stat-label">{label}</span>
              <span className="insights-stat-value"><AnimatedScore value={value} decimals={decimals} /></span>
            </motion.div>
          ))}
        </div>

        <div
          style={{
            borderRadius: 18,
            border: "1px solid var(--phase-border)",
            background: "var(--accent-primary-a1)",
            padding: "13px 14px",
            marginBottom: "calc(var(--a))",
          }}
        >
          <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", marginBottom: 10 }}>
            <span style={{ display: "inline-flex", alignItems: "center", gap: 6, fontSize: 11, fontWeight: 800, letterSpacing: ".08em", textTransform: "uppercase", color: "var(--accent-primary-ink)" }}>
              <Sparkles size={13} aria-hidden="true" />
              {l("Presença e flow", "Presence & flow")}
            </span>
            {flowInsights.bestCyclePhase && (
              <span style={{ fontSize: 11, fontWeight: 700, color: "var(--text-2)" }}>
                {l(`Mais flow: ${flowInsights.bestCyclePhase}`, `Top flow: ${flowInsights.bestCyclePhase}`)}
              </span>
            )}
          </div>
          <div style={{ display: "grid", gridTemplateColumns: "repeat(3, minmax(0, 1fr))", gap: 8 }}>
            <div style={{ borderRadius: 12, background: "rgba(255,255,255,.78)", padding: "9px 10px" }}>
              <p style={{ margin: 0, fontSize: 10.5, color: "var(--text-3)", fontWeight: 700 }}>
                {l("No presente", "Present")}
              </p>
              <p style={{ margin: "2px 0 0", fontSize: 18, fontWeight: 800, color: "var(--text-1)", fontVariantNumeric: "tabular-nums" }}>
                {flowInsights.presentPct !== null ? `${flowInsights.presentPct}%` : "—"}
              </p>
            </div>
            <div style={{ borderRadius: 12, background: "rgba(255,255,255,.78)", padding: "9px 10px" }}>
              <p style={{ margin: 0, fontSize: 10.5, color: "var(--text-3)", fontWeight: 700 }}>
                {l("Em flow", "In flow")}
              </p>
              <p style={{ margin: "2px 0 0", fontSize: 18, fontWeight: 800, color: "var(--text-1)", fontVariantNumeric: "tabular-nums" }}>
                {flowInsights.totalSessions > 0 ? flowInsights.inFlowCount : "—"}
              </p>
            </div>
            <div style={{ borderRadius: 12, background: "rgba(255,255,255,.78)", padding: "9px 10px" }}>
              <p style={{ margin: 0, fontSize: 10.5, color: "var(--text-3)", fontWeight: 700 }}>
                {l("Energia flow", "Flow energy")}
              </p>
              <p style={{ margin: "2px 0 0", fontSize: 18, fontWeight: 800, color: "var(--text-1)", fontVariantNumeric: "tabular-nums" }}>
                {flowInsights.avgEnergyInFlow !== null ? `${flowInsights.avgEnergyInFlow}` : "—"}
              </p>
            </div>
          </div>
          <p style={{ margin: "8px 0 0", fontSize: 11, color: "var(--text-3)", lineHeight: 1.4 }}>
            {flowInsights.totalSessions > 0 || flowInsights.trackedPresenceTotal > 0
              ? l(
                  `${flowInsights.trackedPresenceTotal} check-ins com presença · ${flowInsights.totalSessions} sessões iniciadas (${flowInsights.totalFocusMinutes} min). Associação observada, não causa.`,
                  `${flowInsights.trackedPresenceTotal} presence check-ins · ${flowInsights.totalSessions} focus sessions (${flowInsights.totalFocusMinutes} min). Observed association, not causation.`,
                )
              : l(
                  "Use Começar em uma tarefa e marque onde está sua mente no check-in.",
                  "Tap Start on a task and log where your mind is during check-in.",
                )}
          </p>
        </div>
        </>
        )}

        {/* ── Comparativo Semana a Semana (7.3) ── */}
        {insightTab === "padroes" && weeklyCompare && (weeklyCompare.thisWeek.checkins > 0 || weeklyCompare.lastWeek.checkins > 0) && (
          <div style={{
            borderRadius: 18, border: "1.5px solid var(--warm-border)",
            background: "rgba(255,255,255,.62)", backdropFilter: "blur(16px)",
            padding: "14px", marginBottom: "calc(var(--a))",
          }}>
            <p style={{ fontSize: 10, fontWeight: 800, letterSpacing: ".12em", textTransform: "uppercase", color: "var(--text-3)", margin: "0 0 12px" }}>
              📅 {t("insights.weekVsLastWeek")}
            </p>
            <div style={{ display: "flex", flexDirection: "column", gap: 16 }}>
              {([
                { label: "Humor", twVal: weeklyCompare.thisWeek.humor, lwVal: weeklyCompare.lastWeek.humor, fmt: (v: number | null) => v ? v.toFixed(1) : "—", unit: "/10" },
                { label: "Energia", twVal: weeklyCompare.thisWeek.energia, lwVal: weeklyCompare.lastWeek.energia, fmt: (v: number | null) => v ? v.toFixed(1) : "—", unit: "/10" },
                { label: "Check-ins", twVal: weeklyCompare.thisWeek.checkins, lwVal: weeklyCompare.lastWeek.checkins, fmt: (v: number | null) => String(v ?? 0), unit: "" },
              ] satisfies Array<{ label: string; twVal: number | null; lwVal: number | null; fmt: (value: number | null) => string; unit: string }>).map(row => {
                const diff = (row.twVal ?? 0) - (row.lwVal ?? 0);
                const arrow = Math.abs(diff) < 0.1 ? "→" : diff > 0 ? "↑" : "↓";
                const arrowColor = Math.abs(diff) < 0.1 ? "var(--text-3)" : diff > 0 ? "var(--accent-sage)" : "var(--accent-peach)";
                return (
                  <div key={row.label} style={{ display: "flex", alignItems: "center", justifyContent: "space-between" }}>
                    <span style={{ fontSize: 12, fontWeight: 600, color: "var(--text-2)", minWidth: 70 }}>{row.label}</span>
                    <div style={{ display: "flex", alignItems: "center", gap: 10 }}>
                      <span style={{ fontSize: 11, color: "var(--text-3)" }}>
                        {row.fmt(row.lwVal)}{row.unit}
                      </span>
                      <span style={{ fontSize: 14, fontWeight: 800, color: arrowColor }}>{arrow}</span>
                      <span style={{ fontSize: 13, fontWeight: 800, color: "var(--text-1)" }}>
                        {row.fmt(row.twVal)}{row.unit}
                      </span>
                    </div>
                  </div>
                );
              })}
            </div>
          </div>
        )}

        {/* ── HISTÓRICO DE FASES (timeline 30 dias) ── */}
        {insightTab === "padroes" && phaseHistory.length > 0 && (
          <section
            style={{
              background: "#ffffff",
              border: "1px solid #e7e1df",
              borderRadius: 24,
              padding: "20px 18px",
              marginBottom: 14,
              boxSizing: "border-box",
              width: "100%",
              fontFamily: "'Nunito', sans-serif",
            }}
          >
            <div style={{ display: "flex", alignItems: "flex-start", justifyContent: "space-between", flexWrap: "wrap", gap: "12px 14px" }}>
              <div style={{ minWidth: 0, flex: "1 1 180px" }}>
                <p style={{ margin: 0, fontSize: 12, lineHeight: 1.4, fontWeight: 800, letterSpacing: ".08em", textTransform: "uppercase", color: "#C98A9B" }}>
                  {t("insights.phaseHistory.kicker")}
                </p>
                <h2 style={{ margin: "6px 0 0", fontSize: 20, lineHeight: 1.3, fontWeight: 800, color: "#1d1b1a", overflowWrap: "anywhere" }}>
                  {t("insights.phaseHistory.title")}
                </h2>
              </div>
              <button
                type="button"
                onClick={() => setPhaseLegendOpen(true)}
                style={{
                  appearance: "none",
                  WebkitAppearance: "none",
                  display: "inline-flex",
                  alignItems: "center",
                  gap: 6,
                  minHeight: 40,
                  padding: "9px 16px",
                  borderRadius: 999,
                  border: 0,
                  background: "#C98A9B",
                  color: "#ffffff",
                  fontSize: 13,
                  lineHeight: 1.3,
                  fontWeight: 800,
                  cursor: "pointer",
                  whiteSpace: "nowrap",
                  flexShrink: 0,
                  fontFamily: "'Nunito', sans-serif",
                }}
              >
                {t("phases.viewAllShort")} →
              </button>
            </div>

            <p style={{ margin: "10px 0 0", fontSize: 13, lineHeight: 1.55, color: "#57423d" }}>
              {t("insights.phaseHistory.description")}
            </p>

            {/* Timeline barra */}
            <div
              style={{
                display: "flex",
                width: "100%",
                height: 42,
                marginTop: 16,
                borderRadius: 16,
                overflow: "hidden",
                border: "1px solid #e7e1df",
                boxSizing: "border-box",
              }}
            >
              {phaseHistory.map((seg, idx) => {
                const cfg = PHASE_CONFIG[seg.phase];
                const label = phaseLabel(seg.phase, cfg.label);
                const totalDays = phaseHistory.reduce((sum, s) => sum + s.daysCount, 0);
                const widthPct = (seg.daysCount / totalDays) * 100;
                const dateRange = formatPhaseHistoryRange(seg.startDate, seg.endDate, locale);
                return (
                  <div
                    key={`${seg.phase}-${idx}`}
                    title={l(
                      `${label} · ${dateRange} · ${seg.daysCount} dia${seg.daysCount !== 1 ? "s" : ""}`,
                      `${label} · ${dateRange} · ${seg.daysCount} day${seg.daysCount !== 1 ? "s" : ""}`,
                    )}
                    style={{
                      width: `${widthPct}%`,
                      background: cfg.color,
                      opacity: 0.85,
                      display: "flex",
                      alignItems: "center",
                      justifyContent: "center",
                      fontSize: 14,
                    }}
                  >
                    {widthPct > 8 && <span aria-hidden>{cfg.emoji}</span>}
                  </div>
                );
              })}
            </div>

            {/* Legenda compacta */}
            <div
              style={{
                marginTop: 14,
                display: "flex",
                flexWrap: "wrap",
                gap: 8,
              }}
            >
              {phaseHistory.map((seg, idx) => {
                const cfg = PHASE_CONFIG[seg.phase];
                const label = phaseLabel(seg.phase, cfg.label);
                const dateRange = formatPhaseHistoryRange(seg.startDate, seg.endDate, locale);
                return (
                  <span
                    key={`leg-${seg.phase}-${idx}`}
                    style={{
                      display: "inline-flex",
                      alignItems: "center",
                      flexWrap: "wrap",
                      gap: "3px 7px",
                      padding: "8px 13px",
                      borderRadius: 999,
                      background: "#fef8f6",
                      border: "1px solid #e7e1df",
                      fontSize: 12,
                      lineHeight: 1.4,
                      color: "#1d1b1a",
                      fontFamily: "'Nunito', sans-serif",
                      boxSizing: "border-box",
                      maxWidth: "100%",
                    }}
                  >
                    <span style={{ fontSize: 13 }}>{cfg.emoji}</span>
                    <span style={{ fontWeight: 700 }}>{label}</span>
                    <span style={{ color: "#57423d", whiteSpace: "nowrap" }}>{dateRange}</span>
                    <span style={{ color: "#57423d", fontWeight: 700, whiteSpace: "nowrap", fontVariantNumeric: "tabular-nums" }}>{l(`${seg.daysCount} dia${seg.daysCount !== 1 ? "s" : ""}`, `${seg.daysCount} day${seg.daysCount !== 1 ? "s" : ""}`)}</span>
                  </span>
                );
              })}
            </div>
          </section>
        )}

        {insightTab === "padroes" && (<>
        {/* ── Radar de harmonia Stitch: sálvia/menta/rosa, nome + % fora do
            hexágono em duas linhas (nada colado nem sobreposto no mobile) ── */}
        <section
          aria-label={t("insights.harmonyTitle")}
          style={{ background: "#ffffff", borderRadius: 24, border: "1px solid #f2edeb", padding: "20px 14px 18px", marginBottom: 14, boxShadow: "0 8px 24px rgba(87,66,61,.05)" }}
        >
          <p style={{ margin: 0, fontSize: 11.5, fontWeight: 800, letterSpacing: ".08em", textTransform: "uppercase", color: "#C98A9B", textAlign: "center" }}>{t("insights.harmonyKicker")}</p>
          <h2 style={{ margin: "6px 0 0", fontSize: 22, lineHeight: 1.2, fontWeight: 800, color: "#1d1b1a", fontFamily: "'Nunito', sans-serif", textAlign: "center" }}>{t("insights.harmonyTitle")}</h2>
          <p style={{ margin: "8px auto 0", maxWidth: 320, fontSize: 13.5, lineHeight: 1.6, color: "#57423d", textAlign: "center" }}>{t("insights.harmonySubtitle")}</p>

          <svg
            viewBox="0 0 360 292"
            width="100%"
            style={{ display: "block", maxWidth: 400, margin: "6px auto 0", overflow: "visible" }}
            role="img"
            aria-label={harmonyDimensions.map((d) => `${d.label} ${d.noData ? "—" : `${Math.round(d.valor * 100)}%`}`).join(", ")}
          >
            {/* anéis do hexágono: menta claro, sem preto */}
            {[82, 61.5, 41, 20.5].map((radius, ring) => (
              <polygon
                key={radius}
                points={polygonPoints(radius)}
                fill={ring === 0 ? "#eff9f1" : ring === 2 ? "rgba(255,217,222,.35)" : "none"}
                stroke={ring === 0 ? "#b9dcc4" : "#d8f0df"}
                strokeWidth={ring === 0 ? 1.5 : 1}
                strokeLinejoin="round"
              />
            ))}
            {/* base 50% em rosa tracejado */}
            <polygon
              points={polygonPoints(41)}
              fill="none"
              stroke="#fdb2bf"
              strokeWidth={1.5}
              strokeDasharray="5,4"
              strokeLinejoin="round"
            />
            {harmonyAngles.map((angle, index) => {
              const point = toPoint(angle, 82);
              return (
                <line key={index} x1={180} y1={150} x2={point.x} y2={point.y} stroke="#d8f0df" strokeWidth={1} />
              );
            })}
            <defs>
              <radialGradient id="radarGradient" cx="50%" cy="50%" r="55%">
                <stop offset="0%" stopColor="#d8f0df" stopOpacity="0.95" />
                <stop offset="65%" stopColor="#D8B7C8" stopOpacity="0.45" />
                <stop offset="100%" stopColor="#ffd9de" stopOpacity="0.55" />
              </radialGradient>
            </defs>
            <path
              d={harmonyDimensions.reduce((path, dimension, index) => {
                const point = toPoint(harmonyAngles[index], 82 * Math.max(dimension.valor, 0.04));
                return path + (index === 0 ? `M ${point.x.toFixed(1)} ${point.y.toFixed(1)}` : ` L ${point.x.toFixed(1)} ${point.y.toFixed(1)}`) + (index === harmonyDimensions.length - 1 ? " Z" : "");
              }, "")}
              fill="url(#radarGradient)"
              stroke="#C98A9B"
              strokeWidth={2.5}
              strokeLinejoin="round"
              strokeLinecap="round"
            />
            {/* equilíbrio geral no centro, longe dos percentuais das pontas */}
            <circle cx={180} cy={150} r={28} fill="rgba(255,255,255,.94)" stroke="#d8f0df" strokeWidth={1.5} />
            <text x={180} y={146} textAnchor="middle" fontSize={18} fontWeight={800} fill="#7A4658" fontFamily="'Nunito', sans-serif">{overallHarmonyPct}%</text>
            <text x={180} y={161} textAnchor="middle" fontSize={7.5} fontWeight={700} letterSpacing=".04em" fill="#57423d" fontFamily="'Nunito', sans-serif">{l("EQUILÍBRIO", "BALANCE")}</text>
            {harmonyDimensions.map((dimension, index) => {
              const point = toPoint(harmonyAngles[index], 82 * Math.max(dimension.valor, 0.04));
              return (
                <circle key={dimension.label} cx={point.x} cy={point.y} r={5.5} fill={dimension.cor} stroke="#ffffff" strokeWidth={2} />
              );
            })}
            {/* rótulos: nome numa linha, % na outra, ancorados para fora */}
            {harmonyDimensions.map((dimension, index) => {
              const angle = harmonyAngles[index];
              const point = toPoint(angle, 106);
              const cos = Math.cos(angle);
              const anchor = cos > 0.35 ? "start" : cos < -0.35 ? "end" : "middle";
              const x = point.x + (anchor === "start" ? 4 : anchor === "end" ? -4 : 0);
              return (
                <g key={`${dimension.label}-label`} fontFamily="'Nunito', sans-serif">
                  <text x={x} y={point.y - 3} textAnchor={anchor} fontSize={13} fontWeight={700} fill="#1d1b1a">
                    {dimension.label}
                  </text>
                  <text x={x} y={point.y + 14} textAnchor={anchor} fontSize={12.5} fontWeight={800} fill={dimension.ink}>
                    {dimension.noData ? l("sem dados", "no data") : `${Math.round(dimension.valor * 100)}%`}
                  </text>
                </g>
              );
            })}
          </svg>

          <div style={{ display: "flex", justifyContent: "center", flexWrap: "wrap", gap: "8px 20px", marginTop: 10 }}>
            <span style={{ display: "inline-flex", alignItems: "center", gap: 7, fontSize: 12.5, fontWeight: 700, color: "#57423d" }}>
              <span aria-hidden="true" style={{ width: 18, borderTop: "2.5px solid #C98A9B", borderRadius: 999 }} />
              {l("Atual", "Current")}
            </span>
            <span style={{ display: "inline-flex", alignItems: "center", gap: 7, fontSize: 12.5, fontWeight: 700, color: "#57423d" }}>
              <span aria-hidden="true" style={{ width: 18, borderTop: "2px dashed #fdb2bf" }} />
              {l("Base (50%)", "Baseline (50%)")}
            </span>
          </div>
          <p style={{ margin: "10px 0 0", fontSize: 12.5, lineHeight: 1.55, color: "#57423d", textAlign: "center" }}>
            {t("insights.comparisonBase")} · {t("insights.overallBalance")}: <strong style={{ color: "#7A4658" }}>{overallHarmonyPct}%</strong>
          </p>
          <button
            type="button"
            onClick={() => navigate("/goals")}
            style={{
              display: "block", width: "100%", minHeight: 48, marginTop: 14,
              border: "1.5px solid #b9dcc4", borderRadius: 999, cursor: "pointer",
              background: "#d8f0df", color: "#7A4658",
              fontSize: 14, fontWeight: 800, fontFamily: "'Nunito', sans-serif",
            }}
          >
            {l("Ver detalhes das metas →", "See goal details →")}
          </button>
        </section>

        <h2 style={{ margin: "20px 0 12px", fontSize: 18, fontWeight: 800, color: "#1d1b1a", fontFamily: "'Nunito', sans-serif" }}>{t("insights.correlatedDimensions")}</h2>
        <div style={{ display: "grid", gridTemplateColumns: "repeat(2, minmax(0, 1fr))", gap: 10, marginBottom: 14 }}>
          {harmonyDimensions.map((dimension) => (
            <div
              key={dimension.label}
              style={{ background: "#ffffff", border: "1px solid #f2edeb", borderRadius: 18, padding: "14px", boxShadow: "0 6px 18px rgba(87,66,61,.05)", minWidth: 0 }}
            >
              <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", gap: 8 }}>
                <span style={{ fontSize: 13.5, fontWeight: 700, color: "#1d1b1a", overflowWrap: "anywhere" }}>{dimension.emoji} {dimension.label}</span>
                <span style={{ flexShrink: 0, borderRadius: 999, background: dimension.soft, color: dimension.ink, fontSize: 13, fontWeight: 800, padding: "4px 10px", fontVariantNumeric: "tabular-nums" }}>
                  {dimension.noData ? "—" : `${Math.round(dimension.valor * 100)}%`}
                </span>
              </div>
              <div style={{ height: 7, borderRadius: 999, background: "#f2edeb", overflow: "hidden", marginTop: 12 }} aria-hidden="true">
                <div style={{ width: `${Math.min(100, Math.max(0, dimension.valor * 100))}%`, height: "100%", borderRadius: 999, background: dimension.cor, transition: "width .5s ease" }} />
              </div>
              {dimension.noData && (
                <span style={{ display: "block", marginTop: 8, fontSize: 11.5, lineHeight: 1.45, fontWeight: 600, color: "#57423d" }}>{t("insights.moreCheckins")}</span>
              )}
            </div>
          ))}
        </div>
        </>)}

        {/* ── Correlações ─────────────────────────────────────── */}
        {insightTab === "padroes" && (() => {
          const sleepArr   = history.filter(h => h.sono != null).map(h => ({ humor: h.humor, sono: h.sono! }));
          const corSleepMood = buildNumericAssociation(sleepArr.map(x => ({ left: x.sono, right: x.humor })));
          const corEnergyMood = buildNumericAssociation(history.map(h => ({ left: h.energia, right: h.humor })));
          const habits = state.habits || [];
          const habitsByDate = history.map(h => {
            const dateStr = h.date;
            const done = habits.filter(hab => hab.completions?.some(c => c.date?.startsWith(dateStr))).length;
            const total = habits.filter(hab => hab.frequency === 'daily').length;
            return { pct: total > 0 ? done / total : 0, humor: h.humor };
          });
          const corHabitsMood = buildNumericAssociation(habitsByDate.map(x => ({ left: x.pct, right: x.humor })));

          const corItems = [
            { label: l("Sono ↔ Humor", "Sleep ↔ Mood"), association: corSleepMood, icon: "🌙" },
            { label: l("Energia ↔ Humor", "Energy ↔ Mood"), association: corEnergyMood, icon: "⚡" },
            { label: l("Hábitos ↔ Humor", "Habits ↔ Mood"), association: corHabitsMood, icon: "🔁" },
          ].flatMap(item => item.association ? [{ ...item, cor: item.association.coefficient, sampleCount: item.association.sampleCount, confidence: item.association.confidence }] : []);

          if (corItems.length === 0) return null;

          const label = (r: number) => {
            const abs = Math.abs(r);
            const dir = r >= 0 ? l("positiva", "positive") : l("negativa", "negative");
            if (abs >= 0.6) return l(`forte ${dir}`, `strong ${dir}`);
            if (abs >= 0.3) return l(`moderada ${dir}`, `moderate ${dir}`);
            return l(`fraca ${dir}`, `weak ${dir}`);
          };

          return (
            <div style={{ borderRadius: 24, border: "1px solid #f2edeb", background: "#ffffff", boxShadow: "0 8px 24px rgba(87,66,61,.05)", padding: "24px 20px", marginBottom: 20 }}>
              <p style={{ fontSize: 11.5, fontWeight: 800, letterSpacing: ".08em", textTransform: "uppercase", color: "#C98A9B", margin: "0 0 16px" }}>
                {t("insights.periodCorrelations")}
              </p>
              <div style={{ display: "flex", flexDirection: "column", gap: 18 }}>
                {corItems.map(item => {
                  const abs = Math.abs(item.cor);
                  const barColor = item.cor >= 0 ? "#C98A9B" : "#7d444f";
                  return (
                    <div key={item.label}>
                      <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", gap: 10, marginBottom: 8 }}>
                        <span style={{ fontSize: 13.5, fontWeight: 700, color: "#1d1b1a", display: "flex", alignItems: "center", gap: 7 }}>
                          {item.icon} {item.label}
                        </span>
                        <span style={{ flexShrink: 0, fontSize: 12.5, fontWeight: 800, color: barColor, whiteSpace: "nowrap" }}>
                          {label(item.cor)} ({item.cor >= 0 ? "+" : ""}{(item.cor * 100).toFixed(0)}%)
                        </span>
                      </div>
                      <div style={{ height: 7, borderRadius: 999, background: "#f2edeb", overflow: "hidden" }}>
                        <div style={{ width: `${abs * 100}%`, height: "100%", borderRadius: 999, background: barColor, transition: "width 0.5s ease" }} />
                      </div>
                      <p style={{ fontSize: 12, color: "#57423d", margin: "7px 0 0", lineHeight: 1.55 }}>
                        {l(`Associação em ${item.sampleCount} dias (${item.confidence === "high" ? "boa base" : "base inicial"}). Não prova causa.`, `Association across ${item.sampleCount} days (${item.confidence === "high" ? "good evidence" : "initial evidence"}). It does not prove cause.`)}
                      </p>
                    </div>
                  );
                })}
              </div>
            </div>
          );
        })()}

        {/* ── Fatores: o que influencia seu humor ── */}
        {insightTab === "padroes" && factorAssociations.length > 0 && (() => {

          const FACTOR_LABELS: Record<string, { label: string; icon: string }> = {
            good_sleep:     { label: l("Sono bom", "Good sleep"), icon: "😴" },
            exercise:       { label: l("Exercício", "Exercise"), icon: "🏋️" },
            healthy_meal:   { label: l("Alimentação saudável", "Healthy meal"), icon: "🥗" },
            fresh_air:      { label: l("Ar fresco", "Fresh air"), icon: "🌿" },
            good_talk:      { label: l("Boa conversa", "Good conversation"), icon: "💬" },
            kind_words:     { label: l("Palavras gentis", "Kind words"), icon: "❤️" },
            support:        { label: l("Apoio", "Support"), icon: "🤝" },
            small_win:      { label: l("Pequena vitória", "Small win"), icon: "⭐" },
            finished_task:  { label: l("Tarefa concluída", "Task completed"), icon: "✅" },
            feeling_valued: { label: l("Me senti valorizada", "Felt valued"), icon: "🏆" },
            music:          { label: l("Música", "Music"), icon: "🎵" },
            time_outside:   { label: l("Ao ar livre", "Time outside"), icon: "🌳" },
            hobby:          { label: "Hobby",              icon: "🎨" },
            self_trust:     { label: l("Confiança em mim", "Self-trust"), icon: "💪" },
            rest:           { label: l("Descanso", "Rest"), icon: "🛋️" },
          };

          const factorDeltas = factorAssociations.map((association) => ({
            fid: association.factor,
            avgWith: association.averageWith,
            avgWithout: association.averageWithout,
            delta: association.difference,
            count: association.withFactorCount,
            sampleCount: association.sampleCount,
            confidence: association.confidence,
            description: association.description,
          }));

          const positive = factorDeltas.filter(x => x.delta > 0).sort((a, b) => b.delta - a.delta).slice(0, 5);
          const negative = factorDeltas.filter(x => x.delta < 0).sort((a, b) => a.delta - b.delta).slice(0, 3);

          if (positive.length === 0 && negative.length === 0) return null;

          return (
            <div style={{
              borderRadius: 24, border: "1px solid #f2edeb",
              background: "#ffffff", boxShadow: "0 8px 24px rgba(87,66,61,.05)",
              padding: "24px 20px", marginBottom: 20,
            }}>
              <p style={{ fontSize: 11.5, fontWeight: 800, letterSpacing: ".08em", textTransform: "uppercase", color: "#C98A9B", margin: "0 0 16px" }}>
                {t("insights.moodInfluences")}
              </p>

              {positive.length > 0 && (
                <>
                  <p style={{ fontSize: 11.5, fontWeight: 800, color: "#7A4658", textTransform: "uppercase", letterSpacing: ".07em", margin: "0 0 12px", lineHeight: 1.5 }}>
                    {l("✨ Associações em registros de humor mais alto", "✨ Associations in higher-mood entries")}
                  </p>
                  <div style={{ display: "flex", flexDirection: "column", gap: 16, marginBottom: negative.length > 0 ? 20 : 0 }}>
                    {positive.map(item => {
                      const meta = FACTOR_LABELS[item.fid] ?? { label: item.fid, icon: "•" };
                      return (
                        <div key={item.fid}>
                          <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", gap: 10, marginBottom: 8 }}>
                            <span style={{ fontSize: 13.5, fontWeight: 700, color: "#1d1b1a", display: "flex", alignItems: "center", gap: 7 }}>
                              {meta.icon} {meta.label}
                            </span>
                            <span style={{ flexShrink: 0, borderRadius: 999, background: "#d8f0df", padding: "3px 10px", fontSize: 12.5, fontWeight: 800, color: "#7A4658", whiteSpace: "nowrap" }}>
                              +{item.delta.toFixed(1)} pts
                            </span>
                          </div>
                          <div style={{ height: 7, borderRadius: 999, background: "#f2edeb", overflow: "hidden" }}>
                            <div style={{ width: `${Math.min(100, (item.delta / 10) * 100 * 3)}%`, height: "100%", borderRadius: 999, background: "#D8B7C8", transition: "width .5s ease" }} />
                          </div>
                          <p style={{ fontSize: 12, color: "#57423d", margin: "7px 0 0", lineHeight: 1.55 }}>
                            {l(
                              `Com: ${item.avgWith.toFixed(1)}/10 · sem: ${item.avgWithout.toFixed(1)}/10 · ${item.sampleCount} dias (${item.confidence === "high" ? "boa base" : "base inicial"}). Associação não prova causa.`,
                              `With: ${item.avgWith.toFixed(1)}/10 · without: ${item.avgWithout.toFixed(1)}/10 · ${item.sampleCount} days (${item.confidence === "high" ? "solid base" : "early base"}). Association does not prove causation.`,
                            )}
                          </p>
                        </div>
                      );
                    })}
                  </div>
                </>
              )}

              {negative.length > 0 && (
                <>
                  <p style={{ fontSize: 11.5, fontWeight: 800, color: "#7d444f", textTransform: "uppercase", letterSpacing: ".07em", margin: "0 0 12px", lineHeight: 1.5 }}>
                    {l("😔 Associações em registros de humor mais baixo", "😔 Associations in lower-mood entries")}
                  </p>
                  <div style={{ display: "flex", flexDirection: "column", gap: 16 }}>
                    {negative.map(item => {
                      const meta = FACTOR_LABELS[item.fid] ?? { label: item.fid, icon: "•" };
                      return (
                        <div key={item.fid}>
                          <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", gap: 10, marginBottom: 8 }}>
                            <span style={{ fontSize: 13.5, fontWeight: 700, color: "#1d1b1a", display: "flex", alignItems: "center", gap: 7 }}>
                              {meta.icon} {meta.label}
                            </span>
                            <span style={{ flexShrink: 0, borderRadius: 999, background: "#ffd9de", padding: "3px 10px", fontSize: 12.5, fontWeight: 800, color: "#7d444f", whiteSpace: "nowrap" }}>
                              {item.delta.toFixed(1)} pts
                            </span>
                          </div>
                          <div style={{ height: 7, borderRadius: 999, background: "#f2edeb", overflow: "hidden" }}>
                            <div style={{ width: `${Math.min(100, (Math.abs(item.delta) / 10) * 100 * 3)}%`, height: "100%", borderRadius: 999, background: "#fdb2bf", transition: "width .5s ease" }} />
                          </div>
                          <p style={{ fontSize: 12, color: "#57423d", margin: "7px 0 0", lineHeight: 1.55 }}>
                            {l(
                              `Com: ${item.avgWith.toFixed(1)}/10 · sem: ${item.avgWithout.toFixed(1)}/10 · ${item.sampleCount} dias (${item.confidence === "high" ? "boa base" : "base inicial"}). Associação não prova causa.`,
                              `With: ${item.avgWith.toFixed(1)}/10 · without: ${item.avgWithout.toFixed(1)}/10 · ${item.sampleCount} days (${item.confidence === "high" ? "solid base" : "early base"}). Association does not prove causation.`,
                            )}
                          </p>
                        </div>
                      );
                    })}
                  </div>
                </>
              )}
            </div>
          );
        })()}

        {/* ── #4: Ciclo de Humor — card com phase + cycleEstimate ── */}
        {insightTab === "agora" && cycleReport.phase !== "insufficient_data" && (
          <div style={{
            borderRadius: 16, border: `1.5px solid ${phaseColor}33`,
            background: "rgba(255,253,249,.97)",
            overflow: "hidden", marginBottom: "calc(var(--a))",
          }}>
            {/* Header com fase atual */}
            <div style={{
              padding: "12px 14px", borderBottom: `1px solid ${phaseColor}20`,
              background: `${phaseColor}10`,
              display: "flex", alignItems: "center", justifyContent: "space-between",
            }}>
              <div style={{ display: "flex", alignItems: "center", gap: 8 }}>
                <span style={{ fontSize: 18 }}>{cycleReport.phaseEmoji}</span>
                <div>
                  <p style={{ fontSize: 10, fontWeight: 800, color: phaseColor, textTransform: "uppercase", letterSpacing: ".1em", margin: 0 }}>
                    {l("Ciclo de humor", "Mood cycle")}
                  </p>
                  <p style={{ fontSize: 13, fontWeight: 700, color: "var(--text-1)", margin: 0 }}>
                    {currentPhaseLabel}
                    <span style={{ fontSize: 11, fontWeight: 400, color: "var(--text-3)", marginLeft: 6 }}>
                      {l(
                        `${cycleReport.daysInPhase} dia${cycleReport.daysInPhase !== 1 ? "s" : ""} nesta fase`,
                        `${cycleReport.daysInPhase} ${cycleReport.daysInPhase === 1 ? "day" : "days"} in this phase`,
                      )}
                    </span>
                  </p>
                </div>
              </div>
              <div style={{ textAlign: "right" }}>
                        <p style={{ fontSize: 10, color: "var(--text-3)", margin: "0 0 2px" }}>{t("insights.stability")}</p>
                <p style={{ fontSize: 16, fontWeight: 800, color: phaseColor, margin: 0 }}>
                  {cycleReport.stabilityScore}
                  <span style={{ fontSize: 11, fontWeight: 400 }}>/100</span>
                </p>
                <p style={{ fontSize: 10, color: "var(--text-3)", margin: 0 }}>{l("Estabilidade", "Stability")} · {stabilityScoreLabel}</p>
              </div>
            </div>

            {/* Corpo — métricas + cycleEstimate */}
            <div style={{ padding: "12px 14px" }}>
              <p style={{ fontSize: 12, color: "var(--text-2)", lineHeight: 1.55, margin: "0 0 10px" }}>
                {localizedPhaseDescription}
              </p>

              {/* ── Chip fase menstrual ── */}
              {cycleReport.menstrualModulator.detected && (() => {
                const mm = cycleReport.menstrualModulator;
                const emoji =
                  mm.cyclePhase === 'menstrual'    ? '🩸' :
                  mm.cyclePhase === 'follicular'   ? '🌱' :
                  mm.cyclePhase === 'ovulatory'    ? '✨' :
                  mm.cyclePhase === 'luteal_early' ? '🍂' :
                  mm.cyclePhase === 'luteal_late'  ? '🌧️' : '🔄';
                return (
                  <div style={{
                    display: 'inline-flex', alignItems: 'center', gap: 5,
                    padding: '4px 10px', borderRadius: 999,
                    background: `${phaseColor}14`,
                    border: `1px solid ${phaseColor}30`,
                    marginBottom: 12,
                  }}>
                    <span style={{ fontSize: 13 }}>{emoji}</span>
                    <span style={{ fontSize: 11, fontWeight: 700, color: phaseColor }}>
                      {formatEstimatedMenstrualPhase(mm.cyclePhaseLabel, mm.estimatedCycleDay)}
                    </span>
                  </div>
                );
              })()}

              {/* ── Sparkline 7 dias ── */}
              {sparklineData.length >= 2 && (() => {
                const W = 280, H = 56, PAD = 6;
                const n = sparklineData.length;
                const xStep = (W - PAD * 2) / Math.max(n - 1, 1);
                // normaliza 1-10 → 0-H (invertido porque SVG y cresce para baixo)
                const toY = (v: number) => PAD + (H - PAD * 2) * (1 - (Math.max(1, Math.min(10, v)) - 1) / 9);
                const toX = (i: number) => PAD + i * xStep;
                // smooth path via cubic bezier (catmull-rom approx)
                const smoothPath = (key: 'humor' | 'energia') => {
                  if (sparklineData.length < 2) return '';
                  const points = sparklineData.map((d, i) => [toX(i), toY(d[key])] as [number, number]);
                  let d = `M ${points[0][0].toFixed(1)} ${points[0][1].toFixed(1)}`;
                  for (let i = 1; i < points.length; i++) {
                    const prev = points[i - 1];
                    const curr = points[i];
                    const cpX = (prev[0] + curr[0]) / 2;
                    d += ` C ${cpX.toFixed(1)} ${prev[1].toFixed(1)}, ${cpX.toFixed(1)} ${curr[1].toFixed(1)}, ${curr[0].toFixed(1)} ${curr[1].toFixed(1)}`;
                  }
                  return d;
                };
                const lastI = n - 1;
                // dia da semana abreviado
                const dayLabel = (dateStr: string) => weekdayNarrow.format(new Date(`${dateStr}T12:00:00Z`));
                return (
                  <div style={{ marginBottom: 12, padding: "8px 10px", borderRadius: 12, background: `${phaseColor}08`, border: `1px solid ${phaseColor}18` }}>
                    <p style={{ fontSize: 10, fontWeight: 800, letterSpacing: ".1em", textTransform: "uppercase", color: "var(--text-3)", margin: "0 0 6px" }}>
                      {l("Curva da semana", "Weekly curve")}
                    </p>
                    <svg viewBox={`0 0 ${W} ${H + 16}`} width="100%" style={{ display: "block", overflow: "visible" }}>
                      {/* linhas de grade sutis */}
                      {[3, 5, 7].map(v => (
                        <line key={v}
                          x1={PAD} y1={toY(v).toFixed(1)}
                          x2={W - PAD} y2={toY(v).toFixed(1)}
                          stroke="rgba(0,0,0,.06)" strokeWidth="1"
                        />
                      ))}
                      {/* linha energia */}
                      <path d={smoothPath('energia')} fill="none"
                        stroke="var(--insights-energy-series)" strokeWidth="2"
                        strokeLinecap="round" strokeLinejoin="round" opacity="0.9"
                      />
                      {/* linha humor */}
                      <path d={smoothPath('humor')} fill="none"
                        stroke="var(--insights-mood-series)" strokeWidth="2.2"
                        strokeLinecap="round" strokeLinejoin="round"
                      />
                      {/* ponto hoje (último) */}
                      <circle
                        cx={toX(lastI).toFixed(1)} cy={toY(sparklineData[lastI].humor).toFixed(1)}
                        r="3.5" fill="var(--insights-mood-series)" stroke="#fff" strokeWidth="1.5"
                      />
                      <circle
                        cx={toX(lastI).toFixed(1)} cy={toY(sparklineData[lastI].energia).toFixed(1)}
                        r="2.8" fill="var(--insights-energy-series)" stroke="#fff" strokeWidth="1"
                      />
                      {/* labels de dia */}
                      {sparklineData.map((d, i) => (
                        <text key={d.date} x={toX(i).toFixed(1)} y={H + 13}
                          textAnchor="middle" fontSize="8"
                          fill={i === lastI ? phaseColor : "var(--text-3)"}
                          fontWeight={i === lastI ? "800" : "400"}
                        >
                          {dayLabel(d.date)}
                        </text>
                      ))}
                    </svg>
                    <div style={{ display: "flex", gap: 10, marginTop: 2 }}>
                      <div style={{ display: "flex", alignItems: "center", gap: 4 }}>
                        <div style={{ width: 14, height: 2.5, borderRadius: 2, background: "var(--insights-mood-series)" }} />
                        <span style={{ fontSize: 9, color: "var(--text-3)" }}>{l("Humor", "Mood")}</span>
                      </div>
                      <div style={{ display: "flex", alignItems: "center", gap: 4 }}>
                        <div style={{ width: 14, height: 2.5, borderRadius: 2, background: "var(--insights-energy-series)" }} />
                        <span style={{ fontSize: 9, color: "var(--text-3)" }}>{t("insights.energy")}</span>
                      </div>
                    </div>
                  </div>
                );
              })()}

              {/* Barra de progresso do ciclo estimado */}
              {cycleReport.cycleEstimate.hasEnoughData && cycleReport.cycleEstimate.estimatedLengthDays && cycleReport.cycleEstimate.currentDayInCycle !== null && (
                <div style={{ marginBottom: 12 }}>
                  <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", marginBottom: 4 }}>
                    <p style={{ fontSize: 11, fontWeight: 700, color: "var(--text-2)", margin: 0 }}>
                      {l(
                        `Dia ${cycleReport.cycleEstimate.currentDayInCycle} do ciclo estimado`,
                        `Day ${cycleReport.cycleEstimate.currentDayInCycle} of the estimated cycle`,
                      )}
                    </p>
                    <p style={{ fontSize: 10, color: "var(--text-3)", margin: 0 }}>
                      {l(
                        `~${cycleReport.cycleEstimate.estimatedLengthDays} dias`,
                        `~${cycleReport.cycleEstimate.estimatedLengthDays} days`,
                      )}
                    </p>
                  </div>
                  <div style={{ height: 6, borderRadius: 999, background: "rgba(0,0,0,.06)", overflow: "hidden" }}>
                    <div style={{
                      width: `${Math.min(100, (cycleReport.cycleEstimate.currentDayInCycle / cycleReport.cycleEstimate.estimatedLengthDays) * 100)}%`,
                      height: "100%", borderRadius: 999, background: phaseColor,
                      transition: "width 0.6s ease",
                    }} />
                  </div>
                </div>
              )}

              <div style={{
                display: "flex", alignItems: "center", justifyContent: "space-between",
                padding: "9px 10px", borderRadius: 12,
                background: "rgba(255,255,255,.62)", border: "1px solid rgba(0,0,0,.06)",
                marginBottom: 10,
              }}>
                <div>
                  <p style={{ fontSize: 10, fontWeight: 800, letterSpacing: ".1em", textTransform: "uppercase", color: "var(--text-3)", margin: "0 0 3px" }}>
                    {t("insights.weeklyConsistency")}
                  </p>
                  <div style={{ height: 5, width: 96, borderRadius: 999, background: "rgba(0,0,0,.08)", overflow: "hidden" }}>
                    <div style={{
                      height: "100%", borderRadius: 999, transition: "width .6s ease",
                      width: `${consistencyScore}%`,
                      background: consistencyScore >= 70 ? "var(--accent-sage)" : consistencyScore >= 40 ? "var(--accent-sky)" : "var(--accent-peach)",
                    }} />
                  </div>
                </div>
                <span style={{
                  fontSize: 18, fontWeight: 800,
                  color: consistencyScore >= 70 ? "var(--accent-sage)" : consistencyScore >= 40 ? "var(--accent-sky)" : "var(--accent-peach)",
                }}>
                  {consistencyScore}<span style={{ fontSize: 10, fontWeight: 400 }}>/100</span>
                </span>
              </div>

              {/* Métricas 7d */}
              <div style={{ display: "flex", gap: 8, marginBottom: 10 }}>
                {[
                  { label: l("Humor · 7 dias", "Mood · 7 days"), val: cycleReport.avgMood7d, color: "var(--accent-sage)" },
                  { label: l("Energia · 7 dias", "Energy · 7 days"), val: cycleReport.avgEnergy7d, color: "var(--accent-sky)" },
                  ...(cycleReport.avgSleep7d ? [{ label: l("Sono · 7 dias", "Sleep · 7 days"), val: cycleReport.avgSleep7d, color: "var(--accent-peach)" }] : []),
                ].map(m => (
                  <div key={m.label} style={{ flex: 1, padding: "8px 10px", borderRadius: 10, background: `${m.color}15`, border: `1px solid ${m.color}30`, textAlign: "center" }}>
                    <p style={{ fontSize: 10, color: "var(--text-3)", margin: "0 0 2px" }}>{m.label}</p>
                    <p style={{ fontSize: 15, fontWeight: 800, color: m.color, margin: 0 }}>
                      {m.val.toFixed(1)}<span style={{ fontSize: 9, fontWeight: 400 }}>/10</span>
                    </p>
                  </div>
                ))}
              </div>

              {/* Tip da fase */}
              <div style={{ padding: "8px 10px", borderRadius: 10, background: `${phaseColor}10`, border: `1px solid ${phaseColor}20` }}>
                <p style={{ fontSize: 11, color: phaseColor, margin: 0, lineHeight: 1.5, fontWeight: 600 }}>
                  💡 {localizedPhaseTip}
                </p>
              </div>

              <div style={{
                marginTop: 8,
                display: "flex",
                alignItems: "center",
                justifyContent: "space-between",
                gap: 10,
                padding: "8px 10px",
                borderRadius: 10,
                background: "rgba(255,255,255,.56)",
                border: "1px solid rgba(0,0,0,.06)",
              }}>
                <p style={{ fontSize: 10, fontWeight: 800, letterSpacing: ".1em", textTransform: "uppercase", color: "var(--text-3)", margin: 0 }}>
                  {t("insights.energyForecastToday")}
                </p>
                <span style={{ background: `${phaseColor}18`, color: phaseColor, borderRadius: 999, padding: "4px 9px", fontSize: 11, fontWeight: 800 }}>
                  {localizedEnergyForecast}
                </span>
              </div>

              {/* Warning flags */}
              {cycleReport.warningFlags.length > 0 && (
                <div style={{ marginTop: 8, display: "flex", flexWrap: "wrap", gap: 5 }}>
                  {cycleReport.warningFlags.map(flag => {
                    return (
                      <span key={flag} style={{
                        fontSize: 10, padding: "3px 8px", borderRadius: 999,
                        background: "var(--phase-accent-soft)", color: "var(--phase-accent-text)",
                        border: "1px solid var(--phase-border)", fontWeight: 600,
                      }}>
                        ⚠ {localizeWarningFlag(flag)}
                      </span>
                    );
                  })}
                </div>
              )}

              {phaseHistory.length > 0 && (
                <div className="insights-recent-phase-history">
                  <p className="insights-recent-phase-history__title">
                    {t("insights.recentPhases")}
                  </p>
                  <div className="insights-recent-phase-history__list">
                    {phaseHistory.slice(-6).map((item) => {
                      const color = getPhaseColor(item.phase);
                      const label = phaseLabel(item.phase, PHASE_CONFIG[item.phase]?.label ?? item.phase);
                      return (
                        <span
                          key={`${item.phase}-${item.startDate}-${item.endDate}`}
                          className="insights-recent-phase-history__item"
                          style={{ "--phase-color": color } as React.CSSProperties}
                        >
                          <span className="insights-recent-phase-history__emoji">{PHASE_CONFIG[item.phase]?.emoji ?? "•"}</span>
                          <span className="insights-recent-phase-history__label">{label}</span>
                          <span className="insights-recent-phase-history__date">{formatPhaseHistoryRange(item.startDate, item.endDate, locale)}</span>
                        </span>
                      );
                    })}
                  </div>
                </div>
              )}
            </div>
          </div>
        )}

        {/* ── Seção: Hábitos e Momentum ──────────────────────── */}
        {insightTab === "padroes" && (() => {
          const habits = state.habits || [];
          if (habits.length === 0) return null;

          const activeStreaks = habits.filter(h => h.streakCount > 0).sort((a, b) => b.streakCount - a.streakCount);
          const completedToday = habits.filter(h => (h.completions?.length ?? 0) > 0);
          const totalToday = habits.filter(h => h.frequency === 'daily').length;
          const bestHabit = habits.reduce((best, h) => h.bestStreak > (best?.bestStreak ?? 0) ? h : best, habits[0]);

          return (
            <div style={{
              borderRadius: 18, border: "1.5px solid var(--warm-border)",
              background: "rgba(255,255,255,0.62)",
              backdropFilter: "blur(16px)",
              padding: "14px",
              marginBottom: "calc(var(--a))",
            }}>
              <p style={{ fontSize: 10, fontWeight: 800, letterSpacing: ".12em", textTransform: "uppercase", color: "var(--text-3)", margin: "0 0 12px" }}>
                {t("insights.habitMomentum")}
              </p>

              {/* Today's progress */}
              {totalToday > 0 && (
                <div style={{ marginBottom: 12 }}>
                  <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", marginBottom: 6 }}>
                    <span style={{ fontSize: 12, fontWeight: 700, color: "var(--text-2)" }}>{t("common.today")}</span>
                    <span style={{ fontSize: 12, fontWeight: 800, color: completedToday.length === totalToday ? "var(--accent-sage)" : "var(--text-2)" }}>
                      {completedToday.length}/{totalToday}
                    </span>
                  </div>
                  <div style={{ height: 6, borderRadius: 999, background: "rgba(0,0,0,.06)", overflow: "hidden" }}>
                    <div style={{
                      width: `${(completedToday.length / totalToday) * 100}%`,
                      height: "100%", borderRadius: 999,
                      background: completedToday.length === totalToday
                        ? "var(--accent-sage)"
                        : "linear-gradient(90deg, var(--accent-sky), var(--accent-sage))",
                      transition: "width 0.5s ease",
                    }} />
                  </div>
                </div>
              )}

              {/* Active streaks */}
              {activeStreaks.length > 0 && (
                <div style={{ marginBottom: 12 }}>
                  <p style={{ fontSize: 9, fontWeight: 800, color: "var(--text-3)", margin: "0 0 8px", textTransform: "uppercase", letterSpacing: ".1em" }}>
                    {t("insights.currentStreak")}
                  </p>
                  <div style={{ display: "flex", flexDirection: "column", gap: 6 }}>
                    {activeStreaks.slice(0, 3).map(h => (
                      <div key={h.id} style={{ display: "flex", alignItems: "center", gap: 10 }}>
                        <span style={{ fontSize: 18, width: 28, textAlign: "center" }}>{h.icon || "✨"}</span>
                        <span style={{ flex: 1, fontSize: 12, fontWeight: 600, color: "var(--text-1)" }}>{h.title}</span>
                        <span style={{ fontSize: 12, fontWeight: 800, color: "var(--accent-peach)", display: "flex", alignItems: "center", gap: 3 }}>
                          🔥 {h.streakCount}d
                        </span>
                      </div>
                    ))}
                  </div>
                </div>
              )}

              {/* Best habit */}
              {bestHabit && bestHabit.bestStreak > 0 && (
                <div style={{
                  padding: "8px 10px", borderRadius: 10,
                  background: "var(--phase-accent-soft)", border: "1px solid var(--phase-border)",
                  display: "flex", alignItems: "center", gap: 10, marginBottom: 0,
                }}>
                  <span style={{ fontSize: 18 }}>🏆</span>
                  <div>
                    <p style={{ fontSize: 10, color: "var(--phase-accent-text)", fontWeight: 700, margin: "0 0 1px", textTransform: "uppercase" }}>
                      {t("insights.bestStreak")}
                    </p>
                    <p style={{ fontSize: 12, fontWeight: 700, color: "var(--text-1)", margin: 0 }}>
                      {bestHabit.title} — {bestHabit.bestStreak} dias
                    </p>
                  </div>
                </div>
              )}

            </div>
          );
        })()}

        {/* ── Leitura da Airia (agrupada) ── */}
        {insightTab === "agora" && (
          <p style={{ margin: "0 0 8px", fontSize: 10, fontWeight: 850, letterSpacing: ".12em", textTransform: "uppercase", color: "var(--accent-peach-ink)" }}>
            {l("Leitura da Airia", "Airia's reading")}
          </p>
        )}
        {/* ── AI Insight Card ── */}
        {insightTab === "agora" && insightPhase === "idle" && (
          <AuraButtonV2
            onClick={fetchInsight}
            className="btn btn-primary btn-full insights-cta-btn"
          >
            {l("Analisar padrão", "Analyze pattern")}
          </AuraButtonV2>
        )}

        {insightTab === "agora" && insightPhase === "loading" && (
          <div className="insights-loading-card">
            <div className="insights-loading-icon" />
            <p className="insights-loading-text">{t("insights.readingWeek")}</p>
          </div>
        )}

        {insightTab === "agora" && insightPhase === "done" && aiInsight && (() => {
          const cor = CAT_COLOR[aiInsight.category] ?? "var(--atomic-tangerine)";
          return (
            <div
              className="insights-ai-card"
              style={{ "--ai-cor": cor } as React.CSSProperties}
            >
              {/* insight header */}
              <div className="insights-ai-body">
                <p className="insights-ai-eyebrow">{t("insights.rhythmPattern")}</p>
                <p className="insights-ai-text">{aiInsight.insight}</p>
              </div>

              {/* action row */}
              <div className="insights-ai-action">
                <div className="insights-ai-action-content">
                  <p className="insights-ai-action-label">{t("insights.adjustNextWeek")}</p>
                  <p className="insights-ai-action-text">{aiInsight.action}</p>
                  {insightDecision && (
                    <p style={{ margin: "6px 0 0", fontSize: 11, color: "var(--text-3)", lineHeight: 1.4 }}>
                      {insightDecision.canSaveToPlanner ? insightDecision.evidence : insightDecision.reason}
                    </p>
                  )}
                </div>
                <button
                  className="insights-ai-save-btn"
                  onClick={insightDecision?.canSaveToPlanner ? applyAction : () => navigate("/checkin")}
                  disabled={taskAdded}
                >
                  {taskAdded ? l("✓ Salvo", "✓ Saved") : insightDecision?.canSaveToPlanner ? l("Guardar como próximo passo", "Save as a next step") : l("Continuar registrando", "Keep recording")}
                </button>
              </div>
            </div>
          );
        })()}

        {/* ── Compartilhamento semanal ── */}
        {insightTab === "agora" && insightPhase === "done" && aiInsight && (
          <WeeklyShareCard
            phaseName={currentPhaseLabel}
            phaseColor={getPhaseColor(cycleReport.phase)}
            avgMood={periodData.avgMood}
            avgEnergy={periodData.avgEnergy}
            insight={aiInsight.insight.slice(0, 120)}
            weekLabel={`${toLocalNoon(periodRange.start).toLocaleDateString(locale, { day: "numeric", month: "short" })} – ${toLocalNoon(periodRange.end).toLocaleDateString(locale, { day: "numeric", month: "short" })}`}
          />
        )}

        {/* ── Highlights da semana ───────────────────────────── */}
        {insightTab === "agora" && insightPhase === "done" && highlights.length > 0 && (
          <div style={{
            borderRadius: 18,
            border: "1.5px solid var(--phase-border)",
            background: "var(--accent-primary-a1)",
            padding: "14px 16px",
            marginBottom: "calc(var(--a))",
          }}>
            <p style={{ fontSize: 10, fontWeight: 800, letterSpacing: ".12em", textTransform: "uppercase", color: "var(--phase-accent-text)", margin: "0 0 12px" }}>
                {l("🌟 O que apareceu nesta semana", "🌟 What showed up this week")}
            </p>
            <div style={{ display: "flex", flexDirection: "column", gap: 10 }}>
              {highlights.map((h, i) => (
                <div key={i} style={{ display: "flex", alignItems: "flex-start", gap: 10 }}>
                  <div style={{
                    width: 22, height: 22, borderRadius: "50%", flexShrink: 0,
                    background: "var(--phase-accent-soft)",
                    border: "1.5px solid var(--phase-border)",
                    display: "flex", alignItems: "center", justifyContent: "center",
                    marginTop: 1,
                  }}>
                    <span style={{ fontSize: 11, color: "var(--phase-accent-text)", fontWeight: 800 }}>✓</span>
                  </div>
                  <p style={{ fontSize: 13, fontWeight: 600, color: "var(--text-1)", margin: 0, lineHeight: 1.5, flex: 1 }}>
                    {h}
                  </p>
                </div>
              ))}
            </div>
          </div>
        )}

        {/* ── Pergunta da semana ─────────────────────────────── */}
        {insightTab === "agora" && insightPhase === "done" && weeklyQuestion && (
          <div style={{
            borderRadius: 18,
            background: "linear-gradient(135deg, var(--phase-accent-soft) 0%, var(--accent-primary-a1) 100%)",
            border: "1.5px solid var(--phase-border)",
            padding: "18px 20px",
            marginBottom: "calc(var(--a))",
          }}>
            <p style={{ fontSize: 10, fontWeight: 800, letterSpacing: ".12em", textTransform: "uppercase", color: "var(--phase-accent-text)", margin: "0 0 10px" }}>
              {l("💭 Pergunta da semana", "💭 Weekly question")}
            </p>
            <p style={{ fontSize: 17, fontWeight: 700, color: "var(--text-1)", margin: "0 0 14px", lineHeight: 1.45 }}>
              {weeklyQuestion}
            </p>
            <button
              onClick={() => window.location.href = "/journal"}
              style={{
                minHeight: 44, padding: "10px 18px", cursor: "pointer",
                border: "1.5px solid #b9dcc4", borderRadius: 999, background: "#d8f0df",
                fontSize: 13, fontWeight: 800, color: "#7A4658",
                fontFamily: "'Nunito', sans-serif",
                display: "inline-flex", alignItems: "center", gap: 6,
              }}
            >
              {t("insights.reflectJournal")}
            </button>
          </div>
        )}

        {/* ── Ritmo pessoal entre registros ────────────────────── */}
        {insightTab === "padroes" && patterns && (
          <div style={{
            background: "#ffffff",
            border: "1px solid #f2edeb",
            borderRadius: 24, padding: "20px 18px",
            marginBottom: 14,
            boxShadow: "0 8px 24px rgba(87,66,61,.05)",
          }}>
            <p style={{ fontSize: 11.5, fontWeight: 800, letterSpacing: ".08em", textTransform: "uppercase", color: "#C98A9B", margin: "0 0 12px" }}>
              {l("📊 Como seu ritmo mudou", "📊 How your rhythm changed")}
            </p>

            <p style={{ margin: "0 0 14px", fontSize: 13.5, lineHeight: 1.65, color: "#32302f" }}>
              {temporalRhythm.confidence === "insufficient"
                ? l(
                    `Com ${temporalRhythm.observedDays} registros, ainda é cedo para tirar conclusões sobre seu ritmo. A Airia não usa o dia da semana para prever como você vai estar.`,
                    `With ${temporalRhythm.observedDays} records, it is still early to draw conclusions about your rhythm. Airia does not use the weekday to predict how you will feel.`,
                  )
                : temporalRhythm.confidence === "early"
                  ? l(
                      `Há uma base inicial de ${temporalRhythm.observedDays} registros. O resumo abaixo mostra mudanças recentes, sem tentar prever o próximo dia.`,
                      `There is an early base of ${temporalRhythm.observedDays} records. The summary below shows recent changes without trying to predict the next day.`,
                    )
                  : l(
                      `A leitura compara ${temporalRhythm.observedDays} registros recentes da sua própria história — o que apareceu junto, sem afirmar que uma coisa causou a outra.`,
                      `The reading compares ${temporalRhythm.observedDays} recent records from your own history — what appeared together, without claiming that one thing caused the other.`,
                    )}
            </p>

            {temporalRhythm.confidence !== "insufficient" && (
              <div style={{ display: "grid", gridTemplateColumns: "repeat(3, minmax(0, 1fr))", gap: 8, marginBottom: 12 }}>
                <div style={{ padding: "8px 9px", borderRadius: 12, background: "var(--phase-accent-soft)", border: "1px solid var(--phase-border)" }}>
                  <p style={{ fontSize: 9, fontWeight: 800, color: "var(--phase-accent-text)", margin: "0 0 3px", textTransform: "uppercase", letterSpacing: ".07em" }}>{l("Humor recente", "Recent mood")}</p>
                  <p style={{ fontSize: 15, fontWeight: 850, color: "var(--text-1)", margin: 0 }}>
                    {temporalRhythm.moodChange === null ? "—" : `${temporalRhythm.moodChange > 0 ? "+" : ""}${temporalRhythm.moodChange}`}
                  </p>
                </div>
                <div style={{ padding: "8px 9px", borderRadius: 12, background: "rgba(99,152,169,0.10)", border: "1px solid rgba(99,152,169,0.25)" }}>
                  <p style={{ fontSize: 9, fontWeight: 800, color: "var(--accent-sky)", margin: "0 0 3px", textTransform: "uppercase", letterSpacing: ".07em" }}>{l("Energia recente", "Recent energy")}</p>
                  <p style={{ fontSize: 15, fontWeight: 850, color: "var(--text-1)", margin: 0 }}>
                    {temporalRhythm.energyChange === null ? "—" : `${temporalRhythm.energyChange > 0 ? "+" : ""}${temporalRhythm.energyChange}`}
                  </p>
                </div>
                <div style={{ padding: "8px 9px", borderRadius: 12, background: "var(--accent-primary-a1)", border: "1px solid var(--phase-border)" }}>
                  <p style={{ fontSize: 9, fontWeight: 800, color: "var(--phase-accent-text)", margin: "0 0 3px", textTransform: "uppercase", letterSpacing: ".07em" }}>{l("Dias mais pesados", "Heavier days")}</p>
                  <p style={{ fontSize: 15, fontWeight: 850, color: "var(--text-1)", margin: 0 }}>
                    {temporalRhythm.lowerRhythmStreak > 0
                      ? l(`${temporalRhythm.lowerRhythmStreak} registros`, `${temporalRhythm.lowerRhythmStreak} records`)
                      : l("Não observado", "Not observed")}
                  </p>
                </div>
              </div>
            )}

            {temporalRhythm.recovery !== null && (
              <p style={{ margin: "0 0 12px", padding: "8px 10px", borderRadius: 10, background: "var(--accent-primary-a1)", border: "1px solid var(--phase-border)", fontSize: 11, lineHeight: 1.45, color: "var(--text-2)" }}>
                {l(`Depois do ponto mais baixo, seu humor subiu ${temporalRhythm.recovery} pontos nos registros seguintes.`, `After the lowest point, your mood rose ${temporalRhythm.recovery} points in the following records.`)}
              </p>
            )}

            {/* Distribuição de humor */}
            <p style={{ fontSize: 11, fontWeight: 700, color: "var(--text-2)", margin: "0 0 6px" }}>{t("insights.moodDistribution", { count: patterns.total })}</p>
            <div style={{ display: "flex", gap: 4, height: 8, borderRadius: 999, overflow: "hidden", marginBottom: 6 }}>
              {patterns.highDays > 0 && (
                <div style={{ flex: patterns.highDays, background: "var(--accent-sage)", borderRadius: "999px 0 0 999px" }} />
              )}
              {patterns.stableDays > 0 && (
                <div style={{ flex: patterns.stableDays, background: "var(--accent-sky)" }} />
              )}
              {patterns.lowDays > 0 && (
                <div style={{ flex: patterns.lowDays, background: "var(--accent-peach)", borderRadius: "0 999px 999px 0" }} />
              )}
            </div>
            <div style={{ display: "flex", flexWrap: "wrap", gap: "6px 16px", fontSize: 12, fontWeight: 600, color: "#57423d" }}>
              <span>🟢 {t("insights.high")}: {Math.round((patterns.highDays / patterns.total) * 100)}%</span>
              <span>🔵 {t("insights.stable")}: {Math.round((patterns.stableDays / patterns.total) * 100)}%</span>
              <span>🔴 {t("insights.low")}: {Math.round((patterns.lowDays / patterns.total) * 100)}%</span>
            </div>

            <p style={{ margin: "12px 0 0", color: "#57423d", fontSize: 12, lineHeight: 1.6 }}>
              {l("Isso descreve o que apareceu nos seus registros. Não determina como será um dia futuro.", "This describes what showed up in your records. It does not determine what a future day will be like.")}
            </p>
          </div>
        )}

        {/* ── Relatório Mensal IA ─────────────────────────────── */}
        {insightTab === "padroes" && (
        <div style={{
          borderRadius: 24, border: "1px solid #f2edeb",
          background: "#ffffff", boxShadow: "0 8px 24px rgba(87,66,61,.05)",
          padding: "24px 20px", marginBottom: 20,
        }}>
          <p style={{ fontSize: 10, fontWeight: 800, letterSpacing: ".12em", textTransform: "uppercase", color: "var(--text-3)", margin: "0 0 12px" }}>
            {t("insights.reportTitle")}
          </p>
          <p style={{ fontSize: 13, color: "#57423d", lineHeight: 1.65, margin: "0 0 16px" }}>
            {l(
              `Nesta leitura, encontrei ${reportEvidence.observedDays} registros em uma janela de ${reportEvidence.windowDays} dias. ${reportEvidence.confidence === "high" ? "Há uma boa base para observar" : reportEvidence.confidence === "medium" ? "Há uma base inicial para observar" : "Ainda há poucos dados para afirmar"} relações com segurança — isso não é diagnóstico nem previsão.`,
              `This reading uses ${reportEvidence.observedDays} records in a ${reportEvidence.windowDays}-day window. ${reportEvidence.confidence === "high" ? "There is a solid base to observe" : reportEvidence.confidence === "medium" ? "There is an early base to observe" : "There is not enough data to say much with confidence"} — this is not a diagnosis or a prediction.`,
            )}
          </p>

          {monthlyReportPhase === 'idle' && (
            <AuraButtonV2
              variant="outline"
              onClick={fetchMonthlyReport}
              style={{ width: "100%", fontSize: 13, fontWeight: 700, height: 44 }}
            >
              {t("insights.generateReport")}
            </AuraButtonV2>
          )}

          {monthlyReportPhase === 'loading' && (
            <div style={{ display: "flex", alignItems: "center", gap: 10, padding: "12px 0" }}>
              <div style={{
                width: 18, height: 18, borderRadius: "50%",
                border: "2px solid var(--accent-sage)", borderTopColor: "transparent",
                animation: "spin 0.8s linear infinite",
              }} />
              <p style={{ fontSize: 13, color: "var(--text-2)", margin: 0 }}>
                {t("insights.analyzingPeriod")}
              </p>
            </div>
          )}

          {monthlyReportPhase === 'done' && monthlyReport && (
            <div>
              <p style={{ fontSize: 14, color: "#32302f", lineHeight: 1.75, margin: "0 0 16px", whiteSpace: "pre-wrap" }}>
                {monthlyReport}
              </p>
              <button
                onClick={() => { setMonthlyReport(null); setMonthlyReportPhase('idle'); }}
                style={{
                  minHeight: 44, padding: "10px 18px", cursor: "pointer",
                  border: "1.5px solid #b9dcc4", borderRadius: 999, background: "#d8f0df",
                  fontSize: 13, color: "#7A4658", fontWeight: 800,
                  fontFamily: "'Nunito', sans-serif",
                }}
              >
                {l("Gerar novamente", "Generate again")}
              </button>
            </div>
          )}
        </div>
        )}

          </div>
        </details>

        {/* ── Parte escrita, lá no final: padrão inicial, melhores dias,
            janela de cuidado e o relatório escrito por último ── */}
{history.length < 3 && (() => { const initial = buildInitialPattern(allHistory, goals); return (
          <section style={{ background:"#eff9f1",borderRadius:24,border:"1px solid #d8f0df",padding:"20px 18px",marginBottom:14 }} aria-label={l("Seu padrão inicial","Your initial pattern")}>
            <p style={{margin:0,fontSize:12,fontWeight:800,letterSpacing:".08em",textTransform:"uppercase",color:"#C98A9B"}}>{l("Padrão inicial do seu começo","Initial pattern from your start")}</p>
            <h2 style={{margin:"6px 0 0",fontSize:20,fontWeight:800,color:"#1d1b1a"}}>{initial.title}</h2>
            <p style={{margin:"8px 0 0",fontSize:15,lineHeight:1.55,color:"#32302f"}}>{initial.body}</p>
            <button type="button" onClick={()=>navigate("/checkin")} style={{marginTop:14,border:0,cursor:"pointer",borderRadius:999,padding:"12px 20px",background:"#C98A9B",color:"#fff",fontWeight:800}}>{l("Registrar de novo","Log again")}</button>
          </section>); })()}


        {/* ── Melhores dias ── */}
        <section style={{ background: "#ffffff", borderRadius: 24, border: "1px solid #f2edeb", padding: "24px 20px", marginBottom: 20, boxShadow: "0 8px 24px rgba(87,66,61,.05)" }} aria-label={l("Melhores dias", "Best days")}>
          <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", gap: 12 }}>
            <h2 style={{ margin: 0, fontSize: 20, fontWeight: 800, color: "#1d1b1a", fontFamily: "'Nunito', sans-serif" }}>{l("Melhores dias", "Best days")}</h2>
            {bestDaysAverage !== null && (
              <span style={{ flexShrink: 0, borderRadius: 999, background: "#d8f0df", color: "#7A4658", fontSize: 12.5, fontWeight: 800, padding: "6px 12px" }}>
                {l("Média", "Average")} {bestDaysAverage.toLocaleString(locale, { minimumFractionDigits: 1, maximumFractionDigits: 1 })}
              </span>
            )}
          </div>
          {bestWeekdays.length > 0 && history.length >= 3 ? (
            <>
              <p style={{ margin: "10px 0 0", fontSize: 15, lineHeight: 1.55, color: "#32302f" }}>
                {l(
                  `${bestDaysLabel} concentram seus picos de humor e clareza.`,
                  `${bestDaysLabel} hold your peaks of mood and clarity.`,
                )}
              </p>
              {positiveFactor && (
                <p style={{ margin: "8px 0 0", fontSize: 14, lineHeight: 1.55, color: "#57423d" }}>
                  {l(
                    `Nos dias com ${positiveFactor.factor}, seu humor médio foi ${positiveFactor.averageWith.toLocaleString(locale, { minimumFractionDigits: 1, maximumFractionDigits: 1 })} contra ${positiveFactor.averageWithout.toLocaleString(locale, { minimumFractionDigits: 1, maximumFractionDigits: 1 })} sem — associação dos seus registros, não certeza.`,
                    `On days with ${positiveFactor.factor}, your average mood was ${positiveFactor.averageWith.toLocaleString(locale, { minimumFractionDigits: 1, maximumFractionDigits: 1 })} versus ${positiveFactor.averageWithout.toLocaleString(locale, { minimumFractionDigits: 1, maximumFractionDigits: 1 })} without — an association from your records, not a certainty.`,
                  )}
                </p>
              )}
            </>
          ) : (
            <p style={{ margin: "10px 0 0", fontSize: 14.5, lineHeight: 1.55, color: "#57423d" }}>
              {buildInitialPattern(allHistory, goals).body}
            </p>
          )}
        </section>

        {/* ── Previsão de queda ── */}
        <section
          role={dipForecastActive ? "status" : undefined}
          style={{ background: "#fff8f6", borderRadius: 24, border: "1px solid #f3ddd4", padding: "24px 20px", marginBottom: 20, display: "flex", gap: 14, alignItems: "flex-start" }}
          aria-label={l("Janela de cuidado", "Care window")}
        >
          <AiriaMascot phase={cycleReport.phase} motion="understand" size={72} decorative />
          <div style={{ minWidth: 0 }}>
            <h2 style={{ margin: 0, fontSize: 20, fontWeight: 800, color: "#1d1b1a", fontFamily: "'Nunito', sans-serif" }}>{l("Janela de cuidado", "Care window")}</h2>
            <p style={{ margin: "8px 0 0", fontSize: 15, fontWeight: 700, color: "#32302f" }}>{localizedEnergyForecast}</p>
            <p style={{ margin: "4px 0 0", fontSize: 14, lineHeight: 1.55, color: "#57423d" }}>
              {l("Motivo", "Reason")}: {[
                ...cycleReport.warningFlags.map(localizeWarningFlag),
                ...negativeFactors.map((f) => f.factor),
              ].join(" + ") || l("sem sinais de queda nos registros recentes", "no dip signs in recent records")}
            </p>
            <p style={{ margin: "4px 0 0", fontSize: 14, lineHeight: 1.55, color: "#57423d" }}>
              {l("Cuidado gentil", "Gentle care")}: {localizedPhaseTip}
            </p>
          </div>
        </section>

        <StateReportCard variant="written" />

        <style>{`@keyframes spin { to { transform: rotate(360deg); } }`}</style>

      </div>
      <PhaseLegendSheet
        open={phaseLegendOpen}
        onClose={() => setPhaseLegendOpen(false)}
        currentPhase={cycleReport.phase}
      />
    </div>
  );
}
