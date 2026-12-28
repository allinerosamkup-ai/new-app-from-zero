import { useEffect, useMemo, useRef, useState, type CSSProperties } from "react";
import { Navigate, useNavigate } from "react-router-dom";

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
  flagFirstDayTourPending,
  saveDailyIntentionLocal,
} from "../features/aura/presence-flow";
import {
  CYCLE_LENGTH_CHOICES,
  SEX_CHOICES,
  STORY_STEPS,
  nextStoryStep,
  shouldAutoAdvance,
  type StoryStepId,
} from "../features/story-onboarding/steps";
import "../features/story-onboarding/story.css";
import { AiLoading } from "../components/airia/AiLoading";
import { supabase } from "../lib/supabase";
import { clearPendingOnboarding, loadPendingOnboarding, savePendingOnboarding } from "../features/story-onboarding/pending";
export { PENDING_ONBOARDING_KEY, clearPendingOnboarding, hasPendingOnboarding, loadPendingOnboarding, savePendingOnboarding, type PendingOnboardingDraft } from "../features/story-onboarding/pending";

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



/**
 * Onboarding em 10 passos (Stitch 14–23), inline onde a folha
 * compartilhada conflita: transição só de cor, sem terracota.
 * Intenção cedo (passo 3, logo após o objetivo); passo de escolha única
 * (objetivo, momento de vida) avança sozinho ao tocar, com o botão
 * Continuar mantido como alternativa; micro-recompensa no meio (passo 6)
 * devolve o que já foi respondido antes de seguir.
 * Nome/sexo/ciclo ficam recolhidos e opcionais no passo 1, explicados em
 * linguagem simples, e mapeados no salvamento real existente (perfil, 1º
 * check-in, objetivo, conclusão/trial) ou no rascunho pending sem conta.
 */
const C = {
  bg: "#FEF8F6",
  ink: "#1D1B1A",
  variant: "#57423D",
  sage: "#C98A9B",
  sagePositive: "#D8B7C8",
  mint: "#D8F0DF",
  onMint: "#7A4658",
  pinkSoft: "#FFD9DE",
  onPink: "#51212B",
  low: "#F8F2F0",
  container: "#F2EDEB",
  outlineVariant: "#DEC0B9",
} as const;
const colorTransition =
  "background-color 200ms ease, border-color 200ms ease, color 200ms ease, opacity 200ms ease";

/** Ordem única dos 10 passos: a mesma de features/story-onboarding/steps. */
const STEPS = STORY_STEPS;
type StepId = StoryStepId;

/** Tempo para a escolha aparecer marcada antes de avançar sozinho. */
const AUTO_ADVANCE_DELAY_MS = 350;

const OBJECTIVES = [
  { id: "manifestar", label: "Manifestar", labelEn: "Manifest", hint: "Alinhar meu estado ao que desejo atrair", hintEn: "Align my state with what I want to attract", icon: "sparkles", appFocus: "manifest_goals", goalTitle: "Manifestar a partir do meu estado" },
  { id: "energia", label: "Energia", labelEn: "Energy", hint: "Ter mais disposição e vitalidade nos dias", hintEn: "Have more drive and vitality in my days", icon: "bolt", appFocus: "restore_energy", goalTitle: "Ter mais energia e disposição nos dias" },
  { id: "foco", label: "Foco", labelEn: "Focus", hint: "Sustentar clareza mental sem dispersão", hintEn: "Sustain mental clarity without scattering", icon: "target", appFocus: "presence_flow", goalTitle: "Sustentar foco e clareza mental" },
  { id: "equilibrio", label: "Equilíbrio", labelEn: "Balance", hint: "Atravessar altos e baixos com mais calma", hintEn: "Move through highs and lows more calmly", icon: "spa", appFocus: "understand_rhythm", goalTitle: "Atravessar altos e baixos com equilíbrio" },
] as const;

const EMOTIONS = ["Esperançosa", "Serena", "Cansada", "Ansiosa", "Animada", "Pensativa"];
const SLEEP_QUALITY = [
  { value: 1, desc: "1 · Muito ruim", descEn: "1 · Very poor" },
  { value: 2, desc: "2 · Leve", descEn: "2 · Light" },
  { value: 3, desc: "3 · Regular", descEn: "3 · Fair" },
  { value: 4, desc: "4 · Bom", descEn: "4 · Good" },
  { value: 5, desc: "5 · Profundo", descEn: "5 · Deep" },
];
const SLEEP_HOURS = ["Menos de 5h", "5h a 6h", "6h a 7h", "7h a 8h", "8h ou mais"];
const LIFE_MOMENTS = [
  { id: "transicao", label: "Transição", labelEn: "Transition", hint: "Mudando de rota ou fechando um ciclo", hintEn: "Changing course or closing a cycle" },
  { id: "construcao", label: "Construção", labelEn: "Building", hint: "Dando forma a novos projetos e metas", hintEn: "Shaping new projects and goals" },
  { id: "sobrecarga", label: "Sobrecarga", labelEn: "Overload", hint: "Muitas demandas ao mesmo tempo", hintEn: "Many demands at the same time" },
  { id: "recomeco", label: "Recomeço", labelEn: "Restart", hint: "Respirando fundo para começar de novo", hintEn: "Taking a deep breath to start again" },
  { id: "estabilidade", label: "Estabilidade", labelEn: "Stability", hint: "Colhendo calma e constância no dia a dia", hintEn: "Harvesting calm and constancy day to day" },
] as const;
const WEIGHS = [
  { label: "Trabalho", labelEn: "Work", icon: "work" },
  { label: "Relações", labelEn: "Relationships", icon: "group" },
  { label: "Finanças", labelEn: "Finances", icon: "wallet" },
  { label: "Corpo", labelEn: "Body", icon: "body" },
  { label: "Mente acelerada", labelEn: "Racing mind", icon: "mind" },
  { label: "Solidão", labelEn: "Loneliness", icon: "person" },
  { label: "Falta de tempo", labelEn: "Lack of time", icon: "schedule" },
  { label: "Cobrança", labelEn: "Pressure", icon: "balance" },
] as const;
const WANT_FEEL = ["Calma", "Leveza", "Confiança", "Energia", "Presença", "Clareza", "Segurança", "Gratidão"];
const INTENTION_SUGGESTIONS = [
  "Sustentar minha energia acima de 7",
  "Confiar no meu ritmo sem pressa",
  "Atrair clareza para minhas decisões",
];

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

function BlobMascot({ width = 208, height = 192, happy = false }: { width?: number; height?: number; happy?: boolean }) {
  return (
    <div style={{ width, height, display: "flex", alignItems: "center", justifyContent: "center", flexShrink: 0 }} aria-hidden="true">
      <svg viewBox="0 0 220 200" style={{ width: "100%", height: "100%" }}>
        <circle cx="110" cy="100" r="88" fill="#D8F0DF" opacity="0.55" />
        <circle cx="110" cy="100" r="72" fill="#D8F0DF" opacity="0.85" />
        <path d="M 38 56 L 42 46 L 46 56 L 56 60 L 46 64 L 42 74 L 38 64 L 28 60 Z" fill="#D8B7C8" />
        <path d="M 176 44 L 179 37 L 182 44 L 189 47 L 182 50 L 179 57 L 176 50 L 169 47 Z" fill="#D8B7C8" />
        <path d="M 110 28 C 152 28, 182 60, 182 104 C 182 146, 154 162, 110 162 C 66 162, 38 146, 38 104 C 38 60, 68 28, 110 28 Z" fill="#FFFDF9" stroke="#D8B7C8" strokeWidth="3" />
        <ellipse cx="68" cy="110" rx="14" ry="8.5" fill="#FDB2BF" opacity="0.9" />
        <ellipse cx="152" cy="110" rx="14" ry="8.5" fill="#FDB2BF" opacity="0.9" />
        {happy ? (
          <>
            <path d="M 78 92 Q 86 82 94 92" fill="none" stroke="#1D1B1A" strokeWidth="3.5" strokeLinecap="round" />
            <path d="M 126 92 Q 134 82 142 92" fill="none" stroke="#1D1B1A" strokeWidth="3.5" strokeLinecap="round" />
          </>
        ) : (
          <>
            <circle cx="86" cy="90" r="4.5" fill="#1D1B1A" />
            <circle cx="134" cy="90" r="4.5" fill="#1D1B1A" />
          </>
        )}
        <path d="M 98 108 Q 110 120 122 108" fill="none" stroke="#1D1B1A" strokeWidth="3.5" strokeLinecap="round" />
      </svg>
    </div>
  );
}

