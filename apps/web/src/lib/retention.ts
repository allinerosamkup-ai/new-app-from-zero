// Fase 6 — gamificação e retenção sem culpa.
// Presença conta dias únicos e nunca zera: faltar um dia não apaga história,
// não quebra sequência e não gera cobrança. Marcos 3/7/12 destravam leitura,
// não prêmio vazio. Microdescoberta sai só do histórico real da pessoa.

import type { CheckinEntry } from "../features/aura/types";
import { frequencyOf } from "./state-engine";
import { humanizeCode } from "./humanize";

export const PRESENCE_MILESTONES = [3, 7, 12] as const;

export interface RetentionReading {
  presenceDays: number;
  checkedToday: boolean;
  reachedMilestone: number | null; // marco alcançado exatamente hoje
  nextMilestone: number | null;
  daysToNextMilestone: number | null;
  milestoneProgress: number; // 0..1 rumo ao próximo marco
  microDiscovery: string | null;
  gentleReminder: string;
}

const dayKey = (d: Date) =>
  `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;

const fmt = (n: number) => String(Math.round(n * 10) / 10).replace(".", ",");

function microDiscovery(history: CheckinEntry[], english: boolean): string | null {
  const sorted = [...history]
    .filter((c) => Number.isFinite(c.humor) && Number.isFinite(c.energia))
    .sort((a, b) => a.date.localeCompare(b.date));
  if (sorted.length < 3) return null;
  const last = sorted[sorted.length - 1];
  const lastFreq = frequencyOf(last.humor, last.energia);
  const prior = sorted.slice(0, -1);
  const priorAvg = prior.reduce((s, c) => s + frequencyOf(c.humor, c.energia), 0) / prior.length;
  const delta = Math.round((lastFreq - priorAvg) * 10) / 10;

  // Fator que mais aparece nos dias de frequência alta.
  const upFactors = new Map<string, number>();
  for (const c of sorted) {
    if (frequencyOf(c.humor, c.energia) >= 7) {
      for (const f of c.factors ?? []) upFactors.set(f, (upFactors.get(f) ?? 0) + 1);
    }
  }
  const topFactor = [...upFactors.entries()].sort((a, b) => b[1] - a[1])[0];

  if (topFactor && topFactor[1] >= 2) {
    return english
      ? `Micro-discovery: “${humanizeCode(topFactor[0])}” showed up on ${topFactor[1]} of your high-frequency days.`
      : `Microdescoberta: “${humanizeCode(topFactor[0])}” apareceu em ${topFactor[1]} dos seus dias de frequência alta.`;
  }
  if (Math.abs(delta) >= 0.5) {
    return english
      ? `Micro-discovery: today’s frequency ${fmt(lastFreq)} is ${delta > 0 ? "above" : "below"} your average of ${fmt(priorAvg)} — your pattern is moving, and now you can see it.`
      : `Microdescoberta: sua frequência de hoje, ${fmt(lastFreq)}, está ${delta > 0 ? "acima" : "abaixo"} da sua média de ${fmt(priorAvg)} — seu padrão está se mexendo, e agora dá para ver.`;
  }
  const best = sorted.reduce((a, b) =>
    frequencyOf(b.humor, b.energia) > frequencyOf(a.humor, a.energia) ? b : a);
  return english
    ? `Micro-discovery: your highest frequency so far was ${fmt(frequencyOf(best.humor, best.energia))} — proof of what your good state looks like.`
    : `Microdescoberta: sua maior frequência até aqui foi ${fmt(frequencyOf(best.humor, best.energia))} — prova de como é o seu estado bom.`;
}

export function readRetention(
  history: CheckinEntry[],
  opts: { today?: Date; english?: boolean } = {},
): RetentionReading {
  const english = opts.english ?? false;
  const today = dayKey(opts.today ?? new Date());
  const days = new Set(history.map((c) => c.date).filter(Boolean));
  const presenceDays = days.size;
  const checkedToday = days.has(today);

  const reachedMilestone =
    checkedToday && (PRESENCE_MILESTONES as readonly number[]).includes(presenceDays)
      ? presenceDays
      : null;
  const nextMilestone = PRESENCE_MILESTONES.find((m) => m > presenceDays) ?? null;
  const daysToNextMilestone = nextMilestone ? nextMilestone - presenceDays : null;
  const previousMilestone =
    [...PRESENCE_MILESTONES].reverse().find((m) => m <= presenceDays) ?? 0;
  const milestoneProgress = nextMilestone
    ? Math.min(1, Math.max(0, (presenceDays - previousMilestone) / (nextMilestone - previousMilestone)))
    : 1;

  const gentleReminder = checkedToday
    ? english
      ? "You already showed up today. Tomorrow, one quick check-in keeps your pattern alive — no pressure."
      : "Você já apareceu hoje. Amanhã, um registro rápido mantém seu padrão vivo — sem pressão."
    : presenceDays === 0
      ? english
        ? "Your first check-in plants your pattern. Less than a minute, whenever you are ready."
        : "Seu primeiro registro planta seu padrão. Menos de um minuto, quando você estiver pronta."
      : english
        ? "Whenever you can, one quick check-in updates your frequency. Missed days erase nothing — your history stays."
        : "Quando der, um registro rápido atualiza sua frequência. Dia sem registro não apaga nada — sua história fica.";

  return {
    presenceDays,
    checkedToday,
    reachedMilestone,
    nextMilestone,
    daysToNextMilestone,
    milestoneProgress,
    microDiscovery: microDiscovery(history, english),
    gentleReminder,
  };
}

export function milestoneCopy(milestone: number, english = false): string {
  if (milestone === 3) return english
    ? "3 days present: your first pattern is born."
    : "3 dias de presença: seu primeiro padrão nasceu.";
  if (milestone === 7) return english
    ? "7 days present: a full week of your rhythm, ready to read."
    : "7 dias de presença: uma semana inteira do seu ritmo, pronta para ler.";
  return english
    ? "12 days present: your pattern is yours now — time to see what it learned."
    : "12 dias de presença: o padrão já é seu — hora de ver o que ele aprendeu.";
}
