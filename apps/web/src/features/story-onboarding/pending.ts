export const PENDING_ONBOARDING_KEY = "airia.pendingOnboarding.v1";
export type PendingOnboardingDraft = {
  name: string; sex: "female" | "male" | null; cycleStart: string; cycleLength: number; cycleSkipped: boolean;
  objectiveId: string; humor: number; energia: number; emotions: string[]; sleepQuality: number; sleepHours: string;
  lifeMomentId: string; weighs: string[]; wantFeel: string[]; intention: string;
  plan: "annual" | "monthly" | null; savedAt: string;
};
export function savePendingOnboarding(draft: PendingOnboardingDraft, storage: Pick<Storage,"setItem"> | undefined = typeof window === "undefined" ? undefined : window.localStorage) {
  try { storage?.setItem(PENDING_ONBOARDING_KEY, JSON.stringify(draft)); return true; } catch { return false; }
}
export function loadPendingOnboarding(storage: Pick<Storage,"getItem"> | undefined = typeof window === "undefined" ? undefined : window.localStorage): PendingOnboardingDraft | null {
  try {
    const raw = storage?.getItem(PENDING_ONBOARDING_KEY); if (!raw) return null;
    const d = JSON.parse(raw) as Partial<PendingOnboardingDraft>;
    if (typeof d.humor !== "number" || typeof d.energia !== "number" || typeof d.objectiveId !== "string") return null;
    return {
      name: typeof d.name === "string" ? d.name : "", sex: d.sex === "female" || d.sex === "male" ? d.sex : null,
      cycleStart: typeof d.cycleStart === "string" ? d.cycleStart : "", cycleLength: typeof d.cycleLength === "number" ? d.cycleLength : 28,
      cycleSkipped: Boolean(d.cycleSkipped), objectiveId: d.objectiveId, humor: d.humor, energia: d.energia,
      emotions: Array.isArray(d.emotions) ? d.emotions.filter(x=>typeof x==="string") : [],
      sleepQuality: typeof d.sleepQuality === "number" ? d.sleepQuality : 4,
      sleepHours: typeof d.sleepHours === "string" ? d.sleepHours : "6h a 7h",
      lifeMomentId: typeof d.lifeMomentId === "string" ? d.lifeMomentId : "transicao",
      weighs: Array.isArray(d.weighs) ? d.weighs.filter(x=>typeof x==="string") : [],
      wantFeel: Array.isArray(d.wantFeel) ? d.wantFeel.filter(x=>typeof x==="string") : [],
      intention: typeof d.intention === "string" ? d.intention : "",
      plan: d.plan === "annual" || d.plan === "monthly" ? d.plan : null,
      savedAt: typeof d.savedAt === "string" ? d.savedAt : "",
    };
  } catch { return null; }
}
export function clearPendingOnboarding(storage: Pick<Storage,"removeItem"> | undefined = typeof window === "undefined" ? undefined : window.localStorage) {
  try { storage?.removeItem(PENDING_ONBOARDING_KEY); } catch { /* sem storage */ }
}
export function hasPendingOnboarding() { return loadPendingOnboarding() !== null; }

