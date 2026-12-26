import { humanizeCode } from "../../lib/humanize";
// Relatório de estado integrado: cruza check-in, diário, objetivos, passos,
// padrões e planos que a pessoa já registrou no app. Só afirma o que os dados
// sustentam (com contagem e janela) — sem dado, diz que falta base.

export type ReportCheckin = {
  date: string;
  humor: number;
  energia: number;
  recordedAt?: string;
  emotions?: string[];
  emotion?: string;
  note?: string;
  factors?: string[];
};

export type ReportStep = {
  id: string | number;
  title: string;
  done: boolean;
  scheduledFor?: string | null;
  effortSize?: "small" | "medium" | "large" | null;
  status?: string;
};

export type ReportGoal = {
  id: string | number;
  title: string;
  completedPct?: number;
  pausedAt?: string | null;
  isPrimary?: boolean;
  subtasks?: ReportStep[];
};

export type ReportJournalSession = {
  id: string;
  localDate: string;
  status: string;
  summary?: string | null;
  emotions?: string[];
  themes?: string[];
  startedAt?: string;
};

export type EnergyCost = { minutes: number; level: "leve" | "medio" | "pesado" };

export function energyCost(
  effortSize?: string | null,
  estimatedMinutes?: number | null,
): EnergyCost {
  const minutes =
    typeof estimatedMinutes === "number" && estimatedMinutes > 0
      ? Math.round(estimatedMinutes)
      : effortSize === "large"
        ? 90
        : effortSize === "medium"
          ? 45
          : 15;
  return { minutes, level: minutes >= 75 ? "pesado" : minutes >= 35 ? "medio" : "leve" };
}

