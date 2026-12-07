import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { Navigate, useNavigate } from "react-router-dom";
import { AnimatePresence, motion } from "framer-motion";
import { ChevronLeft, Loader2, Sparkles } from "lucide-react";

import { api } from "../lib/api";
import { previewToWriteSubgoals, type MappedPreviewSubgoal } from "./objectives-workspace/helpers";
import { trackEvent } from "../lib/track";
import { successHaptic, tapHaptic } from "../utils/haptics";
import { useAuraStore } from "../features/aura/store";
import { useLocalizedCopy } from "../i18n";
import { getLocalDateKey } from "../utils/day-context";
import { daysSinceISO } from "../utils/cycle-history";
import {
  computeCyclePhase,
  computePresenceFlowReading,
  flagFirstDayTourPending,
  saveDailyIntentionLocal,
  type PresenceState,
} from "../features/aura/presence-flow";
import type { BlockerId } from "../features/story-onboarding/reading";
import {
  APP_FOCUS_CHOICES,
  BLOCKERS,
  CYCLE_LENGTH_CHOICES,
  DRAINS,
  FEELINGS,
  GOAL_SHORTCUTS,
  PRESENCE_CHOICES,
  RESTORERS,
  SEX_CHOICES,
  resolveActiveOnboardingSteps,
  type StoryStepId,
} from "../features/story-onboarding/steps";
import "../features/story-onboarding/story.css";

const MAX_GOALS = 2;
const AUTO_ADVANCE_MS = 240;

export type BillingAccessSummary = {
  access: "pro" | "free";
  source: "paid" | "professional" | "trial" | "free";
  subscriptionStatus: string | null;
  provider?: string | null;
  plan: "monthly" | "annual" | "lifetime" | null;
  periodEnd: string | null;
  trialEndsAt: string | null;
  daysRemaining: number;
  checkoutAvailable: boolean;
};

function isBillingAccessSummary(value: unknown): value is BillingAccessSummary {
  if (!value || typeof value !== "object") return false;
  const summary = value as Record<string, unknown>;
  return (summary.access === "pro" || summary.access === "free")
    && ["paid", "professional", "trial", "free"].includes(String(summary.source))
    && Number.isInteger(summary.daysRemaining)
    && typeof summary.checkoutAvailable === "boolean";
}

export async function completeStoryOnboarding({
  post = api.post,
  track = trackEvent,
  body = {},
}: {
  post?: (endpoint: string, body: unknown) => Promise<unknown>;
  track?: typeof trackEvent;
  body?: Record<string, unknown>;
} = {}): Promise<BillingAccessSummary> {
  const response = await post("/onboarding/complete", body) as {
    saved?: unknown;
    billing?: unknown;
  };
  if (response?.saved !== true || !isBillingAccessSummary(response.billing)) {
    throw new Error("onboarding_completion_unconfirmed");
  }

  const billing = response.billing;
  if (billing.source === "trial" && billing.daysRemaining > 0) {
    track("pro_trial_started", {
      days: billing.daysRemaining,
      source: billing.source,
      trialEndsAt: billing.trialEndsAt,
    });
  }
  return billing;
}

export async function persistStoryProfile(input: {
  operational: unknown;
  traits: unknown;
  post: (endpoint: string, body: unknown) => Promise<unknown>;
}) {
  const operational = await input.post("/onboarding/operational-profile", input.operational) as { profile?: unknown } | null;
  if (!operational?.profile) throw new Error("onboarding_profile_unconfirmed");
  const traits = await input.post("/onboarding/profile-traits", input.traits) as { saved?: boolean } | null;
  if (traits?.saved !== true) throw new Error("onboarding_traits_unconfirmed");
}

export type StoryGoalPlanInput = {
  title: string;
  steps: Array<string | { title: string; stepKind?: "action" | "choice"; options?: string[] }>;
  resultDefinition: string | null;
};

export async function persistStoryGoals(input: {
  plans: StoryGoalPlanInput[];
  confirmed: Set<string>;
  post: (endpoint: string, body: unknown) => Promise<unknown>;
}) {
  for (const [index, plan] of input.plans.entries()) {
    if (input.confirmed.has(plan.title)) continue;
    const draftSteps: MappedPreviewSubgoal[] = plan.steps.map((raw, order) => {
      if (typeof raw === "string") {
        return {
          id: `story-${Date.now()}-${index}-${order}`,
          title: raw,
          done: false,
          milestoneId: null,
          parentId: null,
          doneWhen: raw,
          effortSize: "small",
          order,
          aiGenerated: true,
          basedOn: "stated",
        };
      }
      return {
        id: `story-${Date.now()}-${index}-${order}`,
        title: raw.title,
        done: false,
        milestoneId: null,
        parentId: null,
        doneWhen: raw.title,
        effortSize: "small",
        order,
        aiGenerated: true,
        basedOn: "stated",
        stepKind: raw.stepKind,
        options: raw.options,
      };
    });

    const response = await input.post("/objectives", {
      title: plan.title,
      category: "geral",
      ...(plan.resultDefinition ? { description: plan.resultDefinition } : {}),
      subgoals: previewToWriteSubgoals(draftSteps),
    }) as { objective?: { id?: unknown }; id?: unknown } | null;
    if (!response || !(response.objective?.id || response.id)) {
      throw new Error("objective_save_unconfirmed");
    }
    input.confirmed.add(plan.title);
  }
}