function ChoiceIcon({ name, color }: { name: string; color: string }) {
  const common = {
    width: 26,
    height: 26,
    viewBox: "0 0 24 24",
    fill: "none",
    stroke: color,
    strokeWidth: 1.9,
    strokeLinecap: "round" as const,
    strokeLinejoin: "round" as const,
    "aria-hidden": true,
    style: { flexShrink: 0, transition: colorTransition },
  };
  switch (name) {
    case "sparkles":
      return (<svg {...common}><path d="M12 3l1.8 5.2L19 10l-5.2 1.8L12 17l-1.8-5.2L5 10l5.2-1.8L12 3Z" /><path d="M19 15l.8 2.2L22 18l-2.2.8L19 21l-.8-2.2L16 18l2.2-.8L19 15Z" /></svg>);
    case "bolt":
      return (<svg {...common}><path d="M13 2 4 14h6l-1 8 9-12h-6l1-8Z" /></svg>);
    case "target":
      return (<svg {...common}><circle cx="12" cy="12" r="9" /><circle cx="12" cy="12" r="5" /><circle cx="12" cy="12" r="1" fill={color} /></svg>);
    case "spa":
      return (<svg {...common}><path d="M12 21c-4 0-7-3-7-7 3 0 5 1 7 3 2-2 4-3 7-3 0 4-3 7-7 7Z" /><path d="M12 17c0-4 1-8 4-11 1 4 0 8-4 11Z" /></svg>);
    case "work":
      return (<svg {...common}><rect x="3" y="7" width="18" height="13" rx="2" /><path d="M8 7V5a2 2 0 0 1 2-2h4a2 2 0 0 1 2 2v2" /></svg>);
    case "group":
      return (<svg {...common}><circle cx="9" cy="8" r="3.5" /><path d="M2.5 20c0-3.6 2.9-6 6.5-6s6.5 2.4 6.5 6" /><path d="M16 5a3.5 3.5 0 0 1 0 6.6M18.5 14.4c1.8.9 3 2.8 3 5.6" /></svg>);
    case "wallet":
      return (<svg {...common}><path d="M3 7a2 2 0 0 1 2-2h13a1 1 0 0 1 1 1v2" /><path d="M3 7v10a2 2 0 0 0 2 2h15a1 1 0 0 0 1-1v-8a1 1 0 0 0-1-1H5a2 2 0 0 1-2-2Z" /><circle cx="16.5" cy="14" r="1" fill={color} /></svg>);
    case "body":
      return (<svg {...common}><circle cx="13" cy="4.5" r="1.8" /><path d="M13 8l-3 5 3 3v5M10 13l-4 2M13 16l4 3" /></svg>);
    case "mind":
      return (<svg {...common}><path d="M9 3a4 4 0 0 0-4 4c-1.7.6-3 2.2-3 4.2C2 13.6 3.2 15.4 5 16v2a3 3 0 0 0 3 3h1V3Z" /><path d="M15 3a4 4 0 0 1 4 4c1.7.6 3 2.2 3 4.2 0 2.4-1.2 4.2-3 4.8v2a3 3 0 0 1-3 3h-1V3Z" /></svg>);
    case "person":
      return (<svg {...common}><circle cx="12" cy="8" r="4" /><path d="M4 21c0-4 3.6-7 8-7s8 3 8 7" /></svg>);
    case "schedule":
      return (<svg {...common}><circle cx="12" cy="12" r="9" /><path d="M12 7v5l3 2" /></svg>);
    case "balance":
      return (<svg {...common}><path d="M12 3v18M5 21h14M12 6H5m7 0h7" /><path d="M5 6l-2.5 6a3.5 3.5 0 0 0 5 0L5 6ZM19 6l-2.5 6a3.5 3.5 0 0 0 5 0L19 6Z" /></svg>);
    default:
      return null;
  }
}

/**
 * Micro-recompensa do meio do fluxo (passo 6 de 10): devolve, em linguagem
 * simples, o que a pessoa já respondeu — primeiro ponto de humor/energia e
 * a intenção guardada — para ela sentir progresso antes de continuar.
 * Só repete respostas dela; não inventa leitura nenhuma.
 */
export function MidOnboardingReward({
  humor,
  energia,
  intention,
}: {
  humor: number;
  energia: number;
  intention: string;
}) {
  const l = useLocalizedCopy();
  const trimmedIntention = intention.trim();
  // Intenção longa não vira parede de texto no cartão: só confirma que guardou.
  const shownIntention = trimmedIntention.length <= 80 ? trimmedIntention : "";
  return (
    <section
      role="status"
      aria-live="polite"
      style={{
        background: C.mint, color: C.onMint, borderRadius: 24, padding: "16px 20px",
        display: "flex", alignItems: "flex-start", gap: 12, transition: colorTransition,
      }}
    >
      <span
        aria-hidden="true"
        style={{
          width: 28, height: 28, borderRadius: 999, flexShrink: 0,
          display: "inline-flex", alignItems: "center", justifyContent: "center",
          background: C.sage, color: "#FFFFFF", fontSize: 15, fontWeight: 800,
        }}
      >
        ✓
      </span>
      <span style={{ display: "flex", flexDirection: "column", gap: 4, minWidth: 0 }}>
        <span style={{ fontSize: 16, fontWeight: 800, lineHeight: "22px" }}>
          {l("Você já está na metade", "You are already halfway")}
        </span>
        <span style={{ fontSize: 14, lineHeight: "21px", overflowWrap: "anywhere" }}>
          {l(
            `Seu primeiro ponto já existe: humor ${humor} · energia ${energia}.`,
            `Your first point already exists: mood ${humor} · energy ${energia}.`,
          )}{" "}
          {shownIntention
            ? l(`Sua intenção ficou guardada: “${shownIntention}”.`, `Your intention is saved: “${shownIntention}”.`)
            : trimmedIntention
              ? l("Sua intenção ficou guardada.", "Your intention is saved.")
              : l("Faltam só alguns passos para ver seu retrato.", "Only a few steps left to see your portrait.")}
        </span>
      </span>
    </section>
  );
}

