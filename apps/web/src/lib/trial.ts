export const CAKTO_MONTHLY_URL = "https://pay.cakto.com.br/ry3yceb_1038441";
export const CAKTO_ANNUAL_URL = "https://pay.cakto.com.br/znf5ego";
export const TRIAL_DAYS = 14;
/** O plano mensal é o padrão: menor compromisso para começar. */
export const DEFAULT_BILLING_PLAN = "monthly" as const;

/** Aviso a partir do dia 12: faltam 2 dias ou menos. */
export function trialPhase(source: string, daysRemaining: number): "none" | "active" | "ending" | "ended" {
  if (source !== "trial") return "none";
  if (daysRemaining <= 0) return "ended";
  if (daysRemaining <= 2) return "ending";
  return "active";
}

export type TrialSchedule = {
  /** Início do teste; null quando ele já estava em andamento. */
  startsAt: Date | null;
  trialEndsAt: Date;
  /** Primeira cobrança se a assinatura continuar (fim do teste). */
  firstChargeAt: Date;
  isExistingTrial: boolean;
};

function validDate(value: Date | string | null | undefined): Date | null {
  if (!value) return null;
  const date = value instanceof Date ? new Date(value.getTime()) : new Date(value);
  return Number.isNaN(date.getTime()) ? null : date;
}

/** Soma dias no calendário local, preservando o horário. */
export function addTrialDays(start: Date, days = TRIAL_DAYS): Date {
  const next = new Date(start.getTime());
  next.setDate(next.getDate() + days);
  return next;
}

/**
 * Datas mostradas antes de assinar. Se já existe um teste em andamento, a
 * data real dele manda; senão o teste começa hoje e a primeira cobrança cai
 * exatamente no fim dos 14 dias grátis.
 */
export function resolveTrialSchedule(input: {
  now?: Date;
  trialEndsAt?: Date | string | null;
} = {}): TrialSchedule {
  const now = validDate(input.now) ?? new Date();
  const existingEnd = validDate(input.trialEndsAt);
  if (existingEnd && existingEnd.getTime() > now.getTime()) {
    return {
      startsAt: null,
      trialEndsAt: existingEnd,
      firstChargeAt: new Date(existingEnd.getTime()),
      isExistingTrial: true,
    };
  }
  const trialEndsAt = addTrialDays(now);
  return {
    startsAt: now,
    trialEndsAt,
    firstChargeAt: new Date(trialEndsAt.getTime()),
    isExistingTrial: false,
  };
}