export async function finalizeStoryOnboarding(input: {
  persist: () => Promise<void>;
  complete: () => Promise<BillingAccessSummary>;
  refresh: () => Promise<unknown>;
}): Promise<BillingAccessSummary> {
  await input.persist();
  try {
    return await input.complete();
  } finally {
    await input.refresh().catch(() => undefined);
  }
}

/** Mantido exportado para compatibilidade de testes e reuso em fluxos de plano. */
export function OnboardingCompletionOffer({
  billing,
  error,
  retrying,
  onRetry,
  onEnter,
  onPlans,
}: {
  billing: BillingAccessSummary | null;
  error: string | null;
  retrying: boolean;
  onRetry: () => void;
  onEnter: () => void;
  onPlans: () => void;
}) {
  const l = useLocalizedCopy();
  const trialConfirmed = billing?.source === "trial" && billing.daysRemaining > 0;
  const professionalConfirmed = billing?.source === "professional";
  const paidConfirmed = billing?.source === "paid";
  const freeConfirmed = billing?.source === "free";

  return (
    <>
      <div className="story-seal" aria-hidden="true">{billing ? "✓" : "·"}</div>
      {trialConfirmed && (
        <>
          <p className="story-eyebrow" style={{ textAlign: "center" }}>{l("Seu começo Pro", "Your Pro start")}</p>
          <h1 className="story-title" style={{ textAlign: "center" }}>
            {l(`${billing.daysRemaining} dias Pro, sem cartão.`, `${billing.daysRemaining} Pro days, no card required.`)}
          </h1>
          <p className="story-body" style={{ textAlign: "center" }}>
            {l(
              "Depois você pode continuar no plano gratuito ou escolher um plano.",
              "After that you can keep the free plan or upgrade anytime.",
            )}
          </p>
        </>
      )}
      {professionalConfirmed && (
        <h1 className="story-title" style={{ textAlign: "center" }}>
          {l("Seu acesso Pro profissional está liberado.", "Your professional Pro access is ready.")}
        </h1>
      )}
      {paidConfirmed && (
        <h1 className="story-title" style={{ textAlign: "center" }}>
          {l("Seu acesso Pro está ativo.", "Your Pro access is active.")}
        </h1>
      )}
      {freeConfirmed && (
        <h1 className="story-title" style={{ textAlign: "center" }}>
          {l("Tudo pronto.", "All set.")}
        </h1>
      )}
      {!billing && !error && (
        <h1 className="story-title" style={{ textAlign: "center" }}>
          {l("Confirmando seu acesso...", "Confirming your access...")}
        </h1>
      )}
      {error && (
        <>
          <h1 className="story-title" style={{ textAlign: "center" }}>
            {error === "onboarding_save_failed"
              ? l("Ainda não consegui salvar tudo desta etapa.", "I could not save everything in this step yet.")
              : retrying
                ? l("Salvando esta etapa...", "Saving this step...")
                : l("Seu caminho está salvo.", "Your path is saved.")}
          </h1>
          <p className="story-body" style={{ textAlign: "center" }}>
            {l(
              error === "onboarding_save_failed"
                ? "Tente novamente. Os objetivos já confirmados serão preservados."
                : "Não consegui confirmar seu período Pro agora. Tente de novo ou entre sem perder o que salvou.",
              error === "onboarding_save_failed"
                ? "Try again. Goals already confirmed will be preserved."
                : "I could not confirm your Pro period right now. Retry or enter without losing your work.",
            )}
          </p>
        </>
      )}

      <div className="story-offer-actions">
        <button
          type="button"
          className="story-cta"
          disabled={error === "onboarding_save_failed" || retrying}
          onClick={onEnter}
        >
          {l("Entrar na minha Airia", "Enter my Airia")}
        </button>
        <button type="button" className="story-plan-action" onClick={onPlans}>
          {l("Ver planos", "View plans")}
        </button>
        {error && (
          <button type="button" className="story-retry-action" disabled={retrying} onClick={onRetry}>
            {retrying ? l("Tentando...", "Retrying...") : l("Tentar novamente", "Try again")}
          </button>
        )}
      </div>
    </>
  );
}

function toggle<T>(list: T[], value: T): T[] {
  return list.includes(value) ? list.filter((item) => item !== value) : [...list, value];
}

function resolveCurrentSlot(): "morning" | "midday" | "evening" {
  const hour = new Date().getHours();
  if (hour < 12) return "morning";
  if (hour < 18) return "midday";
  return "evening";
}