export function dateKey(date: Date): string {
  const pad = (n: number) => String(n).padStart(2, "0");
  return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}`;
}

function daysAgoKey(now: Date, days: number): string {
  const d = new Date(now);
  d.setDate(d.getDate() - days);
  return dateKey(d);
}

const avg = (values: number[]) =>
  values.length ? values.reduce((sum, v) => sum + v, 0) / values.length : null;

const round1 = (value: number | null) =>
  value === null ? null : Math.round(value * 10) / 10;

export function pearson(pairs: Array<{ x: number; y: number }>): number | null {
  if (pairs.length < 4) return null;
  const mx = avg(pairs.map((p) => p.x))!;
  const my = avg(pairs.map((p) => p.y))!;
  let num = 0;
  let dx = 0;
  let dy = 0;
  for (const p of pairs) {
    num += (p.x - mx) * (p.y - my);
    dx += (p.x - mx) ** 2;
    dy += (p.y - my) ** 2;
  }
  if (dx === 0 || dy === 0) return null;
  return Math.round((num / Math.sqrt(dx * dy)) * 100) / 100;
}

export type EnergyMoodPatterns = {
  sample: number;
  correlation: number | null;
  quadrants: Array<{ id: string; label: string; count: number; pct: number }>;
  dominantQuadrant: string | null;
  bestEnergyBand: { band: string; avgMood: number; sample: number } | null;
};

export function buildEnergyMoodPatterns(history: ReportCheckin[]): EnergyMoodPatterns {
  const sample = history.length;
  const defs = [
    { id: "flow", label: "Flow — humor e energia altos", test: (h: ReportCheckin) => h.humor >= 6 && h.energia >= 6 },
    { id: "cansada", label: "Bem, mas cansada", test: (h: ReportCheckin) => h.humor >= 6 && h.energia < 6 },
    { id: "acelerada", label: "Acelerada e tensa", test: (h: ReportCheckin) => h.humor < 6 && h.energia >= 6 },
    { id: "recolhimento", label: "Recolhimento", test: (h: ReportCheckin) => h.humor < 6 && h.energia < 6 },
  ];
  const quadrants = defs.map((def) => {
    const count = history.filter(def.test).length;
    return { id: def.id, label: def.label, count, pct: sample ? Math.round((count / sample) * 100) : 0 };
  });
  const dominant = [...quadrants].sort((a, b) => b.count - a.count)[0];
  const bands = [
    { band: "energia baixa (até 4)", rows: history.filter((h) => h.energia <= 4) },
    { band: "energia média (5–7)", rows: history.filter((h) => h.energia >= 5 && h.energia <= 7) },
    { band: "energia alta (8+)", rows: history.filter((h) => h.energia >= 8) },
  ]
    .filter((band) => band.rows.length >= 2)
    .map((band) => ({ band: band.band, avgMood: round1(avg(band.rows.map((r) => r.humor)))!, sample: band.rows.length }))
    .sort((a, b) => b.avgMood - a.avgMood);

  return {
    sample,
    correlation: pearson(history.map((h) => ({ x: h.energia, y: h.humor }))),
    quadrants,
    dominantQuadrant: sample >= 3 && dominant.count > 0 ? dominant.label : null,
    bestEnergyBand: bands[0] ?? null,
  };
}

export type DayMode = "recolher" | "equilibrar" | "avancar" | "sem-base";

export type DayMoment = {
  id: string;
  period: string;
  title: string;
  detail: string;
  kind: "estado" | "passo" | "pausa" | "diario" | "objetivo";
  status: "feito" | "agora" | "depois";
  cost?: EnergyCost;
  goalTitle?: string;
  goalId?: string | number;
  actionId?: string | number;
};

export type AdaptiveDayLine = {
  mode: DayMode;
  modeLabel: string;
  capacityMinutes: number;
  plannedMinutes: number;
  moments: DayMoment[];
  pendingToday: Array<{ goalId: string | number; goalTitle: string; step: ReportStep }>;
  overdue: Array<{ goalId: string | number; goalTitle: string; step: ReportStep }>;
};

function activeGoals(goals: ReportGoal[]) {
  return goals.filter((goal) => !goal.pausedAt && (goal.completedPct ?? 0) < 100);
}

function allSteps(goals: ReportGoal[]) {
  return activeGoals(goals).flatMap((goal) =>
    (goal.subtasks ?? [])
      .filter((step) => step.status !== "rejected")
      .map((step) => ({ goalId: goal.id, goalTitle: goal.title, step })),
  );
}

export function buildAdaptiveDayLine(input: {
  now?: Date;
  checkins: ReportCheckin[];
  goals: ReportGoal[];
  journalToday?: boolean;
}): AdaptiveDayLine {
  const now = input.now ?? new Date();
  const today = dateKey(now);
  const sorted = [...input.checkins].sort((a, b) =>
    `${b.date}T${b.recordedAt ?? ""}`.localeCompare(`${a.date}T${a.recordedAt ?? ""}`),
  );
  const latest = sorted[0] ?? null;
  const latestIsToday = latest?.date === today;
  const energia = latestIsToday ? latest.energia : null;
  const humor = latestIsToday ? latest.humor : null;

  const mode: DayMode =
    energia === null ? "sem-base" : energia <= 4 || (humor !== null && humor <= 3)
      ? "recolher"
      : energia >= 7 && (humor === null || humor >= 6)
        ? "avancar"
        : "equilibrar";
  const capacityMinutes = mode === "recolher" ? 45 : mode === "avancar" ? 150 : 90;
  const maxSteps = mode === "recolher" ? 2 : mode === "avancar" ? 4 : 3;
  const modeLabel =
    mode === "recolher"
      ? "Dia de recolher — pouco, leve e sem cobrança"
      : mode === "avancar"
        ? "Dia de avançar — sua energia sustenta mais"
        : mode === "equilibrar"
          ? "Dia de equilibrar — ritmo constante"
          : "Linha do dia — conte como você está quando quiser";

  const steps = allSteps(input.goals);
  const pending = steps.filter(({ step }) => !step.done);
  const overdue = pending.filter(({ step }) => step.scheduledFor && step.scheduledFor.slice(0, 10) < today);
  const scheduledToday = pending.filter(({ step }) => step.scheduledFor?.slice(0, 10) === today);
  const unscheduled = pending.filter(({ step }) => !step.scheduledFor);
  // No recolhimento, o passo mais leve vem primeiro; no avanço, o agendado manda.
  const byCost = (a: (typeof pending)[number], b: (typeof pending)[number]) =>
    energyCost(a.step.effortSize).minutes - energyCost(b.step.effortSize).minutes;
  const candidates =
    mode === "recolher"
      ? [...scheduledToday, ...overdue, ...unscheduled].sort(byCost)
      : [...scheduledToday, ...unscheduled];
  const chosen: typeof pending = [];
  let plannedMinutes = 0;
  for (const candidate of candidates) {
    if (chosen.length >= maxSteps) break;
    const cost = energyCost(candidate.step.effortSize).minutes;
    if (plannedMinutes + cost > capacityMinutes) continue;
    chosen.push(candidate);
    plannedMinutes += cost;
  }
  if (chosen.length === 0 && candidates.length > 0) {
    // Nada cabe inteiro: mostra o mais leve e o replanejamento resolve o resto.
    const lightest = [...candidates].sort(byCost)[0];
    chosen.push(lightest);
    plannedMinutes = energyCost(lightest.step.effortSize).minutes;
  }

  const hour = now.getHours();
  const periodNow = hour < 12 ? "Manhã" : hour < 18 ? "Tarde" : "Noite";
  const moments: DayMoment[] = [
    {
      id: "estado",
      period: periodNow,
      title: latestIsToday
        ? `Você agora: humor ${latest!.humor}/10 · energia ${latest!.energia}/10`
        : "Seu estado de hoje ainda não foi contado",
      detail: latestIsToday
        ? modeLabel
        : "Um registro rápido ou uma conversa no Diário já ajusta esta linha — sem obrigação.",
      kind: "estado",
      status: "agora",
    },
    ...chosen.map(({ goalId, goalTitle, step }, index) => ({
      id: `passo-${step.id}`,
      period: index === 0 ? periodNow : hour < 12 ? "Tarde" : "Noite",
      title: step.title,
      detail: goalTitle,
      kind: "passo" as const,
      status: index === 0 ? ("agora" as const) : ("depois" as const),
      cost: energyCost(step.effortSize),
      goalTitle,
      goalId,
      actionId: step.id,
    })),
    {
      id: "pausa",
      period: hour < 18 ? "Tarde" : "Noite",
      title: mode === "recolher" ? "Pausa de verdade, sem tela" : "Pausa curta entre blocos",
      detail:
        mode === "recolher"
          ? "Descansar também é o plano de hoje."
          : "Respirar, água e luz — depois o próximo passo fica mais leve.",
      kind: "pausa",
      status: "depois",
    },
    {
      id: "diario",
      period: "Noite",
      title: input.journalToday ? "Diário de hoje já registrado" : "Fechar o dia no Diário",
      detail: input.journalToday
        ? "Sua conversa de hoje já está guardada na memória."
        : "Falar ou escrever 1 minuto já fecha o dia com clareza.",
      kind: "diario",
      status: input.journalToday ? "feito" : "depois",
    },
  ];

  return {
    mode,
    modeLabel,
    capacityMinutes,
    plannedMinutes,
    moments,
    pendingToday: scheduledToday,
    overdue,
  };
}

export function buildReplanRequest(line: AdaptiveDayLine): string {
  const total = line.overdue.length + line.pendingToday.length;
  return [
    `Replanejar sem culpa: ${total} passo(s) pendente(s) (${line.overdue.length} de dias anteriores, ${line.pendingToday.length} de hoje).`,
    `Modo do dia: ${line.modeLabel}. Capacidade de hoje: cerca de ${line.capacityMinutes} minutos de passos.`,
    "Espalhar os passos pelos próximos dias respeitando essa capacidade, sem acumular tudo num dia só e sem tratar atraso como falha.",
  ].join(" ");
}

function topCounts(values: string[], limit = 4): Array<{ value: string; count: number }> {
  const counts = new Map<string, number>();
  for (const value of values) {
    const clean = value.trim().toLowerCase();
    if (clean) counts.set(clean, (counts.get(clean) ?? 0) + 1);
  }
  return [...counts.entries()]
    .map(([value, count]) => ({ value, count }))
    .sort((a, b) => b.count - a.count)
    .slice(0, limit);
}


/** Frequência = média de humor e energia. Maior, melhor. */
export function frequencyOf(row: { humor: number; energia: number }): number {
  return Math.round(((row.humor + row.energia) / 2) * 10) / 10;
}

export type FrequencyPoint = { date: string; frequency: number; humor: number; energia: number };

export function buildFrequencySeries(history: ReportCheckin[], days = 14): FrequencyPoint[] {
  const byDate = new Map<string, ReportCheckin[]>();
  for (const row of history) {
    byDate.set(row.date, [...(byDate.get(row.date) ?? []), row]);
  }
  return [...byDate.entries()]
    .sort(([a], [b]) => a.localeCompare(b))
    .slice(-days)
    .map(([date, rows]) => ({
      date,
      frequency: round1(avg(rows.map(frequencyOf)))!,
      humor: round1(avg(rows.map((r) => r.humor)))!,
      energia: round1(avg(rows.map((r) => r.energia)))!,
    }));
}

export type TrendDirection = "subindo" | "caindo" | "estavel" | "sem-base";

export function trendDirection(delta: number | null): TrendDirection {
  if (delta === null) return "sem-base";
  if (delta >= 0.3) return "subindo";
  if (delta <= -0.3) return "caindo";
  return "estavel";
}

export function trendComboLabel(moodTrend: number | null, energyTrend: number | null): string {
  const mood = trendDirection(moodTrend);
  const energy = trendDirection(energyTrend);
  if (mood === "sem-base" || energy === "sem-base") {
    return "Tendência ainda sem base — mais alguns dias e eu leio a direção.";
  }
  const key = `${mood}|${energy}`;
  const labels: Record<string, string> = {
    "subindo|subindo": "Humor e energia subindo juntos — frequência em alta.",
    "subindo|estavel": "Humor subindo com energia estável — frequência melhorando.",
    "subindo|caindo": "Humor sobe, energia cai — você está bem, mas cansando. Proteja o descanso.",
    "estavel|subindo": "Energia subindo com humor estável — corpo acordando.",
    "estavel|estavel": "Humor e energia estáveis — frequência mantida.",
    "estavel|caindo": "Energia caindo com humor estável — reduza a carga antes de pesar.",
    "caindo|subindo": "Energia sobe, humor cai — acelerada e tensa; descarregar ajuda mais que produzir.",
    "caindo|estavel": "Humor caindo com energia estável — vale olhar o que está pesando.",
    "caindo|caindo": "Humor e energia caindo juntos — frequência em queda; dia de recolher e cuidar.",
  };
  return labels[key];
}

export type FactorEffect = { factor: string; delta: number; sample: number };

/** Fatores associados a frequência maior/menor (com vs. sem, base mínima). */
export function buildFactorEffects(history: ReportCheckin[]): {
  up: FactorEffect[];
  down: FactorEffect[];
} {
  const factors = [...new Set(history.flatMap((row) => row.factors ?? []).map((f) => f.trim().toLowerCase()).filter(Boolean))];
  const effects: FactorEffect[] = [];
  for (const factor of factors) {
    const withRows = history.filter((row) => (row.factors ?? []).some((f) => f.trim().toLowerCase() === factor));
    const withoutRows = history.filter((row) => !(row.factors ?? []).some((f) => f.trim().toLowerCase() === factor));
    if (withRows.length < 2 || withoutRows.length < 2) continue;
    const delta = round1(avg(withRows.map(frequencyOf))! - avg(withoutRows.map(frequencyOf))!)!;
    if (Math.abs(delta) >= 0.5) effects.push({ factor: humanizeCode(factor), delta, sample: withRows.length });
  }
  return {
    up: effects.filter((e) => e.delta > 0).sort((a, b) => b.delta - a.delta).slice(0, 4),
    down: effects.filter((e) => e.delta < 0).sort((a, b) => a.delta - b.delta).slice(0, 4),
  };
}

export type StateReport = {
  base: string;
  headline: string;
  readings: string[];
  checkin: {
    total: number;
    last7: number;
    avgMood7: number | null;
    avgEnergy7: number | null;
    moodTrend: number | null;
    energyTrend: number | null;
    latest: ReportCheckin | null;
  };
  journal: {
    sessions: number;
    last7: number;
    themes: Array<{ value: string; count: number }>;
    emotions: Array<{ value: string; count: number }>;
    lastSummary: string | null;
  };
  goals: {
    active: number;
    stepsDone: number;
    stepsPending: number;
    scheduledToday: number;
    overdue: number;
    primaryTitle: string | null;
    nextStep: string | null;
  };
  frequency: {
    current: number | null;
    avg7: number | null;
    trend: number | null;
    series: FrequencyPoint[];
    comboLabel: string;
    moodDirection: TrendDirection;
    energyDirection: TrendDirection;
    factorsUp: FactorEffect[];
    factorsDown: FactorEffect[];
    combination: StateCombination | null;
  };
  patterns: EnergyMoodPatterns;
  dayLine: AdaptiveDayLine;
};

export function buildStateReport(input: {
  now?: Date;
  checkins: ReportCheckin[];
  goals: ReportGoal[];
  journalSessions: ReportJournalSession[];
}): StateReport {
  const now = input.now ?? new Date();
  const today = dateKey(now);
  const since7 = daysAgoKey(now, 6);
  const since14 = daysAgoKey(now, 13);
  const sorted = [...input.checkins].sort((a, b) =>
    `${b.date}T${b.recordedAt ?? ""}`.localeCompare(`${a.date}T${a.recordedAt ?? ""}`),
  );
  const last7Rows = sorted.filter((row) => row.date >= since7);
  const prev7Rows = sorted.filter((row) => row.date >= since14 && row.date < since7);
  const avgMood7 = round1(avg(last7Rows.map((r) => r.humor)));
  const avgEnergy7 = round1(avg(last7Rows.map((r) => r.energia)));
  const prevMood = avg(prev7Rows.map((r) => r.humor));
  const prevEnergy = avg(prev7Rows.map((r) => r.energia));
  const moodTrend = avgMood7 !== null && prevMood !== null ? round1(avgMood7 - prevMood) : null;
  const energyTrend = avgEnergy7 !== null && prevEnergy !== null ? round1(avgEnergy7 - prevEnergy) : null;

  const sessions = [...input.journalSessions].sort((a, b) =>
    `${b.localDate}T${b.startedAt ?? ""}`.localeCompare(`${a.localDate}T${a.startedAt ?? ""}`),
  );
  const journalLast7 = sessions.filter((s) => s.localDate >= since7).length;
  const themes = topCounts(sessions.flatMap((s) => s.themes ?? []));
  const emotions = topCounts([
    ...sessions.flatMap((s) => s.emotions ?? []),
    ...sorted.flatMap((row) => row.emotions ?? (row.emotion ? [row.emotion] : [])),
  ]);

  const goals = activeGoals(input.goals);
  const steps = allSteps(input.goals);
  const dayLine = buildAdaptiveDayLine({
    now,
    checkins: input.checkins,
    goals: input.goals,
    journalToday: sessions.some((s) => s.localDate === today),
  });
  const primary = goals.find((goal) => goal.isPrimary) ?? goals[0] ?? null;
  const nextStep = dayLine.moments.find((moment) => moment.kind === "passo")?.title ?? null;

  const patterns = buildEnergyMoodPatterns(sorted);
  const readings: string[] = [];
  const latest = sorted[0] ?? null;

  if (latest && avgEnergy7 !== null && avgMood7 !== null && last7Rows.length >= 2) {
    readings.push(
      `Nos últimos 7 dias (${last7Rows.length} registros), humor médio ${avgMood7}/10 e energia média ${avgEnergy7}/10` +
        (moodTrend !== null ? `; humor ${moodTrend >= 0 ? "subiu" : "caiu"} ${Math.abs(moodTrend)} vs. semana anterior` : "") +
        (energyTrend !== null ? `, energia ${energyTrend >= 0 ? "subiu" : "caiu"} ${Math.abs(energyTrend)}` : "") +
        ".",
    );
  }
  const frequencySeries = buildFrequencySeries(sorted);
  const frequencyAvg7 = round1(avg(last7Rows.map(frequencyOf)));
  const frequencyPrev = avg(prev7Rows.map(frequencyOf));
  const frequencyTrend =
    frequencyAvg7 !== null && frequencyPrev !== null ? round1(frequencyAvg7 - frequencyPrev) : null;
  const factorEffects = buildFactorEffects(sorted);
  if (frequencyAvg7 !== null && last7Rows.length >= 2) {
    readings.push(
      `Sua frequência (média de humor + energia) está em ${frequencyAvg7}/10 nos últimos 7 dias` +
        (frequencyTrend !== null
          ? `, ${frequencyTrend >= 0.3 ? "subindo" : frequencyTrend <= -0.3 ? "caindo" : "estável"} vs. semana anterior (${frequencyTrend >= 0 ? "+" : ""}${frequencyTrend}).`
          : ".") +
        ` ${trendComboLabel(moodTrend, energyTrend)}`,
    );
  }
  const combination = latest ? classifyStateCombination(latest.humor, latest.energia) : null;
  if (combination) {
    readings.push(`${combination.label}. ${combination.reading} Ação: ${combination.action}`);
  }
  if (factorEffects.up.length > 0 || factorEffects.down.length > 0) {
    const parts: string[] = [];
    if (factorEffects.up.length > 0) {
      parts.push(`sobem sua frequência: ${factorEffects.up.map((e) => `${e.factor} (+${e.delta})`).join(", ")}`);
    }
    if (factorEffects.down.length > 0) {
      parts.push(`derrubam: ${factorEffects.down.map((e) => `${e.factor} (${e.delta})`).join(", ")}`);
    }
    readings.push(`Fatores dos seus registros — ${parts.join("; ")}. Associação, não certeza.`);
  }
  if (patterns.correlation !== null && patterns.sample >= 4) {
    const strength = Math.abs(patterns.correlation) >= 0.6 ? "forte" : Math.abs(patterns.correlation) >= 0.3 ? "moderada" : "fraca";
    readings.push(
      patterns.correlation > 0.1
        ? `Energia e humor andam juntos nos seus registros (relação ${strength}, ${patterns.sample} registros): dia com mais energia tende a ser dia de humor melhor.`
        : patterns.correlation < -0.1
          ? `Nos seus registros, energia alta não vem com humor alto (relação ${strength} inversa, ${patterns.sample} registros) — vale olhar o que acompanha os dias acelerados.`
          : `Energia e humor quase não se explicam sozinhos nos seus registros (${patterns.sample} registros) — o que pesa parece ser outra coisa: sono, contexto, carga.`,
    );
  }
  if (patterns.bestEnergyBand) {
    readings.push(
      `Seu humor médio é maior em ${patterns.bestEnergyBand.band}: ${patterns.bestEnergyBand.avgMood}/10 (${patterns.bestEnergyBand.sample} registros).`,
    );
  }
  // Diário × humor: dias com sessão vs sem, só com base mínima dos dois lados.
  const journalDays = new Set(sessions.map((s) => s.localDate));
  const moodWithJournal = avg(sorted.filter((r) => journalDays.has(r.date)).map((r) => r.humor));
  const moodWithoutJournal = avg(sorted.filter((r) => !journalDays.has(r.date)).map((r) => r.humor));
  if (
    moodWithJournal !== null && moodWithoutJournal !== null &&
    journalDays.size >= 2 && sorted.length - journalDays.size >= 2 &&
    Math.abs(moodWithJournal - moodWithoutJournal) >= 0.5
  ) {
    readings.push(
      `Nos dias em que você escreveu/falou no Diário, o humor médio registrado foi ${round1(moodWithJournal)}/10, contra ${round1(moodWithoutJournal)}/10 nos outros dias — associação dos seus dados, não promessa.`,
    );
  }
  if (themes.length > 0 && sessions.length >= 2) {
    readings.push(
      `No Diário, o que mais volta é: ${themes.map((t) => `${t.value} (${t.count}x)`).join(", ")}. É a sua memória aqui — eu cruzo isso com estado e objetivos.`,
    );
  }
  if (goals.length > 0) {
    readings.push(
      `${goals.length} objetivo(s) ativo(s), ${steps.filter(({ step }) => step.done).length} passo(s) feito(s) e ${steps.filter(({ step }) => !step.done).length} pendente(s)` +
        (dayLine.overdue.length > 0
          ? `; ${dayLine.overdue.length} ficou(aram) de dias anteriores — replanejar sem culpa resolve, sem acumular.`
          : "."),
    );
  }
  if (dayLine.plannedMinutes > 0) {
    readings.push(
      `Plano de hoje: cerca de ${dayLine.plannedMinutes} min de passos dentro de uma capacidade de ~${dayLine.capacityMinutes} min para o seu estado (${dayLine.modeLabel.toLowerCase()}).`,
    );
  }
  if (readings.length === 0) {
    readings.push(
      "Ainda tenho pouca base para cruzar: um registro de estado, uma conversa no Diário ou um objetivo já começam a desenhar seu padrão.",
    );
  }

  const headline =
    dayLine.mode === "recolher"
      ? "Hoje pede recolhimento — e o plano já está leve."
      : dayLine.mode === "avancar"
        ? "Hoje você tem energia para avançar no que importa."
        : dayLine.mode === "equilibrar"
          ? "Hoje é ritmo constante: um passo de cada vez."
          : "Seu estado, cruzado com tudo que você faz no app.";

  return {
    base: `${sorted.length} registro(s) de estado · ${sessions.length} sessão(ões) de diário · ${goals.length} objetivo(s) ativo(s)`,
    headline,
    readings,
    checkin: {
      total: sorted.length,
      last7: last7Rows.length,
      avgMood7,
      avgEnergy7,
      moodTrend,
      energyTrend,
      latest,
    },
    journal: {
      sessions: sessions.length,
      last7: journalLast7,
      themes,
      emotions,
      lastSummary: sessions.find((s) => s.summary?.trim())?.summary?.trim() ?? null,
    },
    goals: {
      active: goals.length,
      stepsDone: steps.filter(({ step }) => step.done).length,
      stepsPending: steps.filter(({ step }) => !step.done).length,
      scheduledToday: dayLine.pendingToday.length,
      overdue: dayLine.overdue.length,
      primaryTitle: primary?.title ?? null,
      nextStep,
    },
    frequency: {
      current: latest ? frequencyOf(latest) : null,
      avg7: frequencyAvg7,
      trend: frequencyTrend,
      series: frequencySeries,
      comboLabel: trendComboLabel(moodTrend, energyTrend),
      moodDirection: trendDirection(moodTrend),
      energyDirection: trendDirection(energyTrend),
      factorsUp: factorEffects.up,
      factorsDown: factorEffects.down,
      combination,
    },
    patterns,
    dayLine,
  };
}

export type StateCombination = {
  id:
    | "frequencia-alta"
    | "ansiedade-tensao"
    | "equilibrio-positivo"
    | "bem-cansada"
    | "letargia"
    | "transicao";
  label: string;
  frequency: number;
  reading: string;
  action: string;
  avoid: string;
};

/**
 * Leitura por combinação humor × energia, com ação concreta para cada uma.
 * Linguagem acolhedora e descritiva — nunca diagnóstico médico.
 */
export function classifyStateCombination(humor: number, energia: number): StateCombination {
  const frequency = frequencyOf({ humor, energia });
  if (humor >= 7 && energia >= 7) {
    return {
      id: "frequencia-alta",
      label: "Humor bom + energia boa — frequência alta",
      frequency,
      reading: "Você está no seu melhor terreno: clareza e disposição juntas. É janela de criar, decidir e avançar no que importa.",
      action: "Use a janela: avance o passo mais importante do objetivo principal agora, enquanto dura.",
      avoid: "Evite gastar essa energia só com urgência dos outros ou tarefas pequenas.",
    };
  }
  if (humor <= 4 && energia >= 7) {
    return {
      id: "ansiedade-tensao",
      label: "Humor ruim + energia alta — tensão no corpo",
      frequency,
      reading: "Energia alta com humor baixo costuma virar inquietação: corpo acelerado, cabeça girando, vontade de resolver tudo de uma vez. Não é defeito seu — é excesso de ativação sem direção.",
      action: "Descarregue antes de decidir: 5 minutos de movimento ou respiração lenta, depois escolha UMA coisa só.",
      avoid: "Evite decisões grandes, mensagens no impulso e abrir várias frentes ao mesmo tempo.",
    };
  }
  if (humor <= 4 && energia <= 4) {
    return {
      id: "letargia",
      label: "Humor baixo + energia baixa — letargia",
      frequency,
      reading: "Hoje o corpo e o ânimo estão pedindo recolhimento. Essa sensação de paralisia não é preguiça nem falha: é o sistema pedindo recarga, e ela passa em ondas.",
      action: "Microação de 2 minutos: levantar, beber água e abrir a janela. Só isso já conta como movimento.",
      avoid: "Evite se cobrar produtividade hoje e comparar com dias de frequência alta.",
    };
  }
  if (humor >= 7 && energia <= 4) {
    return {
      id: "bem-cansada",
      label: "Humor bom + energia baixa — bem, mas cansada",
      frequency,
      reading: "O ânimo está bom, o corpo é que está no limite. Dá para aproveitar o dia em ritmo leve, sem forçar.",
      action: "Escolha um passo leve (até 15 min) e proteja o descanso depois dele.",
      avoid: "Evite transformar o bom humor em maratona — amanhã cobra.",
    };
  }
  if (frequency >= 6 && Math.abs(humor - energia) <= 2) {
    return {
      id: "equilibrio-positivo",
      label: "Equilíbrio positivo — frequência boa",
      frequency,
      reading: "Humor e energia em equilíbrio: nem euforia, nem queda. É o estado mais sustentável para construir com constância.",
      action: "Ritmo constante: um passo médio do objetivo, com pausa depois. Repetir isso vale mais que picos.",
      avoid: "Evite acelerar sem necessidade e quebrar o equilíbrio.",
    };
  }
  return {
    id: "transicao",
    label: "Estado de transição",
    frequency,
    reading: "Humor e energia estão em movimento, sem um padrão fechado agora. Observar mais um pouco já é informação.",
    action: "Um passo pequeno e concreto nos próximos 30 minutos — ou registrar no Diário o que está mexendo.",
    avoid: "Evite concluir que o dia inteiro será assim a partir de um momento.",
  };
}
