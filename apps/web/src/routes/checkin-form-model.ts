import type { CheckinEntry } from "../features/aura/types";

export const CHECKIN_EMOTION_IDS = [
  // Os 8 chips do passo 1 (Stitch): Serena, Grata, Confiante, Animada,
  // Cansada, Ansiosa, Pensativa, Leve. `tired`/`anxious` já existiam; os
  // outros seis são ids novos — emoção é texto livre no contrato do backend
  // (`emotions: string[]`, máx. 3), então nenhum dado antigo muda de sentido.
  "serene", "grateful", "confident", "animated", "tired", "anxious",
  "thoughtful", "light",
  // Extras recolhidos abaixo dos 8: as emoções que a tela já coletava
  // continuam alcançáveis e a voz continua podendo preenchê-las.
  "radiant", "calm", "happy", "focused", "sad", "angry",
  "stressed", "sensitive", "exhausted", "agitated",
] as const;

/** Os 8 chips de emoção do passo 1, na ordem da tela do Stitch. */
export const CHECKIN_PRIMARY_EMOTION_IDS = [
  "serene", "grateful", "confident", "animated",
  "tired", "anxious", "thoughtful", "light",
] as const;

/**
 * Os 6 chips de mente do passo 2 (Stitch). O id exato vai em
 * `signalMetadata.mindState`; `presenceState` (passado/presente/futuro)
 * continua sendo derivado para quem já lê esse campo.
 */
export const CHECKIN_MIND_STATE_IDS = [
  "mente_clara", "presente", "acelerada", "dispersa", "tranquila", "sobrecarregada",
] as const;

export type CheckinMindState = (typeof CHECKIN_MIND_STATE_IDS)[number];

export function presenceStateForMindState(
  mindState: CheckinMindState | null,
): "past" | "present" | "future" | null {
  switch (mindState) {
    case "mente_clara":
    case "presente":
    case "tranquila":
      return "present";
    case "acelerada":
    case "sobrecarregada":
      return "future";
    case "dispersa":
      return null;
    default:
      return null;
  }
}

/**
 * Os 10 chips do passo 3 (Stitch) são áreas neutras ("Sono", "Trabalho");
 * o dado gravado continua sendo o fator existente mais próximo, para a
 * leitura do backend (valência em `checkin-factors.ts`) não mudar. A área
 * exata tocada vai em `signalMetadata.influenceAreas` — é ela que distingue
 * "Manhã ao sol" de "Natureza", que mapeiam para o mesmo `fresh_air`.
 * Todos os outros fatores existentes ficam nos extras recolhidos abaixo.
 */
export const CHECKIN_INFLUENCE_AREAS = [
  { id: "sono", factorId: "slept_well" },
  { id: "manha_ao_sol", factorId: "fresh_air" },
  { id: "trabalho", factorId: "work_pressure" },
  { id: "relacoes", factorId: "good_talk" },
  { id: "movimento_fisico", factorId: "exercise" },
  { id: "alimentacao", factorId: "healthy_meal" },
  { id: "redes_sociais", factorId: "social_drain" },
  { id: "natureza", factorId: "fresh_air" },
  { id: "financas", factorId: "financial_stress" },
  { id: "descanso", factorId: "rest" },
] as const;

export type CheckinInfluenceAreaId = (typeof CHECKIN_INFLUENCE_AREAS)[number]["id"];

/**
 * Liga/desliga uma área do passo 3 mantendo `factors` em sincronia, sem
 * apagar fator escolhido nos extras: desligar uma área só remove o fator
 * mapeado quando nenhuma outra área selecionada mapeia para ele.
 */
export function toggleInfluenceArea(
  areas: readonly string[],
  factors: readonly string[],
  areaId: string,
): { areas: string[]; factors: string[] } {
  const area = CHECKIN_INFLUENCE_AREAS.find((item) => item.id === areaId);
  if (!area) return { areas: [...areas], factors: [...factors] };
  if (!areas.includes(areaId)) {
    return {
      areas: [...areas, areaId],
      factors: factors.includes(area.factorId) ? [...factors] : [...factors, area.factorId],
    };
  }
  const nextAreas = areas.filter((id) => id !== areaId);
  const stillMapped = CHECKIN_INFLUENCE_AREAS.some(
    (item) => item.factorId === area.factorId && nextAreas.includes(item.id),
  );
  return {
    areas: nextAreas,
    factors: stillMapped ? [...factors] : factors.filter((id) => id !== area.factorId),
  };
}