export default function StoryOnboardingPage() {
  const l = useLocalizedCopy();
  const navigate = useNavigate();
  const { hydrated, state, refreshData, setName: setStoreName } = useAuraStore();
  const [draft] = useState(loadPendingOnboarding);

  const [stepId, setStepId] = useState<StepId>(draft ? "invite" : "welcome");

  // Recolhidos no passo 1 (função preservada, sem apagar campo nenhum)
  const [name, setName] = useState(() => draft?.name || (state.name && state.name !== "Você" ? state.name : ""));
  const [sex, setSex] = useState<"female" | "male" | null>(
    draft ? draft.sex : state.biologicalSex === "female" || state.biologicalSex === "male" ? state.biologicalSex : null,
  );
  const [cycleStart, setCycleStart] = useState<string>(draft?.cycleStart ?? state.cycleStart ?? "");
  const [cycleLength, setCycleLength] = useState<number>(draft?.cycleLength ?? state.cycleLength ?? 28);
  const [cycleSkipped, setCycleSkipped] = useState(draft?.cycleSkipped ?? false);

  // Respostas dos 10 passos Stitch
  const [objective, setObjective] = useState<(typeof OBJECTIVES)[number]>(OBJECTIVES.find(o=>o.id===draft?.objectiveId) ?? OBJECTIVES[0]);
  const [humor, setHumor] = useState(draft?.humor ?? 7);
  const [energia, setEnergia] = useState(draft?.energia ?? 6);
  const [emotions, setEmotions] = useState<string[]>(draft?.emotions ?? []);
  const [sleepQuality, setSleepQuality] = useState(draft?.sleepQuality ?? 4);
  const [sleepHours, setSleepHours] = useState(draft?.sleepHours ?? "6h a 7h");
  const [lifeMoment, setLifeMoment] = useState<(typeof LIFE_MOMENTS)[number]>(LIFE_MOMENTS.find(m=>m.id===draft?.lifeMomentId) ?? LIFE_MOMENTS[0]);
  const [weighs, setWeighs] = useState<string[]>(draft?.weighs ?? []);
  const [wantFeel, setWantFeel] = useState<string[]>(draft?.wantFeel ?? []);
  const [intention, setIntention] = useState(draft?.intention ?? "");
  const [plan, setPlan] = useState<"annual" | "monthly">(draft?.plan ?? "annual");

  const [saving, setSaving] = useState(false);
  const [savingLabel, setSavingLabel] = useState("");
  const [saveError, setSaveError] = useState<string | null>(null);

  const startedRef = useRef(false);
  const autoAdvanceTimerRef = useRef<number | null>(null);
  const stepIdRef = useRef(stepId);
  useEffect(() => { stepIdRef.current = stepId; }, [stepId]);
  const confirmedGoalsRef = useRef(new Set<string>());
  const checkinSavedRef = useRef(false);
  const todayIso = useMemo(() => getLocalDateKey(), []);
  const currentIndex = STEPS.indexOf(stepId);

  useEffect(() => {
    if (startedRef.current) return;
    startedRef.current = true;
    trackEvent("story_onboarding_started", {});
  }, []);

  const cancelAutoAdvance = () => {
    if (autoAdvanceTimerRef.current !== null) {
      window.clearTimeout(autoAdvanceTimerRef.current);
      autoAdvanceTimerRef.current = null;
    }
  };

  useEffect(() => cancelAutoAdvance, []);

  const goNext = () => {
    cancelAutoAdvance();
    tapHaptic();
    const next = nextStoryStep(stepId);
    if (next) setStepId(next);
  };
  const goBack = () => {
    cancelAutoAdvance();
    tapHaptic();
    if (currentIndex === 0) navigate("/");
    else setStepId(STEPS[currentIndex - 1]);
  };

  /**
   * Escolha única: mostra a opção marcada por um instante e avança.
   * Tocar em outra opção reinicia o tempo; avançar/voltar na mão cancela,
   * e o avanço só acontece se a pessoa ainda estiver no mesmo passo —
   * nunca pula um passo por cima de uma ação manual.
   */
  const scheduleAutoAdvance = (fromStep: StepId) => {
    if (!shouldAutoAdvance(fromStep)) return;
    cancelAutoAdvance();
    autoAdvanceTimerRef.current = window.setTimeout(() => {
      autoAdvanceTimerRef.current = null;
      if (stepIdRef.current !== fromStep) return;
      const next = nextStoryStep(fromStep);
      if (next) setStepId(next);
    }, AUTO_ADVANCE_DELAY_MS);
  };

  const liveCyclePreview = useMemo(() => {
    if (sex !== "female" || cycleSkipped || !cycleStart || !/^\d{4}-\d{2}-\d{2}$/.test(cycleStart)) return null;
    const elapsed = daysSinceISO(cycleStart, new Date(`${todayIso.slice(0, 10)}T12:00:00Z`));
    if (elapsed < 0 || elapsed > 120) return null;
    const cycleDay = elapsed + 1;
    return { cycleDay, phase: computeCyclePhase(cycleDay, cycleLength || 28) };
  }, [sex, cycleSkipped, cycleStart, cycleLength, todayIso]);

  const finishAndPersist = async (chosenPlan: "annual" | "monthly" | null) => {
    if (saving) return;
    setSaveError(null);
    setSaving(true);
    const trimmedName = name.trim();
    const trimmedIntention = intention.trim();
    const validCycleStart =
      sex === "female" && !cycleSkipped && /^\d{4}-\d{2}-\d{2}$/.test(cycleStart) ? cycleStart : null;
    const validCycleLength = sex === "female" && !cycleSkipped && validCycleStart ? cycleLength : null;
    const sleepDesc = SLEEP_QUALITY.find((item) => item.value === sleepQuality)?.desc ?? `${sleepQuality}`;
    const contextParts = [
      `Objetivo principal: ${objective.label}`,
      `Momento de vida: ${lifeMoment.label}`,
      `Sono: ${sleepDesc} · ${sleepHours}`,
      weighs.length ? `O que mais pesa: ${weighs.join(", ")}` : "",
      wantFeel.length ? `Quer sentir: ${wantFeel.join(", ")}` : "",
      trimmedIntention ? `Intenção: ${trimmedIntention}` : "",
    ].filter(Boolean);

    // Sem conta ainda: guarda tudo no aparelho e leva ao cadastro/login.
    // Ao voltar autenticada, o rascunho restaura no passo 10 e salva de verdade.
    savePendingOnboarding({
      name: trimmedName, sex, cycleStart, cycleLength, cycleSkipped,
      objectiveId: objective.id, humor, energia, emotions, sleepQuality, sleepHours,
      lifeMomentId: lifeMoment.id, weighs, wantFeel, intention: trimmedIntention,
      plan: chosenPlan, savedAt: new Date().toISOString(),
    });
    if (trimmedName) setStoreName(trimmedName);
    const sessionResult = await withTimeout(
      supabase.auth.getSession().catch(() => ({ data: { session: null } })),
      8000,
    );
    const session = sessionResult?.data.session ?? null;
    if (!session) {
      setSaving(false);
      navigate("/login?tab=criar&from=onboarding");
      return;
    }

    try {
      setSavingLabel(l("Salvando seu perfil e seu ponto inicial...", "Saving your profile and your first point..."));
      const profilePromise = persistStoryProfile({
        post: api.post,
        operational: {
          // O que mais pesa vira os bloqueadores reais do perfil operacional.
          blockers: weighs.slice(0, 8),
          drains: weighs,
          restorers: wantFeel,
          appFocus: objective.appFocus,
          listPreference: objective.id === "foco" ? "one_at_a_time" : "whole_picture",
          primaryGoal: objective.goalTitle,
        },
        traits: {
          fullName: trimmedName || undefined,
          biologicalSex: sex,
          cycleStart: validCycleStart,
          cycleLength: validCycleLength,
          medicationCurrentlyUsing: false,
          priorDiagnoses: [],
          supportGoals: [objective.label, ...wantFeel].slice(0, 6),
          currentFeeling: emotions.join(", ") || undefined,
          mainEnergyPressure: contextParts.join(" · "),
        },
      });

      // 1º check-in real: primeiro ponto do gráfico Humor × Energia.
      let checkinPromise: Promise<unknown> = Promise.resolve();
      if (!checkinSavedRef.current) {
        const checkinPayload: Record<string, unknown> = {
          localDate: todayIso,
          checkinSlot: resolveCurrentSlot(),
          moodScore: humor,
          energyScore: energia,
          emotions: emotions.length > 0 ? emotions : [humor >= 7 ? "Em paz" : humor <= 4 ? "Cansada" : "Equilibrada"],
          factors: [...weighs.slice(0, 4), `Sono ${sleepDesc} · ${sleepHours}`, lifeMoment.label],
          source: "screen",
          signalMetadata: { surface: "screen" },
        };
        if (liveCyclePreview) {
          checkinPayload.cycleDay = liveCyclePreview.cycleDay;
          checkinPayload.menstrualPhase = liveCyclePreview.phase.key;
        }
        checkinPromise = api.post("/checkins", checkinPayload).then(() => {
          checkinSavedRef.current = true;
        });
      }

      if (trimmedIntention) saveDailyIntentionLocal(todayIso, trimmedIntention);

      // Objetivo real a partir do card escolhido, desdobrado pelo motor de IA.
      setSavingLabel(l("Guardando tudo e desdobrando seu objetivo...", "Saving everything and breaking your goal into steps..."));
      const preview = await withTimeout(
        api.post("/objectives/preview-breakdown", {
          title: objective.goalTitle,
          mode: "create",
          description: contextParts.join(" · "),
          userContext: { mood: humor, energy: energia },
        }).catch(() => null),
        8500,
      ) as {
        steps?: Array<{ title?: string; stepKind?: "action" | "choice"; options?: string[] }>;
        subgoals?: Array<{ title?: string; stepKind?: "action" | "choice"; options?: string[] }>;
        summary?: string | null;
      } | null;
      const settled = await Promise.allSettled([profilePromise, checkinPromise]);
      const failed = settled.find((r): r is PromiseRejectedResult => r.status === "rejected");
      if (failed) throw failed.reason;
      const mapped = (preview?.steps ?? preview?.subgoals ?? [])
        .filter((item) => typeof item?.title === "string" && item.title.trim().length > 0)
        .slice(0, 5)
        .map((item) => ({
          title: String(item.title).trim(),
          ...(item.stepKind === "choice" && Array.isArray(item.options) && item.options.length >= 2
            ? { stepKind: "choice" as const, options: item.options.slice(0, 4) }
            : { stepKind: "action" as const }),
        }));
      await persistStoryGoals({
        plans: [{
          title: objective.goalTitle,
          steps: mapped,
          resultDefinition: trimmedIntention || preview?.summary?.trim() || null,
        }],
        confirmed: confirmedGoalsRef.current,
        post: api.post,
      });

      setSavingLabel(l("Abrindo sua Airia...", "Opening your Airia..."));
      await completeStoryOnboarding({
        body: {
          ...(trimmedName ? { fullName: trimmedName } : {}),
          ...(validCycleStart ? { cycleStart: validCycleStart } : {}),
          ...(validCycleLength ? { cycleLength: validCycleLength } : {}),
        },
      });

      if (chosenPlan) {
        try { window.localStorage.setItem("airia.onboardingPlanChoice", chosenPlan); } catch { /* sem storage */ }
      }
      flagFirstDayTourPending();
      successHaptic();
      trackEvent("story_onboarding_completed", {
        sex: sex ?? "unset",
        cycle_configured: Boolean(validCycleStart),
        objective: objective.id,
        life_moment: lifeMoment.id,
        plan_choice: chosenPlan ?? "later",
        has_intention: Boolean(trimmedIntention),
      });
      clearPendingOnboarding();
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

  if (
    hydrated
    && !draft
    && !saving
    && (state.onboardingDone || state.checkinHistory.length > 0 || state.goals.length > 0)
  ) {
    return <Navigate to="/home" replace />;
  }

  const titleStyle: CSSProperties = {
    margin: 0, fontSize: 32, fontWeight: 800, lineHeight: "38px", letterSpacing: "-0.5px", textWrap: "balance",
  };
  const subtitleStyle: CSSProperties = { margin: 0, fontSize: 14, lineHeight: "21px", color: C.variant, textWrap: "pretty" };
  const primaryStyle: CSSProperties = {
    width: "100%", minHeight: 52, display: "inline-flex", alignItems: "center", justifyContent: "center",
    background: C.sage, color: "#FFFFFF", border: "none", borderRadius: 999, padding: "14px 32px",
    fontFamily: "inherit", fontSize: 15, fontWeight: 700, lineHeight: "20px", letterSpacing: "0.1px",
    cursor: "pointer", boxShadow: "0 8px 20px rgba(201,138,155,0.28)", transition: colorTransition,
  };
  const chipStyle = (selected: boolean, big = false): CSSProperties => ({
    display: "inline-flex", alignItems: "center", gap: 8,
    padding: big ? "12px 20px" : "8px 16px",
    borderRadius: 999,
    background: selected ? C.mint : "#FFFFFF",
    color: selected ? C.onMint : C.ink,
    border: selected ? `2px solid ${C.sage}` : `1px solid ${C.outlineVariant}`,
    fontFamily: "inherit", fontSize: 15, fontWeight: 700, lineHeight: "20px",
    cursor: "pointer", transition: colorTransition,
  });
  const cardStyle = (selected: boolean): CSSProperties => ({
    width: "100%", boxSizing: "border-box", textAlign: "left",
    background: selected ? C.mint : "#FFFFFF",
    border: selected ? `2px solid ${C.sage}` : `1px solid ${C.outlineVariant}`,
    borderRadius: 24, padding: 20,
    display: "flex", alignItems: "center", justifyContent: "space-between", gap: 16,
    fontFamily: "inherit", color: C.ink, cursor: "pointer", transition: colorTransition,
  });
  const headWithMascot = (title: string, subtitle: string) => (
    <section style={{ display: "flex", alignItems: "center", justifyContent: "space-between", gap: 16 }}>
      <div style={{ display: "flex", flexDirection: "column", gap: 4 }}>
        <h1 style={titleStyle}>{title}</h1>
        <p style={subtitleStyle}>{subtitle}</p>
      </div>
      <BlobMascot width={80} height={80} />
    </section>
  );
  const checkMark = (selected: boolean) => (
    <span
      aria-hidden="true"
      style={{
        width: 24, height: 24, borderRadius: 999, flexShrink: 0,
        display: selected ? "inline-flex" : "none",
        alignItems: "center", justifyContent: "center",
        background: C.sage, color: "#FFFFFF", fontSize: 14, fontWeight: 800,
        transition: colorTransition,
      }}
    >
      ✓
    </span>
  );
  const inputStyle: CSSProperties = {
    width: "100%", boxSizing: "border-box", background: "#FFFFFF",
    border: `1px solid ${C.outlineVariant}`, borderRadius: 16, padding: "14px 16px",
    fontFamily: "inherit", fontSize: 16, lineHeight: "24px", color: C.ink, transition: colorTransition,
  };

  const zonePositive = humor >= 7 && energia >= 7;
  const resultText = l(
    `${zonePositive ? "Você está na zona positiva" : humor >= 7 ? "Você está entrando na zona positiva" : "Seu ponto de partida está registrado"}${wantFeel.length ? ` com intenção de ${wantFeel.slice(0, 2).join(" e ").toLowerCase()}` : ""}. Mesmo em dias de ${lifeMoment.label.toLowerCase()}, sua base já começa firme.`,
    `${zonePositive ? "You are in the positive zone" : humor >= 7 ? "You are entering the positive zone" : "Your starting point is recorded"}${wantFeel.length ? ` with an intention of ${wantFeel.slice(0, 2).join(" and ").toLowerCase()}` : ""}. Even in days of ${lifeMoment.labelEn.toLowerCase()}, your base already starts firm.`,
  );
  // Ponto do gráfico do passo 9: x em "Hoje", y pela média humor/energia (10 no topo).
  const pointY = 16 + (10 - (humor + energia) / 2) * 8.4;

  return (
    <div
      style={{
        minHeight: "100dvh", background: C.bg, color: C.ink,
        fontFamily: "'Nunito', sans-serif",
        display: "flex", justifyContent: "center",
      }}
    >
      <div
        style={{
          width: "100%", maxWidth: 448, minHeight: "100dvh", boxSizing: "border-box",
          padding: "32px 24px", display: "flex", flexDirection: "column",
          justifyContent: "space-between", gap: 32,
        }}
      >
        <div style={{ display: "flex", flexDirection: "column", gap: 32 }}>
          <header style={{ display: "flex", flexDirection: "column", gap: 16 }}>
            <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between" }}>
              <button
                type="button"
                aria-label={currentIndex === 0 ? l("Voltar", "Back") : l(`Voltar para passo ${currentIndex}`, `Back to step ${currentIndex}`)}
                onClick={goBack}
                disabled={saving}
                style={{
                  width: 44, height: 44, borderRadius: 999, border: "none", background: C.low, color: C.ink,
                  display: "inline-flex", alignItems: "center", justifyContent: "center",
                  cursor: "pointer", transition: colorTransition,
                }}
              >
                <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
                  <path d="M19 12H5" /><path d="m12 19-7-7 7-7" />
                </svg>
              </button>
              <span style={{ fontSize: 12, fontWeight: 600, lineHeight: "16px", letterSpacing: "0.2px", color: C.variant, fontVariantNumeric: "tabular-nums" }}>
                {l(`Passo ${currentIndex + 1} de 10`, `Step ${currentIndex + 1} of 10`)}
              </span>
              {stepId === "invite" ? (
                <span style={{ padding: "4px 12px", borderRadius: 999, background: C.pinkSoft, color: C.onPink, fontSize: 12, fontWeight: 600, lineHeight: "16px", letterSpacing: "0.2px", whiteSpace: "nowrap" }}>
                  {l("14 dias grátis", "14 days free")}
                </span>
              ) : (
                <div style={{ width: 44 }} aria-hidden="true" />
              )}
            </div>
            <div
              role="progressbar"
              aria-valuenow={(currentIndex + 1) * 10}
              aria-valuemin={0}
              aria-valuemax={100}
              aria-label={l(`Progresso do onboarding: passo ${currentIndex + 1} de 10`, `Onboarding progress: step ${currentIndex + 1} of 10`)}
              style={{ width: "100%", height: 8, background: C.container, borderRadius: 999, overflow: "hidden" }}
            >
              <div style={{ height: "100%", width: `${(currentIndex + 1) * 10}%`, background: C.sage, borderRadius: 999, transition: colorTransition }} />
            </div>
          </header>

          {saving ? (
            <main style={{ display: "flex", flexDirection: "column", alignItems: "center", textAlign: "center", gap: 24, paddingTop: 16 }}>
              <AiLoading english={l("pt", "en") === "en"} />
              <h1 style={{ ...titleStyle, textAlign: "center" }}>
                {savingLabel || l("Preparando seu espaço...", "Setting up your space...")}
              </h1>
            </main>
          ) : (
            <div key={stepId} style={{ display: "flex", flexDirection: "column", gap: 32 }}>
              {stepId === "welcome" && (
                <>
                  <main style={{ display: "flex", flexDirection: "column", alignItems: "center", textAlign: "center", gap: 32, paddingTop: 16 }}>
                    <BlobMascot width={208} height={192} happy />
                    <div style={{ display: "flex", flexDirection: "column", gap: 16 }}>
                      <h1 style={titleStyle}>{l("Vamos te conhecer", "Let's get to know you")}</h1>
                      <p style={{ ...subtitleStyle, fontSize: 16, lineHeight: "24px" }}>
                        {l(
                          "Em poucos passos leves, suas respostas já montam o primeiro retrato do seu estado. O que faz manifestar melhor é o estado de alegria: o Airia busca, todos os dias, a sua frequência da alegria.",
                          "In a few light steps, your answers already build the first portrait of your emotional state — so Airia starts alive with you from the first minute.",
                        )}
                      </p>
                    </div>
                  </main>
                  <details style={{ background: "#FFFFFF", border: `1px solid ${C.outlineVariant}`, borderRadius: 24, padding: "16px 20px" }}>
                    <summary style={{ cursor: "pointer", fontSize: 15, fontWeight: 700, lineHeight: "20px", color: C.sage }}>
                      {l("Seu nome, sexo e ciclo (opcional)", "Your name, sex and cycle (optional)")}
                    </summary>
                    <div style={{ display: "flex", flexDirection: "column", gap: 16, paddingTop: 16 }}>
                      <p style={{ margin: 0, fontSize: 13, lineHeight: "19px", color: C.variant }}>
                        {l(
                          "Tudo aqui é opcional: pode pular e continuar. O nome é só para te chamar do seu jeito. Sexo e ciclo servem para a Airia perceber se seu humor e sua energia mudam ao longo do mês. Sem isso, o app funciona igual — só não mostra a fase do ciclo. Você pode preencher ou mudar depois.",
                          "Everything here is optional: you can skip it and continue. Your name is just how we call you. Sex and cycle help Airia notice whether your mood and energy change through the month. Without them, the app works the same — it just does not show your cycle phase. You can add or change this later.",
                        )}
                      </p>
                      <label style={{ display: "flex", flexDirection: "column", gap: 4 }}>
                        <span style={{ fontSize: 12, fontWeight: 600, color: C.variant }}>{l("Como você quer ser chamada(o)?", "What should we call you?")}</span>
                        <input
                          type="text" value={name} maxLength={60} style={inputStyle}
                          placeholder={l("Seu nome ou apelido", "Your name or nickname")}
                          onChange={(event) => setName(event.target.value)}
                        />
                      </label>
                      <div>
                        <p style={{ margin: "0 0 8px", fontSize: 12, fontWeight: 600, color: C.variant }}>{l("Sexo (opcional)", "Sex (optional)")}</p>
                        <div style={{ display: "flex", gap: 8, flexWrap: "wrap" }}>
                          {SEX_CHOICES.map((choice) => (
                            <button
                              key={choice.id} type="button" aria-pressed={sex === choice.id}
                              className="airia-choice-chip airia-onb-choice" style={chipStyle(sex === choice.id)}
                              onClick={() => {
                                tapHaptic();
                                const chosen = choice.id as "female" | "male";
                                setSex(chosen);
                                if (chosen === "male") { setCycleStart(""); setCycleSkipped(true); }
                                else setCycleSkipped(false);
                              }}
                            >
                              {choice.id === "female" ? l("Feminino", "Female") : l("Masculino", "Male")}
                            </button>
                          ))}
                          <button
                            type="button" aria-pressed={sex === null}
                            className="airia-choice-chip airia-onb-choice" style={chipStyle(sex === null)}
                            onClick={() => {
                              tapHaptic();
                              setSex(null);
                              setCycleStart("");
                              setCycleSkipped(true);
                            }}
                          >
                            {l("Prefiro não informar", "Prefer not to say")}
                          </button>
                        </div>
                      </div>
                      {sex === "female" && (
                        <div style={{ display: "flex", flexDirection: "column", gap: 12 }}>
                          <label style={{ display: "flex", flexDirection: "column", gap: 4 }}>
                            <span style={{ fontSize: 12, fontWeight: 600, color: C.variant }}>
                              {l("Quando começou sua última menstruação? (opcional)", "When did your last period start? (optional)")}
                            </span>
                            <input
                              type="date" max={todayIso} value={cycleStart} style={inputStyle}
                              onChange={(event) => { setCycleStart(event.target.value); setCycleSkipped(false); }}
                            />
                          </label>
                          {liveCyclePreview && (
                            <p style={{ margin: 0, borderRadius: 16, padding: "10px 14px", background: C.mint, color: C.onMint, fontSize: 13, fontWeight: 700 }}>
                              {l(
                                `Hoje: dia ${liveCyclePreview.cycleDay} · fase ${liveCyclePreview.phase.labelPt.toLowerCase()}`,
                                `Today: day ${liveCyclePreview.cycleDay} · ${liveCyclePreview.phase.labelEn.toLowerCase()} phase`,
                              )}
                            </p>
                          )}
                          <div>
                            <p style={{ margin: "0 0 8px", fontSize: 12, fontWeight: 600, color: C.variant }}>
                              {l("Duração média do ciclo", "Typical cycle length")}
                            </p>
                            <div style={{ display: "flex", gap: 8, flexWrap: "wrap" }}>
                              {CYCLE_LENGTH_CHOICES.map((choice) => (
                                <button
                                  key={choice.id} type="button"
                                  aria-pressed={!cycleSkipped && cycleLength === choice.days}
                                  className="airia-choice-chip airia-onb-choice" style={chipStyle(!cycleSkipped && cycleLength === choice.days)}
                                  onClick={() => { tapHaptic(); setCycleLength(choice.days); setCycleSkipped(false); }}
                                >
                                  {choice.label}
                                </button>
                              ))}
                            </div>
                          </div>
                          <button
                            type="button" aria-pressed={cycleSkipped}
                            onClick={() => { tapHaptic(); setCycleStart(""); setCycleSkipped(true); }}
                            style={{ background: "none", border: "none", padding: 4, fontFamily: "inherit", fontSize: 13, fontWeight: 700, color: cycleSkipped ? C.sage : C.variant, cursor: "pointer", transition: colorTransition }}
                          >
                            {l("Pular o ciclo por enquanto", "Skip the cycle for now")}
                          </button>
                          {cycleSkipped && (
                            <p style={{ margin: 0, fontSize: 13, lineHeight: "19px", color: C.variant }}>
                              {l(
                                "Sem problema: seguimos sem o ciclo. Se quiser, você preenche depois.",
                                "No problem: we will continue without the cycle. You can add it later if you want.",
                              )}
                            </p>
                          )}
                        </div>
                      )}
                    </div>
                  </details>
                </>
              )}

              {stepId === "objective" && (
                <>
                  {headWithMascot(
                    l("Qual é seu objetivo principal?", "What is your main goal?"),
                    l("Toque em uma opção e a gente continua.", "Tap one option and we will continue."),
                  )}
                  <section style={{ display: "flex", flexDirection: "column", gap: 16 }} aria-label={l("Opções de objetivo principal", "Main goal options")}>
                    {OBJECTIVES.map((item) => {
                      const selected = objective.id === item.id;
                      return (
                        <button key={item.id} type="button" aria-pressed={selected} className="airia-choice-card" style={cardStyle(selected)} onClick={() => { tapHaptic(); setObjective(item); scheduleAutoAdvance("objective"); }}>
                          <span style={{ display: "flex", alignItems: "center", gap: 16 }}>
                            <ChoiceIcon name={item.icon} color={selected ? C.sage : C.variant} />
                            <span style={{ display: "flex", flexDirection: "column", gap: 4 }}>
                              <span style={{ fontSize: 18, fontWeight: 700, lineHeight: "24px" }}>{l(item.label, item.labelEn)}</span>
                              <span style={{ fontSize: 14, lineHeight: "21px", color: C.variant }}>{l(item.hint, item.hintEn)}</span>
                            </span>
                          </span>
                          {checkMark(selected)}
                        </button>
                      );
                    })}
                  </section>
                </>
              )}

              {stepId === "moodEnergy" && (
                <>
                  {headWithMascot(
                    l("Como você está hoje?", "How are you today?"),
                    l("Esse será o seu primeiro ponto no gráfico.", "This will be your first point on the chart."),
                  )}
                  <section style={{ display: "flex", flexDirection: "column", gap: 16 }}>
                    {([
                      { label: l("Humor", "Mood"), value: humor, set: setHumor, low: l("1 · Pesado", "1 · Heavy"), high: l("10 · Radiante", "10 · Radiant") },
                      { label: l("Energia", "Energy"), value: energia, set: setEnergia, low: l("1 · Esgotada", "1 · Drained"), high: l("10 · Vibrante", "10 · Vibrant") },
                    ]).map((row) => (
                      <label key={row.label} style={{ display: "flex", flexDirection: "column", gap: 8, background: "#FFFFFF", padding: 20, borderRadius: 24 }}>
                        <span style={{ display: "flex", alignItems: "center", justifyContent: "space-between" }}>
                          <span style={{ fontSize: 18, fontWeight: 700, lineHeight: "24px" }}>{row.label}</span>
                          <span style={{ fontSize: 22, fontWeight: 700, lineHeight: "28px", color: C.sage, fontVariantNumeric: "tabular-nums" }}>{row.value}</span>
                        </span>
                        <input
                          type="range" min={1} max={10} step={1} value={row.value}
                          aria-label={row.label}
                          onChange={(event) => row.set(Number(event.target.value))}
                          style={{ width: "100%", accentColor: C.sage, height: 8, cursor: "pointer" }}
                        />
                        <span style={{ display: "flex", alignItems: "center", justifyContent: "space-between", fontSize: 12, fontWeight: 600, color: C.variant }}>
                          <span>{row.low}</span><span>{row.high}</span>
                        </span>
                      </label>
                    ))}
                  </section>
                  <section style={{ display: "flex", flexDirection: "column", gap: 16 }}>
                    <p style={{ margin: 0, fontSize: 18, fontWeight: 700, lineHeight: "24px" }}>
                      {l("Emoções presentes", "Emotions present")}
                    </p>
                    <div style={{ display: "flex", flexWrap: "wrap", gap: 8 }}>
                      {EMOTIONS.map((emotion) => (
                        <button
                          key={emotion} type="button" aria-pressed={emotions.includes(emotion)}
                          className="airia-choice-chip airia-onb-choice" style={chipStyle(emotions.includes(emotion))}
                          onClick={() => { tapHaptic(); setEmotions((cur) => toggle(cur, emotion)); }}
                        >
                          {emotion}
                        </button>
                      ))}
                    </div>
                  </section>
                </>
              )}

              {stepId === "sleep" && (
                <>
                  {headWithMascot(
                    l("Como você tem dormido?", "How have you been sleeping?"),
                    l("O sono é um dos sinais mais fortes para prever sua energia.", "Sleep is one of the strongest signals to predict your energy."),
                  )}
                  <section style={{ background: "#FFFFFF", borderRadius: 24, padding: 20, display: "flex", flexDirection: "column", gap: 16 }}>
                    <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", gap: 8 }}>
                      <span style={{ fontSize: 18, fontWeight: 700, lineHeight: "24px" }}>{l("Qualidade do sono", "Sleep quality")}</span>
                      <span style={{ fontSize: 15, fontWeight: 700, color: C.sage }}>
                        {l(SLEEP_QUALITY.find((i) => i.value === sleepQuality)?.desc ?? "", SLEEP_QUALITY.find((i) => i.value === sleepQuality)?.descEn ?? "")}
                      </span>
                    </div>
                    <div style={{ display: "grid", gridTemplateColumns: "repeat(5, minmax(0, 1fr))", gap: 8 }}>
                      {SLEEP_QUALITY.map((item) => {
                        const selected = sleepQuality === item.value;
                        return (
                          <button
                            key={item.value} type="button" aria-pressed={selected}
                            aria-label={l(item.desc, item.descEn)} className="airia-choice-chip airia-onb-choice"
                            onClick={() => { tapHaptic(); setSleepQuality(item.value); }}
                            style={{
                              height: 48, borderRadius: 999,
                              background: selected ? C.mint : C.low,
                              color: selected ? C.onMint : C.ink,
                              border: selected ? `2px solid ${C.sage}` : `1px solid ${C.outlineVariant}`,
                              fontFamily: "inherit", fontSize: 15, fontWeight: 700,
                              cursor: "pointer", transition: colorTransition,
                            }}
                          >
                            {item.value}
                          </button>
                        );
                      })}
                    </div>
                    <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", fontSize: 12, fontWeight: 600, color: C.variant }}>
                      <span>{l("1 · Agitado", "1 · Restless")}</span>
                      <span>{l("5 · Reparador", "5 · Restorative")}</span>
                    </div>
                  </section>
                  <section style={{ display: "flex", flexDirection: "column", gap: 16 }}>
                    <p style={{ margin: 0, fontSize: 18, fontWeight: 700, lineHeight: "24px" }}>
                      {l("Horas aproximadas por noite", "Approximate hours per night")}
                    </p>
                    <div style={{ display: "flex", flexWrap: "wrap", gap: 8 }}>
                      {SLEEP_HOURS.map((hours) => (
                        <button
                          key={hours} type="button" aria-pressed={sleepHours === hours}
                          className="airia-choice-chip airia-onb-choice" style={chipStyle(sleepHours === hours)}
                          onClick={() => { tapHaptic(); setSleepHours(hours); }}
                        >
                          {hours}
                        </button>
                      ))}
                    </div>
                  </section>
                </>
              )}

              {stepId === "lifeMoment" && (
                <>
                  <MidOnboardingReward humor={humor} energia={energia} intention={intention} />
                  {headWithMascot(
                    l("Qual é seu momento de vida?", "What is your life moment?"),
                    l("Toque na fase que mais combina com seus dias agora e a gente continua.", "Tap the phase that best matches your days now and we will continue."),
                  )}
                  <section style={{ display: "flex", flexDirection: "column", gap: 16 }} aria-label={l("Opções de momento de vida", "Life moment options")}>
                    {LIFE_MOMENTS.map((item) => {
                      const selected = lifeMoment.id === item.id;
                      return (
                        <button key={item.id} type="button" aria-pressed={selected} className="airia-choice-card" style={cardStyle(selected)} onClick={() => { tapHaptic(); setLifeMoment(item); scheduleAutoAdvance("lifeMoment"); }}>
                          <span style={{ display: "flex", flexDirection: "column", gap: 4 }}>
                            <span style={{ fontSize: 18, fontWeight: 700, lineHeight: "24px" }}>{l(item.label, item.labelEn)}</span>
                            <span style={{ fontSize: 14, lineHeight: "21px", color: C.variant }}>{l(item.hint, item.hintEn)}</span>
                          </span>
                          {checkMark(selected)}
                        </button>
                      );
                    })}
                  </section>
                </>
              )}

              {stepId === "weighs" && (
                <>
                  {headWithMascot(
                    l("O que mais pesa hoje?", "What weighs most today?"),
                    l("Pode escolher mais de um. Isso ajuda a identificar quedas cedo.", "You can choose more than one. This helps spot drops early."),
                  )}
                  <section style={{ display: "flex", flexWrap: "wrap", gap: 8 }} aria-label={l("Fatores que mais pesam", "Factors that weigh most")}>
                    {WEIGHS.map((item) => {
                      const selected = weighs.includes(item.label);
                      return (
                        <button
                          key={item.label} type="button" aria-pressed={selected}
                          className="airia-choice-chip airia-onb-choice" style={chipStyle(selected, true)}
                          onClick={() => { tapHaptic(); setWeighs((cur) => toggle(cur, item.label)); }}
                        >
                          <ChoiceIcon name={item.icon} color={selected ? C.sage : C.variant} />
                          {l(item.label, item.labelEn)}
                        </button>
                      );
                    })}
                  </section>
                </>
              )}

              {stepId === "wantFeel" && (
                <>
                  {headWithMascot(
                    l("O que você quer sentir?", "What do you want to feel?"),
                    l("Escolha os sentimentos que quer cultivar nos próximos dias.", "Choose the feelings you want to cultivate in the coming days."),
                  )}
                  <section style={{ display: "flex", flexWrap: "wrap", gap: 8 }} aria-label={l("Sentimentos que quer cultivar", "Feelings to cultivate")}>
                    {WANT_FEEL.map((feeling) => (
                      <button
                        key={feeling} type="button" aria-pressed={wantFeel.includes(feeling)}
                        className="airia-choice-chip airia-onb-choice" style={chipStyle(wantFeel.includes(feeling), true)}
                        onClick={() => { tapHaptic(); setWantFeel((cur) => toggle(cur, feeling)); }}
                      >
                        {feeling}
                      </button>
                    ))}
                  </section>
                </>
              )}

              {stepId === "intention" && (
                <>
                  {headWithMascot(
                    l("Qual é a sua intenção?", "What is your intention?"),
                    l(
                      `Você escolheu ${objective.label.toLowerCase()}. Escreva em uma frase o que você quer, com suas palavras, ou toque em uma sugestão. Pode deixar em branco e continuar.`,
                      `You chose ${objective.labelEn.toLowerCase()}. Write what you want in one sentence, in your own words, or tap a suggestion. You can leave it blank and continue.`,
                    ),
                  )}
                  <section style={{ display: "flex", flexDirection: "column", gap: 16 }}>
                    <label style={{ display: "flex", flexDirection: "column", gap: 4 }}>
                      <span style={{ fontSize: 12, fontWeight: 600, lineHeight: "16px", letterSpacing: "0.2px", color: C.variant }}>
                        {l("Sua intenção inicial", "Your initial intention")}
                      </span>
                      <textarea
                        rows={4} value={intention} maxLength={280}
                        placeholder={l(
                          "Ex.: Quero viver este ciclo com calma, energia estável e presença...",
                          "E.g.: I want to live this cycle with calm, stable energy and presence...",
                        )}
                        onChange={(event) => setIntention(event.target.value)}
                        style={{ ...inputStyle, resize: "vertical" }}
                      />
                    </label>
                    <div style={{ display: "flex", flexDirection: "column", gap: 8 }}>
                      <span style={{ fontSize: 12, fontWeight: 600, lineHeight: "16px", letterSpacing: "0.2px", color: C.variant }}>
                        {l("Sugestões rápidas", "Quick suggestions")}
                      </span>
                      <div style={{ display: "flex", flexWrap: "wrap", gap: 8 }}>
                        {INTENTION_SUGGESTIONS.map((suggestion) => (
                          <button
                            key={suggestion} type="button"
                            aria-pressed={intention === suggestion}
                            className="airia-choice-chip airia-onb-choice" style={{ ...chipStyle(intention === suggestion), fontSize: 12, lineHeight: "16px", letterSpacing: "0.2px" }}
                            onClick={() => { tapHaptic(); setIntention(suggestion); }}
                          >
                            {suggestion}
                          </button>
                        ))}
                      </div>
                    </div>
                  </section>
                </>
              )}

              {stepId === "result" && (
                <>
                  <section style={{ display: "flex", flexDirection: "column", gap: 4 }}>
                    <h1 style={titleStyle}>{l("Seu primeiro retrato", "Your first portrait")}</h1>
                  </section>
                  <section className="story-result-reveal" style={{ display: "flex", flexDirection: "column", alignItems: "center", textAlign: "center", gap: 8 }}>
                    <div className="story-result-mascot"><BlobMascot width={144} height={128} happy /></div>
                    <p style={{ margin: 0, fontSize: 18, fontWeight: 700, lineHeight: "24px" }}>
                      {l("Seu Airia já nasce com você.", "Your Airia is born with you.")}
                    </p>
                    <p style={subtitleStyle}>{resultText}</p>
                  </section>
                  <section
                    aria-label={l("Gráfico inicial de humor e energia", "Initial mood and energy chart")}
                    style={{ background: "#FFFFFF", borderRadius: 24, padding: 20, display: "flex", flexDirection: "column", gap: 16, boxShadow: "0 8px 24px rgba(29,27,26,0.06)" }}
                  >
                    <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", gap: 8 }}>
                      <span style={{ fontSize: 16, fontWeight: 600, lineHeight: "22px" }}>
                        {l("Seu gráfico inicial", "Your initial chart")}
                      </span>
                      <span style={{ fontSize: 14, lineHeight: "21px", color: C.variant, fontVariantNumeric: "tabular-nums" }}>
                        {l(`Humor ${humor} · Energia ${energia}`, `Mood ${humor} · Energy ${energia}`)}
                      </span>
                    </div>
                    <svg className="story-result-chart" viewBox="0 0 320 140" style={{ width: "100%", height: "auto", overflow: "visible" }} role="img" aria-label={l(`Gráfico inicial com humor ${humor} e energia ${energia} hoje`, `Initial chart with mood ${humor} and energy ${energia} today`)}>
                      <rect x="24" y="16" width="286" height="44" rx="10" fill="#D8F0DF" />
                      <line x1="24" y1="60" x2="310" y2="60" stroke="#D8B7C8" strokeWidth="1.5" strokeDasharray="4 4" />
                      <line x1="24" y1="92" x2="310" y2="92" stroke="#EDE7E5" strokeWidth="1" />
                      <text x="14" y="24" textAnchor="end" fill="#57423D" fontSize="10" fontFamily="Nunito" fontWeight="600">10</text>
                      <text x="14" y="63" textAnchor="end" fill="#C98A9B" fontSize="10" fontFamily="Nunito" fontWeight="700">7</text>
                      <text x="14" y="95" textAnchor="end" fill="#57423D" fontSize="10" fontFamily="Nunito" fontWeight="500">4</text>
                      <path className="story-result-line" d={`M 38 ${pointY} C 90 ${pointY}, 150 ${Math.max(24, pointY - 10)}, 298 ${Math.max(24, pointY - 14)}`} fill="none" stroke="#D8B7C8" strokeWidth="2.5" strokeDasharray="5 4" strokeLinecap="round" />
                      <circle className="story-result-point" cx="38" cy={pointY} r="6.5" fill="#C98A9B" stroke="#FFFFFF" strokeWidth="2.5" />
                      <text x="38" y={Math.max(12, pointY - 14)} textAnchor="middle" fill="#C98A9B" fontSize="10" fontFamily="Nunito" fontWeight="800">
                        {l("Hoje · Seu 1º ponto", "Today · Your 1st point")}
                      </text>
                      <text x="38" y="124" textAnchor="middle" fill="#C98A9B" fontSize="10" fontFamily="Nunito" fontWeight="800">{l("Hoje", "Today")}</text>
                      <text x="130" y="124" textAnchor="middle" fill="#57423D" fontSize="10" fontFamily="Nunito" fontWeight="600">{l("Amanhã", "Tomorrow")}</text>
                      <text x="214" y="124" textAnchor="middle" fill="#57423D" fontSize="10" fontFamily="Nunito" fontWeight="600">{l("Dia 3", "Day 3")}</text>
                      <text x="298" y="124" textAnchor="middle" fill="#57423D" fontSize="10" fontFamily="Nunito" fontWeight="600">{l("Dia 7", "Day 7")}</text>
                    </svg>
                    <p style={{ margin: 0, fontSize: 14, lineHeight: "21px", color: C.variant }}>
                      {l(
                        `Fatores de atenção salvos: ${weighs.length ? weighs.join(" e ").toLowerCase() : "nenhum por enquanto"}${intention.trim() ? ` · Intenção: ${intention.trim()}` : wantFeel.length ? ` · Intenção: ${wantFeel.slice(0, 2).join(" e ").toLowerCase()}` : ""}.`,
                        `Saved attention factors: ${weighs.length ? weighs.join(" and ").toLowerCase() : "none for now"}${intention.trim() ? ` · Intention: ${intention.trim()}` : ""}.`,
                      )}
                    </p>
                  </section>
                </>
              )}

              {stepId === "invite" && (
                <>
                  <section style={{ display: "flex", flexDirection: "column", alignItems: "center", textAlign: "center", gap: 16 }}>
                    <BlobMascot width={144} height={128} happy />
                    <div style={{ display: "flex", flexDirection: "column", gap: 4 }}>
                      <h1 style={titleStyle}>
                        {l("Continue sua jornada por 14 dias grátis", "Continue your journey with 14 days free")}
                      </h1>
                      <p style={subtitleStyle}>
                        {l(
                          "Tudo o que você respondeu já está pronto no seu painel. Teste sem cobrança hoje.",
                          "Everything you answered is already ready in your dashboard. Try it with no charge today.",
                        )}
                      </p>
                    </div>
                  </section>
                  <section style={{ display: "flex", flexDirection: "column", gap: 16 }} aria-label={l("Escolha seu plano após o período grátis", "Choose your plan after the free period")}>
                    <button type="button" aria-pressed={plan === "annual"} className="airia-choice-card" style={cardStyle(plan === "annual")} onClick={() => { tapHaptic(); setPlan("annual"); }}>
                      <span style={{ display: "flex", flexDirection: "column", gap: 4 }}>
                        <span style={{ display: "flex", alignItems: "center", gap: 8 }}>
                          <span style={{ fontSize: 18, fontWeight: 700, lineHeight: "24px" }}>{l("Plano Anual", "Annual Plan")}</span>
                          <span style={{ padding: "4px 8px", borderRadius: 999, background: C.pinkSoft, color: C.onPink, fontSize: 12, fontWeight: 600, lineHeight: "16px", letterSpacing: "0.2px" }}>
                            {l("Economize 44%", "Save 44%")}
                          </span>
                        </span>
                        <span style={{ fontSize: 14, lineHeight: "21px", color: C.variant }}>
                          {l("14 dias grátis, depois R$ 199/ano", "14 days free, then R$ 199/year")}
                        </span>
                      </span>
                      <span style={{ fontSize: 22, fontWeight: 700, lineHeight: "28px", fontVariantNumeric: "tabular-nums", flexShrink: 0 }}>R$ 199</span>
                    </button>
                    <button
                      type="button" aria-pressed={plan === "monthly"}
                      className="airia-choice-card" style={{ ...cardStyle(plan === "monthly"), background: plan === "monthly" ? C.mint : C.low }}
                      onClick={() => { tapHaptic(); setPlan("monthly"); }}
                    >
                      <span style={{ display: "flex", flexDirection: "column", gap: 4 }}>
                        <span style={{ fontSize: 18, fontWeight: 700, lineHeight: "24px" }}>{l("Plano Mensal", "Monthly Plan")}</span>
                        <span style={{ fontSize: 14, lineHeight: "21px", color: C.variant }}>
                          {l("14 dias grátis, depois R$ 29,90/mês", "14 days free, then R$ 29.90/month")}
                        </span>
                      </span>
                      <span style={{ fontSize: 22, fontWeight: 700, lineHeight: "28px", fontVariantNumeric: "tabular-nums", flexShrink: 0 }}>R$ 29,90</span>
                    </button>
                  </section>
                  {saveError && (
                    <p role="alert" style={{ margin: 0, borderRadius: 16, padding: "12px 16px", background: "#FFDAD6", color: "#93000A", fontSize: 14, fontWeight: 600, lineHeight: "21px" }}>
                      {saveError}
                    </p>
                  )}
                </>
              )}
            </div>
          )}
        </div>

        {!saving && stepId !== "invite" && (
          <footer style={{ paddingTop: 32 }}>
            <button type="button" style={primaryStyle} onClick={goNext}>
              {stepId === "welcome" ? l("Começar", "Start") : l("Continuar", "Continue")}
            </button>
          </footer>
        )}
        {!saving && stepId === "invite" && (
          <footer style={{ display: "flex", flexDirection: "column", alignItems: "center", gap: 8, paddingTop: 32, textAlign: "center" }}>
            <button type="button" style={primaryStyle} onClick={() => void finishAndPersist(plan)}>
              {l("Começar 14 dias grátis", "Start 14 days free")}
            </button>
            <button
              type="button"
              onClick={() => void finishAndPersist(null)}
              style={{
                background: "none", border: "none", padding: "4px 8px", fontFamily: "inherit",
                fontSize: 12, fontWeight: 600, lineHeight: "16px", letterSpacing: "0.2px",
                color: C.variant, cursor: "pointer", transition: colorTransition,
              }}
            >
              {l("Continuar depois", "Continue later")}
            </button>
          </footer>
        )}
      </div>
    </div>
  );
}
