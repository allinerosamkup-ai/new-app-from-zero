// Fase 1 — Fundação Airia: memória única da pessoa + motor de estado.
// Módulo puro e determinístico (sem IA, sem UI): toda tela lê/escreve
// na mesma memória e lê o estado calculado aqui. IA (Fase 2) traduz isto.

export type PersonEventKind =
  | "checkin" | "journal" | "objective" | "step_done" | "micro_action"
  | "onboarding" | "day_event";

export interface PersonEvent {
  id: string;
  kind: PersonEventKind;
  at: string; // ISO
  mood?: number; // 1..10
  energy?: number; // 1..10
  emotions?: string[];
  factors?: string[];
  sleep?: number;
  intention?: string;
  objective?: string;
  summary?: string;
  source?: string;
}

export interface PersonMemory {
  events: PersonEvent[];
  onboarding?: {
    objective?: string; lifeMoment?: string; weighs?: string;
    wantsToFeel?: string; intention?: string; mood?: number; energy?: number;
    emotions?: string[]; factors?: string[]; sleep?: number;
  };
}

export type Combination =
  | "frequencia_alta" | "agitacao" | "calma_cansada" | "letargia" | "equilibrio";

export interface StateReading {
  frequency: number | null;
  combination: Combination | null;
  combinationLabel: string;
  direction: string;
  trend: { mood: number; energy: number; frequency: number } | null;
  factorsUp: string[];
  factorsDown: string[];
  initialPattern: boolean;
  checkins: number;
  label: string;
}

const clamp = (n: number) => Math.min(10, Math.max(1, n));
export const frequencyOf = (mood: number, energy: number) =>
  Math.round(((clamp(mood) + clamp(energy)) / 2) * 10) / 10;

export function combinationOf(mood: number, energy: number): Combination {
  if (mood >= 7 && energy >= 7) return "frequencia_alta";
  if (mood < 5 && energy >= 7) return "agitacao";
  if (mood >= 7 && energy < 5) return "calma_cansada";
  if (mood < 5 && energy < 5) return "letargia";
  return "equilibrio";
}

const LABELS: Record<Combination, [string, string]> = {
  frequencia_alta: ["Frequência alta — zona positiva", "Criar, manifestar e avançar o objetivo grande."],
  agitacao: ["Agitação — energia sem direção", "Descarregar e direcionar antes de produzir."],
  calma_cansada: ["Calma cansada", "Preservar: passo leve e recarregar sem culpa."],
  letargia: ["Letargia — euforia paralisante", "Acolher e fazer uma microação mínima."],
  equilibrio: ["Equilíbrio positivo em construção", "Um passo que caiba no estado de hoje."],
};

const checkinsOf = (m: PersonMemory) =>
  m.events.filter((e) => e.kind === "checkin" && e.mood != null && e.energy != null)
    .sort((a, b) => a.at.localeCompare(b.at));

function factorSplit(events: PersonEvent[]) {
  const up = new Map<string, number>(), down = new Map<string, number>();
  for (const e of events) {
    const f = frequencyOf(e.mood!, e.energy!);
    for (const factor of e.factors ?? []) {
      const map = f >= 7 ? up : f < 5 ? down : null;
      if (map) map.set(factor, (map.get(factor) ?? 0) + 1);
    }
  }
  const top = (m: Map<string, number>) =>
    [...m.entries()].sort((a, b) => b[1] - a[1]).slice(0, 5).map(([k]) => k);
  return { factorsUp: top(up), factorsDown: top(down) };
}

export function readState(memory: PersonMemory): StateReading {
  const checkins = checkinsOf(memory);
  const initial = checkins.length < 3;
  const seed = memory.onboarding;
  const last = checkins[checkins.length - 1];
  const mood = last?.mood ?? seed?.mood;
  const energy = last?.energy ?? seed?.energy;
  if (mood == null || energy == null) {
    return { frequency: null, combination: null, combinationLabel: "Ainda te conhecendo",
      direction: "Faça o primeiro registro para nascer seu padrão.", trend: null,
      factorsUp: [], factorsDown: [], initialPattern: true, checkins: checkins.length,
      label: "Padrão inicial das suas respostas, ainda te conhecendo" };
  }
  const combination = combinationOf(mood, energy);
  const [combinationLabel, direction] = LABELS[combination];
  let trend: StateReading["trend"] = null;
  if (checkins.length >= 2) {
    const prev = checkins.slice(0, -1);
    const avg = (pick: (e: PersonEvent) => number) =>
      prev.reduce((s, e) => s + pick(e), 0) / prev.length;
    const d = (now: number, before: number) => Math.round((now - before) * 10) / 10;
    trend = {
      mood: d(mood, avg((e) => e.mood!)),
      energy: d(energy, avg((e) => e.energy!)),
      frequency: d(frequencyOf(mood, energy), avg((e) => frequencyOf(e.mood!, e.energy!))),
    };
  }
  return {
    frequency: frequencyOf(mood, energy), combination, combinationLabel, direction,
    trend, ...factorSplit(checkins), initialPattern: initial, checkins: checkins.length,
    label: initial
      ? "Padrão inicial das suas respostas, ainda te conhecendo"
      : "Seu padrão, a partir dos seus registros",
  };
}

/** Migração: dados atuais (check-ins/objetivos/diário/onboarding) → memória única. */
export function migrateToMemory(input: {
  checkins?: Array<Record<string, unknown>>;
  objectives?: Array<Record<string, unknown>>;
  journal?: Array<Record<string, unknown>>;
  onboarding?: PersonMemory["onboarding"];
}): PersonMemory {
  const num = (v: unknown) => (typeof v === "number" && Number.isFinite(v) ? v : undefined);
  const str = (v: unknown) => (typeof v === "string" && v ? v : undefined);
  const arr = (v: unknown) => (Array.isArray(v) ? v.filter((x): x is string => typeof x === "string") : undefined);
  const events: PersonEvent[] = [];
  (input.checkins ?? []).forEach((c, i) => events.push({
    id: str(c.id) ?? `checkin-${i}`, kind: "checkin",
    at: str(c.created_at) ?? str(c.at) ?? new Date(0).toISOString(),
    mood: num(c.mood), energy: num(c.energy), emotions: arr(c.emotions),
    factors: arr(c.factors) ?? arr(c.influenceAreas), sleep: num(c.sleep),
    intention: str(c.intention), source: "migracao",
  }));
  (input.objectives ?? []).forEach((o, i) => events.push({
    id: str(o.id) ?? `objective-${i}`, kind: "objective",
    at: str(o.created_at) ?? new Date(0).toISOString(),
    objective: str(o.title) ?? str(o.objective), source: "migracao",
  }));
  (input.journal ?? []).forEach((j, i) => events.push({
    id: str(j.id) ?? `journal-${i}`, kind: "journal",
    at: str(j.created_at) ?? new Date(0).toISOString(),
    summary: str(j.summary) ?? str(j.text), emotions: arr(j.emotions), source: "migracao",
  }));
  return { events: events.sort((a, b) => a.at.localeCompare(b.at)), onboarding: input.onboarding };
}