/**
 * Passo 4 mostra botões 1–5; o dado gravado continua 1–10 (contrato e
 * histórico). `n * 2` mantém inteiro em todas as escalas — inclusive
 * `focusScore`, que o backend exige inteiro — e a volta é o botão mais
 * próximo do valor gravado.
 */
export function fivePointToTenPoint(value: number): number {
  return Math.max(1, Math.min(5, Math.round(value))) * 2;
}

export function tenPointToFivePoint(value: number | null): number | null {
  if (value === null || !Number.isFinite(value)) return null;
  return Math.max(1, Math.min(5, Math.round(value / 2)));
}

export type SuggestedCheckinScores = {
  humor: number;
  energia: number;
  source: "yesterday" | "today" | "previous";
};

/**
 * Humor/energia pré-preenchidos do passo 1: o check-in mais recente antes
 * de hoje (ontem, no caso comum do selo "Sugerido a partir de ontem").
 * Sem histórico anterior, cai para o de hoje (segundo check-in do dia);
 * sem nenhum, `null` — a tela não inventa número.
 */
export function suggestedCheckinScores(
  history: readonly Pick<CheckinEntry, "date" | "humor" | "energia">[] | null | undefined,
  todayKey: string,
): SuggestedCheckinScores | null {
  if (!history || history.length === 0) return null;
  const yesterday = new Date(`${todayKey}T12:00:00`);
  yesterday.setDate(yesterday.getDate() - 1);
  const yesterdayKey = [
    yesterday.getFullYear(),
    String(yesterday.getMonth() + 1).padStart(2, "0"),
    String(yesterday.getDate()).padStart(2, "0"),
  ].join("-");

  let bestBefore: { key: string; humor: number; energia: number } | null = null;
  let bestToday: { humor: number; energia: number } | null = null;
  for (const entry of history) {
    const key = typeof entry.date === "string" ? entry.date.slice(0, 10) : "";
    if (!/^\d{4}-\d{2}-\d{2}$/.test(key)) continue;
    if (typeof entry.humor !== "number" || typeof entry.energia !== "number") continue;
    if (key < todayKey && (!bestBefore || key >= bestBefore.key)) {
      bestBefore = { key, humor: entry.humor, energia: entry.energia };
    } else if (key === todayKey) {
      bestToday = { humor: entry.humor, energia: entry.energia };
    }
  }
  if (bestBefore) {
    return {
      humor: bestBefore.humor,
      energia: bestBefore.energia,
      source: bestBefore.key === yesterdayKey ? "yesterday" : "previous",
    };
  }
  if (bestToday) return { ...bestToday, source: "today" };
  return null;
}

export const CHECKIN_FACTOR_IDS = [
  "slept_well", "slept_little", "woke_up_night", "exercise", "no_exercise", "healthy_meal",
  "skipped_meals", "took_meds", "forgot_meds", "fresh_air", "good_talk", "kind_words", "support",
  "social_drain", "loneliness", "relationship_conflict", "focused_session", "hyperfocus_stuck",
  "small_win", "finished_task", "feeling_valued", "work_pressure", "plan_changed", "hard_decision",
  "dissociated", "low_dopamine", "stuck", "overwhelmed", "self_trust", "rest", "fiz_algo_gosto",
  "financial_stress", "bad_news", "pms_symptoms", "heavy_period",
] as const;

export type ParsedVoiceCheckin = {
  humor: number | null;
  energia: number | null;
  sleepHours: number | null;
  emotions: string[];
  factors: string[];
  note: string | null;
};

export type ContextualCheckinDraft = {
  humor: number | null;
  energia: number | null;
  emotions?: string[];
  factors: string[];
  noFactorIdentified: boolean;
  sono?: number;
  sleepHours?: number;
  clareza?: number;
  irritabilidade?: number;
  fisico?: number;
  social?: number;
  capacity?: "quick" | "moderate" | "heavy";
  priorityGoalId?: string;
  isFlowing?: boolean;
  flowDay?: number;
  flowIntensity?: "leve" | "moderado" | "intenso";
  cycleDay?: number;
  cyclePhase?: string;
  symptomLevels?: { colica?: 1 | 2 | 3; dorCabeca?: 1 | 2 | 3 };
  medicationTakenToday?: boolean;
  focusScore?: number;
  hyperfocusOccurred?: boolean;
  mixedEpisodeNote?: string;
  dayType?: "up" | "down" | "mixed" | "stable";
  note?: string;
  signalMetadata?: Record<string, unknown>;
};

