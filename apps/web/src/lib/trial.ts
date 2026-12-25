export const CAKTO_MONTHLY_URL = "https://pay.cakto.com.br/ry3yceb_1038441";
export const CAKTO_ANNUAL_URL = "https://pay.cakto.com.br/znf5ego";
export const TRIAL_DAYS = 14;
/** Aviso a partir do dia 12: faltam 2 dias ou menos. */
export function trialPhase(source: string, daysRemaining: number): "none" | "active" | "ending" | "ended" {
  if (source !== "trial") return "none";
  if (daysRemaining <= 0) return "ended";
  if (daysRemaining <= 2) return "ending";
  return "active";
}