function withTimeout<T>(promise: Promise<T>, ms: number): Promise<T | null> {
  return Promise.race([
    promise,
    new Promise<null>((resolve) => window.setTimeout(() => resolve(null), ms)),
  ]);
}

const slideVariants = {
  enter: (dir: number) => ({
    x: dir >= 0 ? 34 : -34,
    opacity: 0,
  }),
  center: {
    x: 0,
    opacity: 1,
  },
  exit: (dir: number) => ({
    x: dir >= 0 ? -34 : 34,
    opacity: 0,
  }),
};

export default function StoryOnboardingPage() {
  const l = useLocalizedCopy();
  const navigate = useNavigate();
  const { hydrated, state, refreshData } = useAuraStore();

  const [stepId, setStepId] = useState<StoryStepId>("identity");
  const [direction, setDirection] = useState<1 | -1>(1);

  // 1. Nome e Sexo
  const [name, setName] = useState(() => (state.name && state.name !== "Você" ? state.name : ""));
  const [sex, setSex] = useState<"female" | "male" | null>(
    state.biologicalSex === "female" || state.biologicalSex === "male" ? state.biologicalSex : null,
  );

  // 2. Ciclo (condicional — apenas feminino)
  const [cycleStart, setCycleStart] = useState<string>(state.cycleStart ?? "");
  const [cycleLength, setCycleLength] = useState<number>(state.cycleLength ?? 28);
  const [cycleSkipped, setCycleSkipped] = useState(false);

  // 3. Bem-estar agora (vira o 1º check-in real!)
  const [humor, setHumor] = useState<number>(6);
  const [energia, setEnergia] = useState<number>(6);
  const [presenceState, setPresenceState] = useState<PresenceState>("present");
  const [feelings, setFeelings] = useState<string[]>([]);

  // 4. Drenos e restauradores
  const [drains, setDrains] = useState<string[]>([]);
  const [restorers, setRestorers] = useState<string[]>([]);

  // 5. Trava principal (auto-avança)
  const [blocker, setBlocker] = useState<BlockerId | null>(null);

  // 6. Foco principal na Airia (auto-avança)
  const [appFocus, setAppFocus] = useState<string | null>(null);

  // 7. Primeiro objetivo + intenção/sentimento
  const [goalTitles, setGoalTitles] = useState<string[]>([]);
  const [freeGoal, setFreeGoal] = useState("");
  const [dailyIntention, setDailyIntention] = useState("");

  // Salvamento real
  const [saving, setSaving] = useState(false);
  const [savingLabel, setSavingLabel] = useState("");
  const [saveError, setSaveError] = useState<string | null>(null);

  const startedRef = useRef(false);
  const autoTimerRef = useRef<number | null>(null);
  const confirmedGoalsRef = useRef(new Set<string>());
  const checkinSavedRef = useRef(false);

  const todayIso = useMemo(() => getLocalDateKey(), []);

  useEffect(() => {
    if (startedRef.current) return;
    startedRef.current = true;
    trackEvent("story_onboarding_started", {});
    return () => {
      if (autoTimerRef.current) window.clearTimeout(autoTimerRef.current);
    };
  }, []);

  const activeSteps = useMemo(() => resolveActiveOnboardingSteps(sex), [sex]);
  const currentIndex = Math.max(0, activeSteps.indexOf(stepId));
  const progress = ((currentIndex + 1) / activeSteps.length) * 100;

  const liveCyclePreview = useMemo(() => {
    if (sex !== "female" || cycleSkipped || !cycleStart || !/^\d{4}-\d{2}-\d{2}$/.test(cycleStart)) {
      return null;
    }
    const elapsed = daysSinceISO(cycleStart, new Date(`${todayIso.slice(0, 10)}T12:00:00Z`));
    if (elapsed < 0 || elapsed > 120) return null;
    const cycleDay = elapsed + 1;
    const phase = computeCyclePhase(cycleDay, cycleLength || 28);
    return { cycleDay, phase };
  }, [sex, cycleSkipped, cycleStart, cycleLength, todayIso]);

  const liveFlowReading = useMemo(
    () => computePresenceFlowReading({ humor, energia, presenceState }),
    [humor, energia, presenceState],
  );

  const clearAutoTimer = useCallback(() => {
    if (autoTimerRef.current !== null) {
      window.clearTimeout(autoTimerRef.current);
      autoTimerRef.current = null;
    }
  }, []);

  const goToStep = useCallback((target: StoryStepId, dir: 1 | -1) => {
    clearAutoTimer();
    setDirection(dir);
    setStepId(target);
  }, [clearAutoTimer]);

  const goNext = useCallback((overrideSex?: "female" | "male" | null) => {
    const steps = resolveActiveOnboardingSteps(overrideSex !== undefined ? overrideSex : sex);
    const idx = steps.indexOf(stepId);
    if (idx >= 0 && idx < steps.length - 1) {
      goToStep(steps[idx + 1], 1);
    }
  }, [goToStep, sex, stepId]);

  const goBack = useCallback(() => {
    tapHaptic();
    const idx = activeSteps.indexOf(stepId);
    if (idx > 0) {
      goToStep(activeSteps[idx - 1], -1);
    }
  }, [activeSteps, goToStep, stepId]);

  const scheduleAutoNext = useCallback((overrideSex?: "female" | "male" | null) => {
    clearAutoTimer();
    autoTimerRef.current = window.setTimeout(() => {
      autoTimerRef.current = null;
      goNext(overrideSex);
    }, AUTO_ADVANCE_MS);
  }, [clearAutoTimer, goNext]);

  const handleSelectSex = (chosen: "female" | "male") => {
    tapHaptic();
    setSex(chosen);
    if (chosen === "male") {
      setCycleStart("");
      setCycleSkipped(true);
    } else {
      setCycleSkipped(false);
    }
    if (name.trim().length >= 1) {
      scheduleAutoNext(chosen);
    }
  };

  const handleSelectCycleLength = (days: number) => {
    tapHaptic();
    setCycleLength(days);
    setCycleSkipped(false);
    if (cycleStart && /^\d{4}-\d{2}-\d{2}$/.test(cycleStart)) {
      scheduleAutoNext("female");
    }
  };

  const handleSkipCycle = () => {
    tapHaptic();
    setCycleStart("");
    setCycleSkipped(true);
    scheduleAutoNext("female");
  };

  const handleSelectBlocker = (id: BlockerId) => {
    tapHaptic();
    setBlocker(id);
    scheduleAutoNext();
  };

  const handleSelectFocus = (id: string) => {
    tapHaptic();
    setAppFocus(id);
    scheduleAutoNext();
  };

  const toggleGoal = (title: string) => {
    tapHaptic();
    setGoalTitles((current) => {
      if (current.includes(title)) return current.filter((item) => item !== title);
      return current.length >= MAX_GOALS ? [...current.slice(1), title] : [...current, title];
    });
  };

  const commitFreeGoal = () => {
    const clean = freeGoal.trim();
    if (clean.length < 3) return;
    tapHaptic();
    setGoalTitles((current) => {
      if (current.includes(clean)) return current;
      return current.length >= MAX_GOALS ? [...current.slice(1), clean] : [...current, clean];
    });
    setFreeGoal("");
  };

  const finishAndPersist = async (skipGoals = false) => {
    if (saving) return;
    clearAutoTimer();
    setSaveError(null);
    setSaving(true);

    const trimmedName = name.trim();
    const trimmedIntention = dailyIntention.trim();
    const pendingFree = !skipGoals && freeGoal.trim().length >= 3 ? [freeGoal.trim()] : [];
    const goalsToCreate = skipGoals
      ? []
      : Array.from(new Set([...goalTitles, ...pendingFree])).slice(0, MAX_GOALS);

    const validCycleStart =
      sex === "female" && !cycleSkipped && /^\d{4}-\d{2}-\d{2}$/.test(cycleStart)
        ? cycleStart
        : null;
    const validCycleLength =
      sex === "female" && !cycleSkipped && validCycleStart ? cycleLength : null;

    const energyPressureParts = [
      drains.length > 0 ? `Drenos: ${drains.join(", ")}` : "",
      restorers.length > 0 ? `Restauradores: ${restorers.join(", ")}` : "",
    ].filter(Boolean);

    try {
      setSavingLabel(l("Salvando seu perfil...", "Saving your profile..."));

      await persistStoryProfile({
        post: api.post,
        operational: {
          blockers: blocker ? [blocker] : [],
          drains,
          restorers,
          appFocus,
          listPreference: blocker === "prioritize" || blocker === "start" ? "one_at_a_time" : "whole_picture",
          primaryGoal: goalsToCreate[0] ?? undefined,
        },
        traits: {
          fullName: trimmedName || undefined,
          biologicalSex: sex,
          cycleStart: validCycleStart,
          cycleLength: validCycleLength,
          medicationCurrentlyUsing: false,
          priorDiagnoses: [],
          supportGoals: appFocus ? [appFocus] : [],
          currentFeeling: feelings.join(", ") || undefined,
          mainEnergyPressure: energyPressureParts.join(" · ") || undefined,
        },
      });

      // 1º check-in real: já popula o gráfico do Início e o estado de Presença/Flow
      if (!checkinSavedRef.current) {
        setSavingLabel(l("Registrando seu ponto inicial no gráfico...", "Plotting your first check-in..."));
        const checkinPayload: Record<string, unknown> = {
          localDate: todayIso,
          checkinSlot: resolveCurrentSlot(),
          moodScore: humor,
          energyScore: energia,
          emotions: feelings.length > 0 ? feelings : [humor >= 7 ? "Em paz" : humor <= 4 ? "Cansada" : "Equilibrada"],
          factors: [...drains.slice(0, 3), ...restorers.slice(0, 3)],
          source: "onboarding",
          signalMetadata: {
            presenceState,
            ...(trimmedIntention ? { dailyIntention: trimmedIntention } : {}),
            fromOnboarding: true,
          },
        };
        if (liveCyclePreview) {
          checkinPayload.cycleDay = liveCyclePreview.cycleDay;
          checkinPayload.menstrualPhase = liveCyclePreview.phase.key;
        }
        await api.post("/checkins", checkinPayload);
        checkinSavedRef.current = true;
      }

      if (trimmedIntention) {
        saveDailyIntentionLocal(todayIso, trimmedIntention);
      }

      // Desdobra os objetivos com o motor real de IA (passos concretos + opções clicáveis)
      if (goalsToCreate.length > 0) {
        setSavingLabel(l("Desdobrando seu objetivo em passos reais...", "Breaking your goal into real steps..."));
        const plans = await Promise.all(
          goalsToCreate.map(async (title): Promise<StoryGoalPlanInput> => {
            try {
              const preview = await withTimeout(
                api.post("/objectives/preview-breakdown", {
                  title,
                  mode: "create",
                  description: trimmedIntention || undefined,
                  userContext: { mood: humor, energy: energia, presenceState },
                }),
                8500,
              ) as {
                steps?: Array<{ title?: string; stepKind?: "action" | "choice"; options?: string[] }>;
                subgoals?: Array<{ title?: string; stepKind?: "action" | "choice"; options?: string[] }>;
                summary?: string | null;
              } | null;

              const rawSteps = preview?.steps ?? preview?.subgoals ?? [];
              const mapped = rawSteps
                .filter((item) => typeof item?.title === "string" && item.title.trim().length > 0)
                .slice(0, 5)
                .map((item) => ({
                  title: String(item.title).trim(),
                  ...(item.stepKind === "choice" && Array.isArray(item.options) && item.options.length >= 2
                    ? { stepKind: "choice" as const, options: item.options.slice(0, 4) }
                    : { stepKind: "action" as const }),
                }));

              return {
                title,
                steps: mapped,
                resultDefinition: trimmedIntention || preview?.summary?.trim() || null,
              };
            } catch {
              return { title, steps: [], resultDefinition: trimmedIntention || null };
            }
          }),
        );

        await persistStoryGoals({
          plans,
          confirmed: confirmedGoalsRef.current,
          post: api.post,
        });
      }

      setSavingLabel(l("Abrindo sua Airia...", "Opening your Airia..."));
      await completeStoryOnboarding({
        body: {
          ...(trimmedName ? { fullName: trimmedName } : {}),
          ...(validCycleStart ? { cycleStart: validCycleStart } : {}),
          ...(validCycleLength ? { cycleLength: validCycleLength } : {}),
        },
      });

      flagFirstDayTourPending();
      successHaptic();
      trackEvent("story_onboarding_completed", {
        sex: sex ?? "unset",
        cycle_configured: Boolean(validCycleStart),
        presence_state: presenceState,
        goals_count: goalsToCreate.length,
        has_intention: Boolean(trimmedIntention),
      });

      await withTimeout(refreshData(), 5000);
      navigate("/home", { replace: true });
    } catch {
      setSaveError(
        l(
          "Não consegui salvar tudo agora. Confira sua conexão e tente novamente — nada do que você escolheu foi perdido.",
          "Could not save everything right now. Check your connection and try again — your answers are still here.",
        ),
      );
      setSaving(false);
    }
  };

  // Só roda no primeiro uso: conta já concluída (ou com histórico real) vai direto para /home
  if (
    hydrated
    && !saving
    && (state.onboardingDone || state.checkinHistory.length > 0 || state.goals.length > 0)
  ) {
    return <Navigate to="/home" replace />;
  }

  const canContinueIdentity = name.trim().length >= 1 && sex !== null;

  return (
    <div className="story-shell">
      <div className="story-topbar">
        <button
          type="button"
          className="story-back-btn"
          disabled={currentIndex === 0 || saving}
          onClick={goBack}
          aria-label={l("Voltar", "Back")}
        >
          <ChevronLeft size={18} />
          <span>{l("Voltar", "Back")}</span>
        </button>

        <span className="story-step-counter">
          {currentIndex + 1} / {activeSteps.length}
        </span>
      </div>

      <div className="story-progress" aria-hidden="true">
        <div className="story-progress-fill" style={{ width: `${progress}%` }} />
      </div>

      <div className="story-stage-wrap">
        {saving ? (
          <motion.div
            key="saving"
            initial={{ opacity: 0, scale: 0.96 }}
            animate={{ opacity: 1, scale: 1 }}
            className="story-stage"
            style={{ textAlign: "center", alignItems: "center", gap: 18 }}
          >
            <div className="story-saving-ring">
              <Sparkles size={26} color="#2F5943" />
            </div>
            <h1 className="story-title" style={{ textAlign: "center" }}>
              {savingLabel || l("Preparando seu espaço...", "Setting up your space...")}
            </h1>
            <Loader2 size={18} className="animate-spin" color="#5A7A64" />
          </motion.div>
        ) : (
          <AnimatePresence mode="wait" custom={direction}>
            <motion.div
              key={stepId}
              custom={direction}
              variants={slideVariants}
              initial="enter"
              animate="center"
              exit="exit"
              transition={{ type: "spring", stiffness: 360, damping: 32, mass: 0.85 }}
              className="story-stage"
            >
              {stepId === "identity" && (
                <>
                  <p className="story-eyebrow">{l("Airia", "Airia")}</p>
                  <h1 className="story-title">
                    {l("Como você quer ser chamada(o)?", "What should we call you?")}
                  </h1>

                  <input
                    type="text"
                    className="story-input"
                    value={name}
                    maxLength={60}
                    autoFocus
                    placeholder={l("Seu nome ou apelido", "Your name or nickname")}
                    onChange={(event) => setName(event.target.value)}
                    onKeyDown={(event) => {
                      if (event.key === "Enter" && canContinueIdentity) {
                        tapHaptic();
                        goNext();
                      }
                    }}
                  />

                  <div>
                    <p className="story-label">{l("Sexo", "Sex")}</p>
                    <div className="story-choices cols-2">
                      {SEX_CHOICES.map((choice) => (
                        <button
                          key={choice.id}
                          type="button"
                          className="story-choice sex-card"
                          aria-pressed={sex === choice.id}
                          onClick={() => handleSelectSex(choice.id as "female" | "male")}
                        >
                          {choice.id === "female"
                            ? l("Feminino", "Female")
                            : l("Masculino", "Male")}
                        </button>
                      ))}
                    </div>
                    {name.trim().length > 0 && !sex && (
                      <p className="story-auto-hint">
                        {l("Toque para avançar automaticamente", "Tap to continue automatically")}
                      </p>
                    )}
                  </div>
                </>
              )}

              {stepId === "cycle" && (
                <>
                  <p className="story-eyebrow">{l("Ciclo e humor", "Cycle & mood")}</p>
                  <h1 className="story-title">
                    {l("Quando começou sua última menstruação?", "When did your last period start?")}
                  </h1>
                  <p className="story-body">
                    {l(
                      "Calculo a fase do seu ciclo para cruzar com humor e energia — e só pergunto de novo perto da data prevista.",
                      "I calculate your cycle phase to track mood and energy patterns — and only ask again near your expected date.",
                    )}
                  </p>

                  <input
                    type="date"
                    className="story-input"
                    max={todayIso}
                    value={cycleStart}
                    onChange={(event) => {
                      setCycleStart(event.target.value);
                      setCycleSkipped(false);
                    }}
                  />

                  {liveCyclePreview && (
                    <div
                      style={{
                        borderRadius: 14,
                        padding: "10px 14px",
                        background: "rgba(191,220,203,.24)",
                        border: "1px solid rgba(90,122,100,.24)",
                        fontSize: 13,
                        fontWeight: 700,
                        color: "#244634",
                        fontVariantNumeric: "tabular-nums",
                      }}
                    >
                      {l(
                        `Hoje: dia ${liveCyclePreview.cycleDay} · fase ${liveCyclePreview.phase.labelPt.toLowerCase()}`,
                        `Today: day ${liveCyclePreview.cycleDay} · ${liveCyclePreview.phase.labelEn.toLowerCase()} phase`,
                      )}
                    </div>
                  )}

                  <div>
                    <p className="story-label">
                      {l("Duração média do ciclo", "Typical cycle length")}
                    </p>
                    <div className="story-choices cols-2">
                      {CYCLE_LENGTH_CHOICES.map((choice) => (
                        <button
                          key={choice.id}
                          type="button"
                          className="story-choice"
                          aria-pressed={!cycleSkipped && cycleLength === choice.days && (choice.id !== "irregular" || cycleLength === 28)}
                          onClick={() => handleSelectCycleLength(choice.days)}
                        >
                          <span>{choice.label}</span>
                          {choice.hint && <span className="hint">{choice.hint}</span>}
                        </button>
                      ))}
                    </div>
                    {cycleStart && (
                      <p className="story-auto-hint">
                        {l("Tocar na duração já avança", "Tapping a length advances automatically")}
                      </p>
                    )}
                  </div>
                </>
              )}

              {stepId === "wellbeing" && (
                <>
                  <p className="story-eyebrow">{l("Seu ponto inicial", "Your starting point")}</p>
                  <h1 className="story-title">
                    {l("Como você está agora?", "How are you right now?")}
                  </h1>

                  <div className="story-slider-card">
                    <div>
                      <div className="story-label" style={{ marginTop: 0 }}>
                        <span>{l("Humor", "Mood")}</span>
                        <span className="story-label-value">{humor}/10</span>
                      </div>
                      <input
                        type="range"
                        min={1}
                        max={10}
                        value={humor}
                        className="story-range"
                        aria-label={l("Humor", "Mood")}
                        onChange={(event) => setHumor(Number(event.target.value))}
                      />
                    </div>

                    <div>
                      <div className="story-label">
                        <span>{l("Energia", "Energy")}</span>
                        <span className="story-label-value">{energia}/10</span>
                      </div>
                      <input
                        type="range"
                        min={1}
                        max={10}
                        value={energia}
                        className="story-range"
                        aria-label={l("Energia", "Energy")}
                        onChange={(event) => setEnergia(Number(event.target.value))}
                      />
                    </div>

                    {liveFlowReading && (
                      <div
                        style={{
                          display: "flex",
                          alignItems: "center",
                          gap: 8,
                          padding: "8px 10px",
                          borderRadius: 12,
                          background: liveFlowReading.surfaceBg,
                          fontSize: 12.5,
                          fontWeight: 700,
                          color: liveFlowReading.accent,
                          transition: "background 220ms ease, color 220ms ease",
                        }}
                      >
                        <span
                          style={{
                            width: 8,
                            height: 8,
                            borderRadius: "50%",
                            background: liveFlowReading.accent,
                            flexShrink: 0,
                          }}
                        />
                        <span>{l(liveFlowReading.labelPt, liveFlowReading.labelEn)}</span>
                      </div>
                    )}
                  </div>

                  <div>
                    <p className="story-label">{l("Onde está sua mente agora?", "Where is your mind right now?")}</p>
                    <div className="story-choices cols-3">
                      {PRESENCE_CHOICES.map((choice) => (
                        <button
                          key={choice.id}
                          type="button"
                          className="story-choice compact"
                          aria-pressed={presenceState === choice.id}
                          onClick={() => {
                            tapHaptic();
                            setPresenceState(choice.id);
                          }}
                        >
                          <span>{choice.label}</span>
                        </button>
                      ))}
                    </div>
                  </div>

                  <div>
                    <p className="story-label">{l("O que mais combina com hoje? (opcional)", "What fits today? (optional)")}</p>
                    <div className="story-choices cols-2">
                      {FEELINGS.map((choice) => (
                        <button
                          key={choice.id}
                          type="button"
                          className="story-choice compact"
                          aria-pressed={feelings.includes(choice.id)}
                          onClick={() => {
                            tapHaptic();
                            setFeelings((cur) => toggle(cur, choice.id).slice(0, 3));
                          }}
                        >
                          {choice.label}
                        </button>
                      ))}
                    </div>
                  </div>
                </>
              )}

              {stepId === "energyMap" && (
                <>
                  <p className="story-eyebrow">{l("Sua energia", "Your energy")}</p>
                  <h1 className="story-title">
                    {l("O que te puxa para baixo e o que te recarrega?", "What drains you and what recharges you?")}
                  </h1>

                  <div>
                    <p className="story-label">{l("Costuma drenar", "Usually drains me")}</p>
                    <div className="story-choices cols-2">
                      {DRAINS.map((choice) => (
                        <button
                          key={choice.id}
                          type="button"
                          className="story-choice compact"
                          aria-pressed={drains.includes(choice.id)}
                          onClick={() => {
                            tapHaptic();
                            setDrains((cur) => toggle(cur, choice.id));
                          }}
                        >
                          {choice.label}
                        </button>
                      ))}
                    </div>
                  </div>

                  <div>
                    <p className="story-label">{l("Costuma recarregar", "Usually recharges me")}</p>
                    <div className="story-choices cols-2">
                      {RESTORERS.map((choice) => (
                        <button
                          key={choice.id}
                          type="button"
                          className="story-choice compact"
                          aria-pressed={restorers.includes(choice.id)}
                          onClick={() => {
                            tapHaptic();
                            setRestorers((cur) => toggle(cur, choice.id));
                          }}
                        >
                          {choice.label}
                        </button>
                      ))}
                    </div>
                  </div>
                </>
              )}

              {stepId === "blocker" && (
                <>
                  <p className="story-eyebrow">{l("Ritmo", "Pace")}</p>
                  <h1 className="story-title">
                    {l("Onde você mais trava no dia a dia?", "Where do you get stuck most often?")}
                  </h1>
                  <div className="story-choices">
                    {BLOCKERS.map((choice) => (
                      <button
                        key={choice.id}
                        type="button"
                        className="story-choice"
                        aria-pressed={blocker === choice.id}
                        onClick={() => handleSelectBlocker(choice.id)}
                      >
                        <span>{choice.label}</span>
                        {choice.hint && <span className="hint">{choice.hint}</span>}
                      </button>
                    ))}
                  </div>
                  <p className="story-auto-hint">
                    {l("1 toque já vai para a próxima", "1 tap moves right ahead")}
                  </p>
                </>
              )}

              {stepId === "focus" && (
                <>
                  <p className="story-eyebrow">{l("Direção", "Direction")}</p>
                  <h1 className="story-title">
                    {l("O que você mais quer viver com a Airia?", "What do you want most from Airia?")}
                  </h1>
                  <div className="story-choices">
                    {APP_FOCUS_CHOICES.map((choice) => (
                      <button
                        key={choice.id}
                        type="button"
                        className="story-choice"
                        aria-pressed={appFocus === choice.id}
                        onClick={() => handleSelectFocus(choice.id)}
                      >
                        <span>{choice.label}</span>
                        {choice.hint && <span className="hint">{choice.hint}</span>}
                      </button>
                    ))}
                  </div>
                  <p className="story-auto-hint">
                    {l("1 toque já vai para a última pergunta", "1 tap moves to the last step")}
                  </p>
                </>
              )}

              {stepId === "goal" && (
                <>
                  <p className="story-eyebrow">{l("Primeiro passo real", "First real step")}</p>
                  <h1 className="story-title">
                    {l("Qual objetivo você quer tirar do papel?", "Which goal do you want to bring to life?")}
                  </h1>

                  <div className="story-choices cols-2">
                    {GOAL_SHORTCUTS.map((choice) => (
                      <button
                        key={choice.id}
                        type="button"
                        className="story-choice compact"
                        aria-pressed={goalTitles.includes(choice.id)}
                        onClick={() => toggleGoal(choice.id)}
                      >
                        {choice.label}
                      </button>
                    ))}
                  </div>

                  <div style={{ display: "flex", gap: 8 }}>
                    <input
                      type="text"
                      className="story-input"
                      value={freeGoal}
                      maxLength={120}
                      placeholder={l("Ou escreva o seu objetivo...", "Or write your own goal...")}
                      onChange={(event) => setFreeGoal(event.target.value)}
                      onKeyDown={(event) => {
                        if (event.key === "Enter") {
                          event.preventDefault();
                          commitFreeGoal();
                        }
                      }}
                    />
                    {freeGoal.trim().length >= 3 && (
                      <button
                        type="button"
                        onClick={commitFreeGoal}
                        className="story-choice compact"
                        style={{ flexShrink: 0, fontWeight: 800, padding: "0 14px" }}
                      >
                        +
                      </button>
                    )}
                  </div>

                  <div>
                    <p className="story-label">
                      {l("Intenção de hoje (opcional)", "Today's intention (optional)")}
                    </p>
                    <input
                      type="text"
                      className="story-input"
                      value={dailyIntention}
                      maxLength={140}
                      placeholder={l("Ex.: Leveza e foco no presente", "E.g.: Calm focus in the present")}
                      onChange={(event) => setDailyIntention(event.target.value)}
                    />
                  </div>

                  {saveError && <div className="story-error" role="alert">{saveError}</div>}
                </>
              )}
            </motion.div>
          </AnimatePresence>
        )}
      </div>

      {!saving && (
        <div className="story-foot">
          {stepId === "identity" && (
            <button
              type="button"
              className="story-cta"
              disabled={!canContinueIdentity}
              onClick={() => {
                tapHaptic();
                goNext();
              }}
            >
              {l("Continuar", "Continue")}
            </button>
          )}

          {stepId === "cycle" && (
            <>
              <button
                type="button"
                className="story-cta"
                disabled={!cycleStart}
                onClick={() => {
                  tapHaptic();
                  goNext("female");
                }}
              >
                {l("Continuar", "Continue")}
              </button>
              <button type="button" className="story-skip" onClick={handleSkipCycle}>
                {l("Prefiro não acompanhar agora", "Skip for now")}
              </button>
            </>
          )}

          {stepId === "wellbeing" && (
            <button
              type="button"
              className="story-cta"
              onClick={() => {
                tapHaptic();
                goNext();
              }}
            >
              {l("Continuar", "Continue")}
            </button>
          )}

          {stepId === "energyMap" && (
            <>
              <button
                type="button"
                className="story-cta"
                onClick={() => {
                  tapHaptic();
                  goNext();
                }}
              >
                {drains.length + restorers.length > 0
                  ? l(`Continuar (${drains.length + restorers.length})`, `Continue (${drains.length + restorers.length})`)
                  : l("Continuar", "Continue")}
              </button>
              {drains.length + restorers.length === 0 && (
                <button
                  type="button"
                  className="story-skip"
                  onClick={() => {
                    tapHaptic();
                    goNext();
                  }}
                >
                  {l("Pular", "Skip")}
                </button>
              )}
            </>
          )}

          {stepId === "goal" && (
            <>
              <button
                type="button"
                className="story-cta"
                onClick={() => void finishAndPersist(false)}
              >
                {goalTitles.length > 0 || freeGoal.trim().length >= 3
                  ? l("Criar e entrar na Airia", "Create & enter Airia")
                  : l("Entrar na Airia", "Enter Airia")}
              </button>
              {(goalTitles.length > 0 || freeGoal.trim().length >= 3) && (
                <button
                  type="button"
                  className="story-skip"
                  onClick={() => void finishAndPersist(true)}
                >
                  {l("Escolher objetivo depois", "Pick a goal later")}
                </button>
              )}
            </>
          )}
        </div>
      )}
    </div>
  );
}