/**
 * O fundo da tela responde enquanto ela responde.
 *
 * O check-in tem 36 fatores, 12 emoções e nove escalas, e hoje tudo tem o mesmo
 * peso cinza — é isso que faz a tela parecer formulário e não conversa. Apps que
 * sustentam o hábito diário devolvem algo imediato a cada toque; aqui o retorno
 * é o ambiente mudando com humor e energia, sem custar um toque a mais.
 *
 * Duas regras de identidade limitam o resultado, e por isso ele é função pura
 * com teste: o acento é **verde** (rosa saiu do app por leitura "muito
 * feminino") e humor baixo **não** vira cor de alarme. Estado difícil recebe um
 * azul-esverdeado frio e calmo — a tela acolhe, não diagnostica.
 */
export function checkinAmbience(humor: number | null, energia: number | null): string {
  const white = "#FFFFFF";
  if (humor === null && energia === null) return white;

  const mood = (humor ?? energia ?? 5) / 10;
  const energy = (energia ?? humor ?? 5) / 10;

  // Humor baixo puxa para o azul sereno (--accent-sky), alto para o verde da
  // identidade (--accent-primary). Nenhum dos extremos é quente.
  const cool = { r: 190, g: 230, b: 243 };
  const warm = { r: 191, g: 220, b: 203 };
  const mix = (a: number, b: number) => Math.round(a + (b - a) * mood);
  const tint = { r: mix(cool.r, warm.r), g: mix(cool.g, warm.g), b: mix(cool.b, warm.b) };

  // Energia move só a presença da cor. Teto baixo de propósito: o fundo comenta
  // o estado, não compete com o conteúdo.
  const alpha = (0.16 + energy * 0.26).toFixed(3);
  const halo = (0.06 + energy * 0.12).toFixed(3);

  return [
    `radial-gradient(120% 62% at 50% 0%, rgba(${tint.r},${tint.g},${tint.b},${alpha}) 0%, rgba(${tint.r},${tint.g},${tint.b},${halo}) 45%, rgba(255,255,255,0) 78%)`,
    white,
  ].join(", ");
}

