import { getLocalDateKey } from "../utils/day-context.ts";

const TIME_PATTERN = /^([01]\d|2[0-3]):[0-5]\d$/;

function normalizeTime(value: string | undefined | null): string {
  return typeof value === "string" && TIME_PATTERN.test(value) ? value : "09:00";
}

function addMinutes(time: string, minutes: number): string {
  const [hours, mins] = time.split(":").map(Number);
  const total = Math.max(0, Math.min(20 * 60, hours * 60 + mins + minutes));
  return `${String(Math.floor(total / 60)).padStart(2, "0")}:${String(total % 60).padStart(2, "0")}`;
}

export function buildJournalPlannerSlot(input: {
  time?: string | null;
  dayOffset: number;
  referenceDate?: Date;
}): { date: string; startTime: string; endTime: string } {
  const referenceDate = input.referenceDate ? new Date(input.referenceDate) : new Date();
  referenceDate.setDate(referenceDate.getDate() + input.dayOffset);

  let startTime = normalizeTime(input.time);
  const hour = Number(startTime.split(":")[0]);

  if (hour < 8) {
    startTime = "08:00";
  } else if (hour >= 20) {
    startTime = input.dayOffset > 0 ? "09:00" : "19:00";
  }

  return {
    date: getLocalDateKey(referenceDate),
    startTime,
    endTime: addMinutes(startTime, 60),
  };
}

/**
 * Copy de fechamento da sessão de diário.
 *
 * O localizador chega por parâmetro de propósito: a função é pura e testada
 * fora do React, e importar a instância do i18n aqui traria o bootstrap inteiro
 * (detector, catálogos, `localStorage`) para dentro de um cálculo de texto.
 */
/**
 * O Diário registra e cruza o estado da pessoa sem virar check-in: conversa
 * acolhedora por voz/texto, contexto guardado — mas nenhuma operação de
 * check-in é proposta nem aplicada a partir daqui. Objetivo detectado segue
 * como cartão confirmável; check-in continua sendo escolha dela, em outra tela.
 */
export function stripCheckinOperations<T extends { operations: Array<{ type: string }> }>(
  plan: T | null | undefined,
): T | null {
  if (!plan) return null;
  const operations = plan.operations.filter(
    (operation) => operation.type !== "create_checkin" && operation.type !== "record_checkin",
  );
  if (operations.length === 0) return null;
  return { ...plan, operations };
}

export function buildJournalClosePrompt(input: {
  hasSummary: boolean;
  suggestedTaskCount: number;
  commitmentCount: number;
  l: (portuguese: string, english: string) => string;
}): { label: string; description: string } {
  const { l } = input;
  const taskCount = Math.max(0, input.suggestedTaskCount);
  const commitmentCount = Math.max(0, input.commitmentCount);
  const hasAction = taskCount > 0 || commitmentCount > 0;

  if (!input.hasSummary && !hasAction) {
    return {
      label: l("Fechar", "Close"),
      description: l(
        "Sessão salva. Sem ação nova extraída deste diário.",
        "Session saved. No new action extracted from this journal entry.",
      ),
    };
  }

  if (!hasAction) {
    return {
      label: l("Revisar o dia", "Review the day"),
      description: l(
        "Use o resumo salvo para fechar o dia sem criar tarefa solta.",
        "Use the saved summary to close the day without creating a loose task.",
      ),
    };
  }

  const taskText = l(
    taskCount === 1 ? "1 tarefa" : `${taskCount} tarefas`,
    taskCount === 1 ? "1 task" : `${taskCount} tasks`,
  );
  const commitmentText = l(
    commitmentCount === 1 ? "1 compromisso" : `${commitmentCount} compromissos`,
    commitmentCount === 1 ? "1 commitment" : `${commitmentCount} commitments`,
  );

  return {
    label: l("Revisar o dia", "Review the day"),
    description: l(
      `Use o resumo, ${taskText} e ${commitmentText} para escolher a próxima ação.`,
      `Use the summary, ${taskText}, and ${commitmentText} to pick the next action.`,
    ),
  };
}

/** Conversa guiada do Diário: modos próprios, perguntas em sequência. */
export type JournalGuideMode = "livre" | "desabafar" | "gratidao" | "clareza" | "fechar-dia";
export type JournalTone = "acolhedor" | "direto-gentil" | "celebrativo";

