import { aggregateMoodRecords, computeCompositeMoodScore } from "./mood-reporting";

type InsightActionSource = "weekly_endpoint" | "gemini_endpoint" | "local_fallback";

export type InsightActionDecisionInput = {
  checkins: number;
  distinctDays?: number;
  action: string;
  actionTitle: string;
  category: string;
  source: InsightActionSource;
};

export type InsightActionDecision = InsightActionDecisionInput & {
  distinctDays: number;
  canSaveToPlanner: boolean;
  evidence: string;
  reason: string | null;
};

export type MoodDayHighlight = {
  day: string;
  mood: number;
};

export type TemporalMoodEntry = {
  date: string;
  humor: number;
  energia: number;
};

export type WeekdayChartDatum = {
  humor: number;
  energia: number;
  avgHumor: number | null;
  avgEnergy: number | null;
  sampleCount: number;
  hasData: boolean;
};

export type TemporalRhythmSignal = {
  observedDays: number;
  confidence: "insufficient" | "early" | "supported";
  moodChange: number | null;
  energyChange: number | null;
  lowerRhythmStreak: number;
  recovery: number | null;
};

/**
 * Agrupa registros por dia distinto (média diária quando há múltiplos check-ins)
 * e calcula a média por dia da semana (0 = domingo ... 6 = sábado) dentro da
 * janela selecionada, evitando mostrar apenas a primeira ocorrência.
 */
export function buildWeekdayChartData(entries: TemporalMoodEntry[]): WeekdayChartDatum[] {
  const daily = aggregateMoodRecords(entries);
  const buckets: Array<Array<{ humor: number; energia: number }>> = Array.from({ length: 7 }, () => []);

  for (const entry of daily) {
    const [year, month, day] = entry.date.split("-").map(Number);
    if (!year || !month || !day) continue;
    const weekday = new Date(year, month - 1, day, 12, 0, 0).getDay();
    if (weekday >= 0 && weekday <= 6) {
      buckets[weekday].push({ humor: entry.humor, energia: entry.energia });
    }
  }

  return buckets.map((bucket) => {
    if (bucket.length === 0) {
      return {
        humor: 0,
        energia: 0,
        avgHumor: null,
        avgEnergy: null,
        sampleCount: 0,
        hasData: false,
      };
    }
    const avgHumor = bucket.reduce((sum, item) => sum + item.humor, 0) / bucket.length;
    const avgEnergy = bucket.reduce((sum, item) => sum + item.energia, 0) / bucket.length;
    return {
      humor: (avgHumor / 10) * 100,
      energia: (avgEnergy / 10) * 100,
      avgHumor: Number(avgHumor.toFixed(1)),
      avgEnergy: Number(avgEnergy.toFixed(1)),
      sampleCount: bucket.length,
      hasData: true,
    };
  });
}

/**
 * Produz somente sinais descritivos entre registros da própria pessoa.
 * Não usa calendário: dia da semana e dia do mês não são previsão de humor.
 * Usa o escore composto canônico (humor × 0,6 + energia × 0,4).
 */
export function buildTemporalRhythmSignal(entries: TemporalMoodEntry[]): TemporalRhythmSignal {
  const sorted = aggregateMoodRecords(entries);
  const observedDays = sorted.length;
  const confidence = observedDays < 7 ? "insufficient" : observedDays < 14 ? "early" : "supported";

  if (observedDays < 7) {
    return { observedDays, confidence, moodChange: null, energyChange: null, lowerRhythmStreak: 0, recovery: null };
  }

  const windowSize = observedDays >= 14 ? 3 : 2;
  const recent = sorted.slice(-windowSize);
  const previous = sorted.slice(-windowSize * 2, -windowSize);
  const average = (values: number[]) => values.reduce((sum, value) => sum + value, 0) / values.length;
  const moodChange = previous.length === windowSize
    ? average(recent.map((entry) => entry.humor)) - average(previous.map((entry) => entry.humor))
    : null;
  const energyChange = previous.length === windowSize
    ? average(recent.map((entry) => entry.energia)) - average(previous.map((entry) => entry.energia))
    : null;

  const prior = sorted.slice(0, -windowSize);
  const priorComposite = prior.length > 0
    ? average(prior.map((entry) => computeCompositeMoodScore(entry.humor, entry.energia)))
    : null;
  let lowerRhythmStreak = 0;
  if (priorComposite !== null) {
    for (const entry of [...sorted].reverse()) {
      if (computeCompositeMoodScore(entry.humor, entry.energia) <= priorComposite - 0.8) lowerRhythmStreak += 1;
      else break;
    }
  }

  const recentComposites = sorted
    .slice(-Math.min(7, observedDays))
    .map((entry) => computeCompositeMoodScore(entry.humor, entry.energia));
  const recovery = recentComposites.length >= 3
    ? recentComposites[recentComposites.length - 1] - Math.min(...recentComposites.slice(0, -1))
    : null;

  return {
    observedDays,
    confidence,
    moodChange: moodChange === null ? null : Number(moodChange.toFixed(1)),
    energyChange: energyChange === null ? null : Number(energyChange.toFixed(1)),
    lowerRhythmStreak,
    recovery: recovery === null || recovery < 0.8 ? null : Number(recovery.toFixed(1)),
  };
}

export function resolveMoodDayHighlights<T extends MoodDayHighlight>(
  bestDay: T | null,
  worstDay: T | null,
): { bestDay: T | null; worstDay: T | null } {
  return {
    bestDay,
    worstDay: worstDay && worstDay.day !== bestDay?.day ? worstDay : null,
  };
}

export function formatEstimatedMenstrualPhase(
  phaseLabel: string,
  estimatedCycleDay: number | null,
): string {
  const dayLabel = estimatedCycleDay === null ? "" : ` · D${estimatedCycleDay}`;
  return `Estimativa: ${phaseLabel}${dayLabel}`;
}

/**
 * Contrato de evidência mínima (PRODUCT_CONSTITUTION.md §5.2):
 * ao menos 3 check-ins em 2 ou mais dias distintos antes de propor ação.
 */
export function buildInsightActionDecision(input: InsightActionDecisionInput): InsightActionDecision {
  const checkins = Math.max(0, Math.floor(input.checkins || 0));
  const distinctDays = input.distinctDays === undefined
    ? checkins
    : Math.max(0, Math.floor(input.distinctDays || 0));
  const hasMinimumEvidence = checkins >= 3 && distinctDays >= 2;

  const evidence = input.source === "weekly_endpoint"
    ? `Usei ${checkins} check-ins para compor esta leitura da semana.`
    : input.source === "gemini_endpoint"
      ? `Leitura Gemini apoiada em ${checkins} check-ins (${distinctDays} dias distintos).`
      : `Usei ${checkins} check-ins para compor esta leitura do seu ritmo.`;

  return {
    ...input,
    checkins,
    distinctDays,
    canSaveToPlanner: hasMinimumEvidence,
    evidence,
    reason: hasMinimumEvidence ? null : "Ainda faltam alguns check-ins para transformar isso em um próximo passo.",
  };
}