function compactStrings(values: string[] | undefined): string[] {
  return Array.from(new Set((values ?? []).map((value) => value.trim()).filter(Boolean)));
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function parseScore(value: unknown): number | null {
  return typeof value === "number" && Number.isInteger(value) && value >= 1 && value <= 10
    ? value
    : null;
}

function filterCanonicalIds(
  value: unknown,
  canonical: readonly string[],
  limit?: number,
): string[] {
  if (!Array.isArray(value)) return [];
  const allowed = new Set(canonical);
  const values = Array.from(new Set(
    value
      .filter((item): item is string => typeof item === "string")
      .map((item) => item.trim())
      .filter((item) => allowed.has(item)),
  ));
  return limit === undefined ? values : values.slice(0, limit);
}

export function parseVoiceCheckinResponse(value: unknown): ParsedVoiceCheckin {
  if (!isRecord(value)) {
    return { humor: null, energia: null, sleepHours: null, emotions: [], factors: [], note: null };
  }

  const sleepHours = typeof value.sleepHours === "number"
    && Number.isFinite(value.sleepHours)
    && value.sleepHours >= 0
    && value.sleepHours <= 24
    ? value.sleepHours
    : null;
  const note = typeof value.note === "string" && value.note.trim() ? value.note.trim() : null;

  return {
    humor: parseScore(value.humor),
    energia: parseScore(value.energia),
    sleepHours,
    emotions: filterCanonicalIds(value.emotions, CHECKIN_EMOTION_IDS, 3),
    factors: filterCanonicalIds(value.factors, CHECKIN_FACTOR_IDS),
    note,
  };
}

export async function finalizeContextualCheckin<T>({
  persist,
  onConfirmed,
}: {
  persist: () => Promise<T | null>;
  onConfirmed: (receipt: T) => void | Promise<void>;
}): Promise<T> {
  const receipt = await persist();
  if (!receipt) throw new Error("Não foi possível salvar o check-in.");
  await onConfirmed(receipt);
  return receipt;
}

export function canSubmitContextualCheckin(
  input: Pick<ContextualCheckinDraft, "humor" | "energia" | "factors" | "noFactorIdentified">,
): boolean {
  return missingCheckinAnswers(input).length === 0;
}

export type MissingCheckinAnswer = "humor" | "energia" | "fator";

/**
 * O que ainda falta para o check-in poder ser registrado.
 *
 * Existe porque um botão desabilitado sem explicação é indistinguível de um
 * botão quebrado — e foi assim que um check-in inteiro se perdeu em produção:
 * humor e energia não tinham sido capturados, o botão ficou morto, nada na tela
 * disse o motivo, e a leitura de quem usa foi "fiz o check-in e não saiu o
 * resultado". O log confirma: nenhum `POST /checkins` chegou ao servidor.
 *
 * A ordem segue a da tela, para o texto apontar de cima para baixo.
 */
export function missingCheckinAnswers(
  input: Pick<ContextualCheckinDraft, "humor" | "energia" | "factors" | "noFactorIdentified">,
): MissingCheckinAnswer[] {
  const missing: MissingCheckinAnswer[] = [];
  if (input.humor === null) missing.push("humor");
  if (input.energia === null) missing.push("energia");
  if (compactStrings(input.factors).length === 0 && !input.noFactorIdentified) missing.push("fator");
  return missing;
}

export function buildContextualCheckinEntry(
  input: ContextualCheckinDraft,
): Omit<CheckinEntry, "date"> {
  if (input.humor === null || input.energia === null) {
    throw new Error("Humor e energia atuais são obrigatórios.");
  }

  const emotions = compactStrings(input.emotions);
  const factors = compactStrings(input.factors);
  const note = input.note?.trim();
  const mixedEpisodeNote = input.mixedEpisodeNote?.trim();

  return {
    humor: input.humor,
    energia: input.energia,
    ...(emotions.length > 0 ? { emotion: emotions[0], emotions } : {}),
    ...(factors.length > 0 ? { factors } : {}),
    ...(input.sono !== undefined ? { sono: input.sono } : {}),
    ...(input.sleepHours !== undefined ? { sleepHours: input.sleepHours } : {}),
    ...(input.clareza !== undefined ? { clareza: input.clareza } : {}),
    ...(input.irritabilidade !== undefined ? { irritabilidade: input.irritabilidade } : {}),
    ...(input.fisico !== undefined ? { fisico: input.fisico } : {}),
    ...(input.social !== undefined ? { social: input.social } : {}),
    ...(input.capacity !== undefined ? { capacity: input.capacity } : {}),
    ...(input.priorityGoalId !== undefined ? { priorityGoalId: input.priorityGoalId } : {}),
    ...(input.isFlowing !== undefined ? { isFlowing: input.isFlowing } : {}),
    ...(input.flowDay !== undefined ? { flowDay: input.flowDay } : {}),
    ...(input.flowIntensity !== undefined ? { flowIntensity: input.flowIntensity } : {}),
    ...(input.cycleDay !== undefined ? { cycleDay: input.cycleDay } : {}),
    ...(input.cyclePhase ? { cyclePhase: input.cyclePhase } : {}),
    ...(input.symptomLevels && Object.keys(input.symptomLevels).length > 0
      ? { symptomLevels: input.symptomLevels }
      : {}),
    ...(input.medicationTakenToday !== undefined
      ? { medicationTakenToday: input.medicationTakenToday }
      : {}),
    ...(input.focusScore !== undefined ? { focusScore: input.focusScore } : {}),
    ...(input.hyperfocusOccurred !== undefined
      ? { hyperfocusOccurred: input.hyperfocusOccurred }
      : {}),
    ...(input.dayType !== undefined ? { dayType: input.dayType } : {}),
    ...(mixedEpisodeNote ? { mixedEpisodeNote } : {}),
    ...(note ? { note } : {}),
    ...(input.signalMetadata && Object.keys(input.signalMetadata).length > 0
      ? { signalMetadata: input.signalMetadata }
      : {}),
  };
}