export const JOURNAL_GUIDES: Record<
  JournalGuideMode,
  { label: string; instruction: string; prompts: string[] }
> = {
  livre: {
    label: "Livre",
    instruction: "Conversa livre: escute, reflita o que ouviu e faça no máximo uma pergunta aberta por vez.",
    prompts: ["Hoje pesou um pouco…", "Algo bom aconteceu: ", "Só quero desabafar"],
  },
  desabafar: {
    label: "Desabafar",
    instruction: "Modo desabafo: valide primeiro, não resolva nem aconselhe sem pedir; ajude a nomear o que pesa.",
    prompts: ["O que mais pesou foi…", "Isso mexeu comigo porque…", "O que eu precisava era…"],
  },
  gratidao: {
    label: "Gratidão",
    instruction: "Modo gratidão: ajude a perceber detalhes concretos do que foi bom e o que isso revela sobre ela.",
    prompts: ["Quero agradecer por…", "Um detalhe bom de hoje foi…", "Isso me mostrou que…"],
  },
  clareza: {
    label: "Clareza",
    instruction: "Modo clareza: organize fato, sentimento e desejo em frases curtas; termine com uma pergunta que destrave.",
    prompts: ["Estou travada em…", "O fato é… / o que sinto é…", "Se eu pudesse escolher sem medo…"],
  },
  "fechar-dia": {
    label: "Fechar o dia",
    instruction: "Fecho do dia: conduza em três tempos — o que aconteceu, o que mexeu, o que levar para amanhã — e prepare um encerramento estruturado.",
    prompts: ["O mais importante de hoje foi…", "O que isso mexeu em mim…", "Pra amanhã, eu levo…"],
  },
};

export const JOURNAL_TONES: Record<JournalTone, { label: string; instruction: string }> = {
  acolhedor: {
    label: "Acolhedor",
    instruction: "Tom acolhedor: caloroso, pausado, sem pressa de concluir.",
  },
  "direto-gentil": {
    label: "Direto e gentil",
    instruction: "Tom direto e gentil: frases curtas, clareza primeiro, carinho sem rodeio.",
  },
  celebrativo: {
    label: "Celebrativo",
    instruction: "Tom celebrativo: reconheça conquistas concretas e amplifique o que deu certo, sem exagero.",
  },
};

/** Contexto enviado à IA pelas APIs existentes (campo moodCycleContext). */
export function buildJournalGuideContext(mode: JournalGuideMode, tone: JournalTone): string {
  return `Diário guiado (${JOURNAL_GUIDES[mode].label}). ${JOURNAL_GUIDES[mode].instruction} ${JOURNAL_TONES[tone].instruction} Cruze com estado, objetivos, passos, padrões e planos já registrados dela; cite só o que tiver base.`;
}

export function nextGuidePrompt(mode: JournalGuideMode, userMessageCount: number): string | null {
  const prompts = JOURNAL_GUIDES[mode].prompts;
  return userMessageCount < prompts.length ? prompts[userMessageCount] : null;
}

/** Retomada visível: última sessão com resumo, sem repetir pergunta. */
export function lastJournalMemoryLine(
  sessions: Array<{ summary?: string | null; themes?: string[] }>,
): string | null {
  const last = sessions.find((s) => s.summary?.trim());
  if (!last?.summary) return null;
  const clean = last.summary.trim().replace(/\s+/g, " ");
  const short = clean.length > 140 ? `${clean.slice(0, 137)}…` : clean;
  return `Da última vez, ficou isto: ${short}`;
}

/** Memória visível: temas/emoções que voltam nas sessões guardadas. */
export function buildJournalMemory(
  sessions: Array<{ themes?: string[]; emotions?: string[]; summary?: string | null }>,
): { themes: Array<{ value: string; count: number }>; emotions: Array<{ value: string; count: number }> } {
  const top = (values: string[]) => {
    const counts = new Map<string, number>();
    for (const value of values) {
      const clean = value.trim().toLowerCase();
      if (clean) counts.set(clean, (counts.get(clean) ?? 0) + 1);
    }
    return [...counts.entries()]
      .map(([value, count]) => ({ value, count }))
      .sort((a, b) => b.count - a.count)
      .slice(0, 4);
  };
  return {
    themes: top(sessions.flatMap((s) => s.themes ?? [])),
    emotions: top(sessions.flatMap((s) => s.emotions ?? [])),
  };
}
