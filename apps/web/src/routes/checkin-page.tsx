import { useEffect, useMemo, useRef, useState } from "react";
import { useTranslation } from "react-i18next";
import { useNavigate } from "react-router-dom";
import {
  ArrowLeft, Briefcase, ChevronDown, Flower2, Footprints, Heart, History,
  Loader, Mic, MicOff, Moon, Smartphone, Sun, TreePine, Utensils, Wallet,
} from "lucide-react";

import { AuraButtonV2 } from "../components/editorial/AuraButtonV2";
import { AiriaMascot } from "../components/airia/AiriaMascot";
import { useAuraStore } from "../features/aura/store";
import { tracksMenstrualCycle } from "../features/aura/onboarding";
import {
  computePresenceFlowReading,
  computeSmartCyclePrompt,
  getSavedDailyIntention,
  saveDailyIntentionLocal,
  type PresenceState,
} from "../features/aura/presence-flow";
import type { MoodOption } from "../features/aura/types";
import {
  type BrowserSpeechWindow,
  type BrowserRecognitionLike,
  createTranscriptResultHandler,
  releaseRecognition,
  requestRecognitionStop,
  stopActiveRecognition,
  TranscriptSession,
} from "../features/voice/transcript-session";
import { resolveIntlLocale, useLocalizedCopy } from "../i18n";
import { api } from "../lib/api";
import { trackEvent, trackProductEvent } from "../lib/track";
import { successHaptic, tapHaptic } from "../utils/haptics";
import { getClientDayContext, normalizeDateKey } from "../utils/day-context";
import { resolvePhaseFromMoodEnergy } from "../utils/mood-phase-theme";
import { mergeVoiceFactors } from "./checkin-page.helpers";
import {
  buildContextualCheckinEntry,
  checkinAmbience,
  CHECKIN_INFLUENCE_AREAS,
  CHECKIN_PRIMARY_EMOTION_IDS,
  fivePointToTenPoint,
  missingCheckinAnswers,
  finalizeContextualCheckin,
  parseVoiceCheckinResponse,
  presenceStateForMindState,
  suggestedCheckinScores,
  tenPointToFivePoint,
  toggleInfluenceArea,
  type CheckinMindState,
} from "./checkin-form-model";
import "../styles/aura.css";
import "../styles/editorial.css";

const FACTORS = [
  { id: "slept_well", category: "positive" },
  { id: "slept_little", category: "negative" },
  { id: "woke_up_night", category: "negative" },
  { id: "exercise", category: "positive" },
  { id: "no_exercise", category: "negative" },
  { id: "healthy_meal", category: "positive" },
  { id: "skipped_meals", category: "negative" },
  { id: "took_meds", category: "positive" },
  { id: "forgot_meds", category: "negative" },
  { id: "fresh_air", category: "positive" },
  { id: "good_talk", category: "positive" },
  { id: "kind_words", category: "positive" },
  { id: "support", category: "positive" },
  { id: "social_drain", category: "negative" },
  { id: "loneliness", category: "negative" },
  { id: "relationship_conflict", category: "negative" },
  { id: "focused_session", category: "positive" },
  { id: "hyperfocus_stuck", category: "negative" },
  { id: "small_win", category: "positive" },
  { id: "finished_task", category: "positive" },
  { id: "feeling_valued", category: "positive" },
  { id: "work_pressure", category: "negative" },
  { id: "plan_changed", category: "negative" },
  { id: "hard_decision", category: "negative" },
  { id: "dissociated", category: "negative" },
  { id: "low_dopamine", category: "negative" },
  { id: "stuck", category: "negative" },
  { id: "overwhelmed", category: "negative" },
  { id: "self_trust", category: "positive" },
  { id: "rest", category: "positive" },
  { id: "fiz_algo_gosto", category: "positive" },
  { id: "financial_stress", category: "negative" },
  { id: "bad_news", category: "negative" },
  { id: "pms_symptoms", category: "negative" },
  { id: "heavy_period", category: "negative" },
] as const;

// Passo 1 (Stitch): 8 chips. Rótulo inline porque os arquivos de i18n não
// fazem parte desta correção; os extras recolhidos abaixo seguem no i18n.
const PRIMARY_EMOTIONS: Array<{ id: (typeof CHECKIN_PRIMARY_EMOTION_IDS)[number]; pt: string; en: string }> = [
  { id: "serene", pt: "Serena", en: "Serene" },
  { id: "grateful", pt: "Grata", en: "Grateful" },
  { id: "confident", pt: "Confiante", en: "Confident" },
  { id: "animated", pt: "Animada", en: "Lively" },
  { id: "tired", pt: "Cansada", en: "Tired" },
  { id: "anxious", pt: "Ansiosa", en: "Anxious" },
  { id: "thoughtful", pt: "Pensativa", en: "Thoughtful" },
  { id: "light", pt: "Leve", en: "Light" },
];

// Emoções que a tela já coletava: extras recolhidos, nada some.
const EXTRA_EMOTIONS = [
  "radiant", "calm", "happy", "focused", "sad", "angry",
  "stressed", "sensitive", "exhausted", "agitated",
] as const;

// Passo 2 (Stitch): 6 chips de mente.
const MIND_STATES: Array<{ id: CheckinMindState; pt: string; en: string }> = [
  { id: "mente_clara", pt: "Mente clara", en: "Clear mind" },
  { id: "presente", pt: "Presente", en: "Present" },
  { id: "acelerada", pt: "Acelerada", en: "Racing" },
  { id: "dispersa", pt: "Dispersa", en: "Scattered" },
  { id: "tranquila", pt: "Tranquila", en: "Calm" },
  { id: "sobrecarregada", pt: "Sobrecarregada", en: "Overloaded" },
];

// Passo 3 (Stitch): 10 áreas com ícone, mapeadas para fatores existentes
// em checkin-form-model (CHECKIN_INFLUENCE_AREAS).
const INFLUENCE_AREA_LABELS: Record<string, { pt: string; en: string; Icon: typeof Moon }> = {
  sono: { pt: "Sono", en: "Sleep", Icon: Moon },
  manha_ao_sol: { pt: "Manhã ao sol", en: "Morning sun", Icon: Sun },
  trabalho: { pt: "Trabalho", en: "Work", Icon: Briefcase },
  relacoes: { pt: "Relações", en: "Relationships", Icon: Heart },
  movimento_fisico: { pt: "Movimento físico", en: "Physical movement", Icon: Footprints },
  alimentacao: { pt: "Alimentação", en: "Food", Icon: Utensils },
  redes_sociais: { pt: "Redes sociais", en: "Social media", Icon: Smartphone },
  natureza: { pt: "Natureza", en: "Nature", Icon: TreePine },
  financas: { pt: "Finanças", en: "Finances", Icon: Wallet },
  descanso: { pt: "Descanso", en: "Rest", Icon: Flower2 },
};

const EMOTION_TO_MOOD: Record<string, MoodOption> = {
  serene: "equilibrada", grateful: "equilibrada", confident: "focada",
  animated: "equilibrada", thoughtful: "sensivel", light: "equilibrada",
  radiant: "focada", focused: "focada", calm: "equilibrada", happy: "equilibrada",
  anxious: "tensa", stressed: "tensa", tired: "cansada", exhausted: "cansada",
  sad: "sensivel", sensitive: "sensivel", angry: "sobrecarregada", agitated: "sobrecarregada",
};

export const INITIAL_EMOTIONS_SELECTED: string[] = [];

export function toggleEmotionSelection(current: string[], emotionId: string): string[] {
  // Múltipla seleção sempre, sem teto (ordem da Alinê 27/12): ela pode
  // apertar quantos botões de detalhe quiser, de humor e de fatores.
  if (current.includes(emotionId)) return current.filter((id) => id !== emotionId);
  return [...current, emotionId];
}

function Section({ title, subtitle, children, section, hidden }: {
  title?: string;
  subtitle?: string;
  children: React.ReactNode;
  section: string;
  hidden?: boolean;
}) {
  if (hidden) return null;
  return (
    <section data-section={section} style={{ marginBottom: 28 }}>
      {title && <h2 style={{ margin: "0 0 4px", fontSize: 18, fontWeight: 800, color: "#1D1B1A" }}>{title}</h2>}
      {subtitle && <p style={{ margin: "0 0 14px", fontSize: 13, lineHeight: 1.5, color: "#57423D" }}>{subtitle}</p>}
      {children}
    </section>
  );
}

/** Título grande de cada passo (Stitch), com o mascote só no passo 1. */
function StepHeading({ title, subtitle, mascotPhase }: {
  title: string;
  subtitle: string;
  mascotPhase?: ReturnType<typeof resolvePhaseFromMoodEnergy> | null;
}) {
  return (
    <div style={{ display: "flex", alignItems: "flex-start", gap: 12, margin: "0 0 22px" }}>
      <div style={{ flex: 1, minWidth: 0 }}>
        <h1 style={{ margin: "0 0 8px", fontSize: 32, lineHeight: 1.18, fontWeight: 800, letterSpacing: -0.5, color: "#1D1B1A" }}>{title}</h1>
        <p style={{ margin: 0, fontSize: 15, lineHeight: 1.5, color: "#57423D" }}>{subtitle}</p>
      </div>
      {mascotPhase !== undefined && (
        <div aria-hidden="true" style={{ flexShrink: 0, marginTop: 2 }}>
          <AiriaMascot phase={mascotPhase} motion="listen" size={76} decorative />
        </div>
      )}
    </div>
  );
}

function ChoiceButton({ active, onClick, children, ariaLabel, variant = "pill" }: {
  active: boolean;
  onClick: () => void;
  children: React.ReactNode;
  ariaLabel?: string;
  variant?: "pill" | "card";
}) {
  return (
    <button
      type="button"
      className="airia-choice-chip"
      aria-label={ariaLabel}
      aria-pressed={active}
      onClick={() => { tapHaptic(); onClick(); }}
      style={{
        minHeight: variant === "card" ? 56 : 46,
        borderRadius: variant === "card" ? 18 : 999,
        border: `2px solid ${active ? "#C98A9B" : "#DEC0B9"}`,
        background: active ? "#E8A9BE" : "#FFFFFF",
        color: "#1D1B1A",
        padding: variant === "card" ? "12px 10px" : "9px 16px",
        fontSize: 15,
        fontFamily: "inherit",
        fontWeight: active ? 800 : 600,
        cursor: "pointer",
        transition: "background 200ms cubic-bezier(0.22,1,0.36,1), border-color 200ms ease, color 200ms ease, transform 140ms cubic-bezier(0.22,1,0.36,1), box-shadow 220ms ease",
      }}
    >
      {active ? "✓ " : ""}{children}
    </button>
  );
}

/** Extras recolhidos abaixo do conteúdo principal do passo. */
function CollapsedExtras({ label, open, onToggle, controlsId, children }: {
  label: string;
  open: boolean;
  onToggle: () => void;
  controlsId: string;
  children: React.ReactNode;
}) {
  return (
    <div style={{ marginTop: 22 }}>
      <button
        type="button"
        className="airia-extras-toggle"
        aria-expanded={open}
        aria-controls={controlsId}
        onClick={() => { tapHaptic(); onToggle(); }}
        style={{
          display: "inline-flex", alignItems: "center", gap: 6,
          border: 0, background: "transparent", padding: "6px 0",
          fontSize: 13, fontWeight: 700, fontFamily: "inherit",
          color: "#C98A9B", cursor: "pointer", textDecoration: "underline",
        }}
      >
        {label}
        <ChevronDown size={16} aria-hidden="true" style={{ transform: open ? "rotate(180deg)" : "none", transition: "transform 180ms ease" }} />
      </button>
      <div id={controlsId} hidden={!open} style={{ display: open ? "block" : "none", marginTop: 12 }}>
        {children}
      </div>
    </div>
  );
}

/**
 * Linha de escala 1–5 do passo 4 (Stitch): botões redondos visíveis dentro
 * do card, sem slider escondido. O valor gravado continua 1–10
 * (`fivePointToTenPoint`); tocar no botão já escolhido limpa a resposta.
 */
function FivePointScale({ label, value, onChange, last = false }: {
  label: string;
  value: number | null;
  onChange: (value: number | null) => void;
  last?: boolean;
}) {
  const selected = tenPointToFivePoint(value);
  return (
    <div
      role="group"
      aria-label={label}
      style={{
        display: "flex", alignItems: "center", justifyContent: "space-between",
        gap: 10, padding: "13px 0", borderBottom: last ? "none" : "1px solid #F2EDEB",
      }}
    >
      <span style={{ fontSize: 15, fontWeight: 600, color: "#1D1B1A", minWidth: 0 }}>{label}</span>
      <div style={{ display: "flex", gap: 7, flexShrink: 0 }}>
        {[1, 2, 3, 4, 5].map((point) => {
          const active = selected === point;
          return (
            <button
              key={point}
              type="button"
              className="airia-scale-point"
              aria-label={`${label}: ${point} de 5`}
              aria-pressed={active}
              onClick={() => { tapHaptic(); onChange(active ? null : fivePointToTenPoint(point)); }}
              style={{
                width: 40, height: 40, borderRadius: "50%",
                border: `1.5px solid ${active ? "#1D1B1A" : "#F2EDEB"}`,
                background: active ? "#1D1B1A" : "#F8F2F0",
                color: active ? "#FFFFFF" : "#57423D",
                fontSize: 14, fontWeight: active ? 800 : 600,
                fontFamily: "inherit", cursor: "pointer",
                transition: "background 180ms ease, color 180ms ease, border-color 180ms ease, transform 140ms cubic-bezier(0.22,1,0.36,1), box-shadow 220ms ease",
              }}
            >
              {point}
            </button>
          );
        })}
      </div>
    </div>
  );
}

/**
 * Escala arrastável. Substitui a grade de 10 botões: um alvo de toque contínuo
 * é mais rápido no celular e ocupa uma linha em vez de duas.
 *
 * O campo é opcional, então `null` precisa continuar sendo um estado visível e
 * alcançável — o polegar parte do meio em cinza e só vira resposta depois que a
 * pessoa encosta. "Limpar" devolve ao não respondido.
 */
/**
 * Onde o polegar descansa enquanto o campo não foi respondido.
 *
 * É também o valor que um toque sozinho precisa conseguir confirmar: numa
 * escala de 1 a 10 dá 6, e 6 era justamente o único valor inalcançável por
 * toque, porque `onChange` de um `input[type=range]` só dispara quando o valor
 * muda. Exportado para o teste travar isso.
 */
export function sliderRestingValue(min: number, max: number): number {
  return Math.round((min + max) / 2);
}

function ScoreSlider({ label, value, onChange, min = 1, max = 10, suffix = "", emptyHint, minLabel, maxLabel, hideClear = false }: {
  label: string;
  value: number | null;
  onChange: (value: number | null) => void;
  min?: number;
  max?: number;
  suffix?: string;
  emptyHint: string;
  /** Extremos nomeados do Stitch ("1 · Pesado" / "10 · Radiante"). */
  minLabel?: string;
  maxLabel?: string;
  hideClear?: boolean;
}) {
  const l = useLocalizedCopy();
  const answered = value !== null;
  const sliderValue = answered ? value : sliderRestingValue(min, max);
  const inputId = `score-slider-${label.replace(/\s+/g, "-").toLowerCase()}`;

  return (
    <div style={{ margin: "0 0 16px" }}>
      <div style={{ display: "flex", alignItems: "baseline", justifyContent: "space-between", gap: 8, margin: "0 0 6px" }}>
        <label htmlFor={inputId} style={{ fontSize: 17, fontWeight: 800, color: "#1D1B1A" }}>{label}</label>
        <span
          aria-hidden="true"
          style={{
            fontSize: answered ? 22 : 13,
            fontWeight: 800,
            color: "#1D1B1A",
            fontVariantNumeric: "tabular-nums",
          }}
        >
          {answered ? `${value}${suffix}` : emptyHint}
        </span>
      </div>
      <input
        id={inputId}
        type="range"
        min={min}
        max={max}
        step={1}
        value={sliderValue}
        aria-valuetext={answered ? `${value}${suffix}` : emptyHint}
        onChange={(event) => onChange(Number(event.target.value))}
        /**
         * Encostar já é responder.
         *
         * `onChange` só dispara quando o valor MUDA, e o polegar de um campo
         * não respondido descansa no meio da escala. Resultado: o valor do meio
         * — 6 numa escala de 1 a 10 — era o único impossível de escolher com um
         * toque. A pessoa tocava exatamente ali, via o polegar no lugar certo,
         * e o app gravava `null`. Aqui o toque e a tecla confirmam o valor
         * exibido quando o campo ainda está vazio; com o campo já respondido,
         * `onChange` continua sendo o único caminho.
         */
        onPointerUp={() => { if (!answered) onChange(sliderValue); }}
        onKeyUp={() => { if (!answered) onChange(sliderValue); }}
        style={{
          width: "100%",
          height: 34,
          margin: 0,
          cursor: "pointer",
          accentColor: "#C98A9B",
          background: "transparent",
          opacity: 1,
          // Sem isso o Android não repassa o arrasto horizontal para o input,
          // porque o container do check-in já captura o gesto de scroll.
          touchAction: "none",
        }}
      />
      <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", gap: 8, marginTop: -2 }}>
        <span style={{ fontSize: 12, color: "#57423D", fontVariantNumeric: "tabular-nums" }}>{minLabel ?? `${min}${suffix}`}</span>
        {answered && !hideClear && (
          <button
            type="button"
            className="airia-clear-btn"
            onClick={() => onChange(null)}
            style={{
              border: 0,
              background: "transparent",
              padding: "2px 6px",
              fontSize: 11,
              fontWeight: 700,
              color: "var(--text-3)",
              cursor: "pointer",
              textDecoration: "underline",
            }}
          >
            {l("Limpar", "Clear")}
          </button>
        )}
        <span style={{ fontSize: 12, color: "#57423D", fontVariantNumeric: "tabular-nums" }}>{maxLabel ?? `${max}${suffix}`}</span>
      </div>
      <span
        aria-live="polite"
        style={{
          position: "absolute",
          width: 1,
          height: 1,
          overflow: "hidden",
          clip: "rect(0 0 0 0)",
          whiteSpace: "nowrap",
        }}
      >
        {answered ? `${label}: ${value}${suffix}` : ""}
      </span>
    </div>
  );
}

function BooleanChoice({ value, onChange, yes, no, legend, group }: {
  value: boolean | null;
  onChange: (value: boolean | null) => void;
  yes: string;
  no: string;
  legend: string;
  group: string;
}) {
  return (
    <fieldset data-choice-group={group} style={{ margin: 0, padding: 0, border: 0 }}>
      <legend style={{ margin: "0 0 8px", padding: 0, fontSize: 12, fontWeight: 800 }}>{legend}</legend>
      <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: 8 }}>
        <ChoiceButton active={value === true} onClick={() => onChange(value === true ? null : true)}>{yes}</ChoiceButton>
        <ChoiceButton active={value === false} onClick={() => onChange(value === false ? null : false)}>{no}</ChoiceButton>
      </div>
    </fieldset>
  );
}

type FlowIntensity = "leve" | "moderado" | "intenso";
type DayType = "up" | "down" | "mixed" | "stable";

export function CheckinPage() {
  const { t, i18n } = useTranslation();
  const l = useLocalizedCopy();
  const navigate = useNavigate();
  const { state, setMood, addCheckin, setPreviewMoodPhase } = useAuraStore();
  const showMenstrualBlock = tracksMenstrualCycle(state.biologicalSex);
  // Medicação no check-in diário é estritamente opt-in (ativável em Preferências).
  const showMedicationQuestion = state.medicationCurrentlyUsing === true;
  const emotionLabelNamespace = state.biologicalSex === "male"
    ? "checkin.emotionsMale"
    : "checkin.emotions";
  const dayContext = getClientDayContext(new Date(), resolveIntlLocale(i18n.language));

  const smartCycle = useMemo(
    () => computeSmartCyclePrompt({
      biologicalSex: state.biologicalSex,
      cycleStart: state.cycleStart,
      cycleLength: state.cycleLength,
      checkinHistory: state.checkinHistory ?? [],
      todayIso: dayContext.localDate,
    }),
    [state.biologicalSex, state.cycleStart, state.cycleLength, state.checkinHistory, dayContext.localDate],
  );
  const cycleQuestionLabel = smartCycle.mode === "active_flow"
    ? l("Ainda estou menstruada", "I'm still menstruating")
    : l("Sua menstruação veio hoje?", "Did your period start today?");

  const [step, setStep] = useState(1);
  const [expressMode, setExpressMode] = useState(true);
  // Passo 1 pré-preenchido a partir do check-in anterior (selo no topo);
  // sem histórico, começa vazio — número inventado não entra.
  const [suggestion] = useState(() =>
    suggestedCheckinScores(state.checkinHistory ?? [], dayContext.localDate),
  );
  const [humor, setHumor] = useState<number | null>(suggestion?.humor ?? null);
  const [energia, setEnergia] = useState<number | null>(suggestion?.energia ?? null);
  const [mindStates, setMindStates] = useState<CheckinMindState[]>([]);
  const mindState = mindStates[0] ?? null;
  const presenceState: PresenceState | null = presenceStateForMindState(mindState);
  const [dailyIntention, setDailyIntention] = useState<string>(() =>
    getSavedDailyIntention(dayContext.localDate, state.checkinHistory ?? []),
  );
  const [earlyPeriodOpen, setEarlyPeriodOpen] = useState(false);
  const [emotions, setEmotions] = useState<string[]>(INITIAL_EMOTIONS_SELECTED);
  const [extraEmotionsOpen, setExtraEmotionsOpen] = useState(false);
  const [factors, setFactors] = useState<string[]>([]);
  const [influenceAreas, setInfluenceAreas] = useState<string[]>([]);
  const [extraFactorsOpen, setExtraFactorsOpen] = useState(false);
  const [noFactorIdentified, setNoFactorIdentified] = useState(false);
  const [sono, setSono] = useState<number | null>(null);
  const [sleepHours, setSleepHours] = useState<number | null>(null);
  const [clareza, setClareza] = useState<number | null>(null);
  const [irritabilidade, setIrritabilidade] = useState<number | null>(null);
  const [fisico, setFisico] = useState<number | null>(null);
  const [social, setSocial] = useState<number | null>(null);
  const [isFlowing, setIsFlowing] = useState<boolean | null>(null);
  const [flowDay, setFlowDay] = useState<number | null>(null);
  const [flowIntensity, setFlowIntensity] = useState<FlowIntensity | null>(null);
  const [symptomLevels, setSymptomLevels] = useState<{ colica?: 1 | 2 | 3; dorCabeca?: 1 | 2 | 3 }>({});
  const [medicationTakenToday, setMedicationTakenToday] = useState<boolean | null>(null);
  const [focusScore, setFocusScore] = useState<number | null>(null);
  const [hyperfocusOccurred, setHyperfocusOccurred] = useState<boolean | null>(null);
  const [dayType, setDayType] = useState<DayType | null>(null);
  const [mixedEpisodeNote, setMixedEpisodeNote] = useState("");
  const [note, setNote] = useState("");
  const [contextOpen, setContextOpen] = useState(false);
  const [isSaving, setIsSaving] = useState(false);
  const [submitError, setSubmitError] = useState<string | null>(null);

  const liveReading = useMemo(
    () => computePresenceFlowReading({ humor, energia, presenceState }),
    [humor, energia, presenceState],
  );

  // Ambientação viva: muda suavemente a cor de todo o app enquanto a usuária
  // ajusta humor e energia no check-in, voltando ao estado salvo se cancelar.
  useEffect(() => {
    if (humor === null && energia === null) {
      setPreviewMoodPhase(null);
      return;
    }
    const h = humor ?? energia ?? 6;
    const e = energia ?? humor ?? 6;
    const preview = resolvePhaseFromMoodEnergy(h, e, {
      dayType,
      emotion: emotions[0] ?? null,
    });
    setPreviewMoodPhase(preview);
  }, [humor, energia, dayType, emotions, setPreviewMoodPhase]);

  useEffect(() => {
    return () => setPreviewMoodPhase(null);
  }, [setPreviewMoodPhase]);

  const [isListening, setIsListening] = useState(false);
  const [voiceLoading, setVoiceLoading] = useState(false);
  const [voiceTranscript, setVoiceTranscript] = useState("");
  const [voiceError, setVoiceError] = useState<string | null>(null);
  const recognitionRef = useRef<BrowserRecognitionLike | null>(null);
  const voiceSilenceTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const checkinOpenedRef = useRef(false);

  useEffect(() => {
    if (checkinOpenedRef.current) return;
    checkinOpenedRef.current = true;
    trackProductEvent("checkin.opened.v1", "checkin", {
      entryPoint: "unknown",
      hasPreviousCheckinToday: (state.checkinHistory ?? []).some((item) => normalizeDateKey(item.date) === dayContext.localDate),
    });
  }, [dayContext.localDate, state.checkinHistory]);

  function clearVoiceSilenceTimer() {
    if (voiceSilenceTimerRef.current) clearTimeout(voiceSilenceTimerRef.current);
    voiceSilenceTimerRef.current = null;
  }

  useEffect(() => {
    return () => {
      if (voiceSilenceTimerRef.current) clearTimeout(voiceSilenceTimerRef.current);
      voiceSilenceTimerRef.current = null;
      stopActiveRecognition(recognitionRef);
    };
  }, []);

  function startVoiceCheckin() {
    const speechWindow = window as BrowserSpeechWindow;
    const SpeechRecognition = speechWindow.SpeechRecognition ?? speechWindow.webkitSpeechRecognition;
    if (!SpeechRecognition) {
      trackProductEvent("checkin.voice_requested.v1", "checkin", {});
      trackProductEvent("checkin.voice_failed.v1", "checkin", { failureCode: "recognition_failed" });
      setVoiceError(t("checkin.voiceRecognitionUnsupported"));
      return;
    }
    if (recognitionRef.current) {
      clearVoiceSilenceTimer();
      requestRecognitionStop(recognitionRef);
      return;
    }

    setVoiceError(null);
    setVoiceTranscript("");
    trackProductEvent("checkin.voice_requested.v1", "checkin", {});
    const recognition = new SpeechRecognition();
    const transcriptSession = new TranscriptSession();
    recognition.lang = resolveIntlLocale(i18n.language);
    recognition.continuous = true;
    recognition.interimResults = true;
    recognitionRef.current = recognition;
    recognition.onstart = () => setIsListening(true);
    recognition.onerror = () => {
      clearVoiceSilenceTimer();
      transcriptSession.reset();
      if (!releaseRecognition(recognitionRef, recognition)) return;
      setIsListening(false);
      trackProductEvent("checkin.voice_failed.v1", "checkin", { failureCode: "recognition_failed" });
      setVoiceError(t("checkin.voiceHearRetry"));
    };
    recognition.onresult = createTranscriptResultHandler(transcriptSession, (snapshot) => {
      clearVoiceSilenceTimer();
      setVoiceTranscript(snapshot.text);
      voiceSilenceTimerRef.current = setTimeout(() => requestRecognitionStop(recognitionRef), 2500);
    });
    recognition.onend = async () => {
      clearVoiceSilenceTimer();
      const snapshot = transcriptSession.snapshot();
      const transcript = snapshot.finalText || snapshot.text;
      transcriptSession.reset();
      if (!releaseRecognition(recognitionRef, recognition)) return;
      setIsListening(false);
      if (!transcript) return;
      setVoiceLoading(true);
      try {
        const result = parseVoiceCheckinResponse(await api.post("/ai/voice-checkin", { transcript }));
        if (result.humor !== null) setHumor(result.humor);
        if (result.energia !== null) setEnergia(result.energia);
        // Horas de sono moram na seção recolhida. Preencher e deixar escondido
        // faria a pessoa achar que a fala foi ignorada.
        if (result.sleepHours !== null) {
          setSleepHours(result.sleepHours);
          setContextOpen(true);
        }
        if (result.emotions?.length) {
          const heard = result.emotions;
          setEmotions(heard);
          // Emoção fora dos 8 chips mora nos extras: abre para não ficar
          // selecionada invisível ao voltar ao passo 1.
          if (heard.some((id) => !(CHECKIN_PRIMARY_EMOTION_IDS as readonly string[]).includes(id))) {
            setExtraEmotionsOpen(true);
          }
        }
        if (result.factors?.length) {
          setFactors((current) => mergeVoiceFactors(current, result.factors));
          // Área do passo 3 correspondente acende junto, sem apagar o resto.
          setInfluenceAreas((current) => Array.from(new Set([
            ...current,
            ...CHECKIN_INFLUENCE_AREAS
              .filter((area) => result.factors.includes(area.factorId))
              .map((area) => area.id),
          ])));
          setNoFactorIdentified(false);
        }
        if (result.note) setNote(result.note);
      } catch {
        trackProductEvent("checkin.voice_failed.v1", "checkin", { failureCode: "server" });
        setVoiceError(t("checkin.voiceEmotionRetry"));
      } finally {
        setVoiceLoading(false);
      }
    };
    recognition.start();
  }

  function toggleFactor(id: string) {
    setNoFactorIdentified(false);
    setFactors((current) => current.includes(id) ? current.filter((factor) => factor !== id) : [...current, id]);
  }

  function toggleArea(areaId: string) {
    setNoFactorIdentified(false);
    const next = toggleInfluenceArea(influenceAreas, factors, areaId);
    setInfluenceAreas(next.areas);
    setFactors(next.factors);
  }

  const missing = missingCheckinAnswers({ humor, energia, factors, noFactorIdentified });

  async function handleSubmit(mode: "express" | "full" = expressMode ? "express" : "full") {
    if (isSaving) return;
    const effectiveMissing = mode === "express" ? missing.filter((f) => f !== "fator") : missing;
    if (effectiveMissing.length > 0) {
      trackProductEvent("checkin.validation_blocked.v1", "checkin", {
        missingFieldCodes: effectiveMissing.map((field) => field === "humor" ? "mood" : field === "energia" ? "energy" : "factors"),
      });
      // Validação suave, sem prender: volta ao passo que falta com o aviso
      // em rosa/sálvia, em vez de botão desabilitado e mudo.
      setSubmitError(l(
        "Quase lá — falta só responder o que ficou pendente neste passo.",
        "Almost there — just answer what is still pending on this step.",
      ));
      setStep(effectiveMissing.includes("humor") || effectiveMissing.includes("energia") ? 1 : 3);
      return;
    }
    setSubmitError(null);
    setIsSaving(true);
    try {
      const inputMode = voiceTranscript.trim() ? "voice_assisted" : "manual";
      const optionalFieldsCount = [sono, sleepHours, clareza, irritabilidade, fisico, social, isFlowing, medicationTakenToday, focusScore, hyperfocusOccurred, dayType].filter((value) => value !== null).length;
      trackProductEvent("checkin.submit_attempted.v1", "checkin", {
        requiredFieldsComplete: true,
        optionalFieldsCount,
        inputMode,
      });
      const cleanIntention = dailyIntention.trim().slice(0, 180);
      const signalMetadata: Record<string, unknown> = {
        ...(presenceState ? { presenceState } : {}),
        ...(mindState ? { mindState } : {}),
        ...(mindStates.length > 0 ? { mindStates } : {}),
        ...(influenceAreas.length > 0 ? { influenceAreas } : {}),
        ...(cleanIntention ? { dailyIntention: cleanIntention } : {}),
        checkinMode: mode,
      };
      const entry = buildContextualCheckinEntry({
        humor,
        energia,
        emotions,
        factors,
        noFactorIdentified: noFactorIdentified || (mode === "express" && factors.length === 0),
        ...(sono !== null ? { sono } : {}),
        ...(sleepHours !== null ? { sleepHours } : {}),
        ...(clareza !== null ? { clareza } : {}),
        ...(irritabilidade !== null ? { irritabilidade } : {}),
        ...(fisico !== null ? { fisico } : {}),
        ...(social !== null ? { social } : {}),
        ...(isFlowing !== null ? { isFlowing } : {}),
        ...(flowDay !== null ? { flowDay } : {}),
        ...(flowIntensity !== null ? { flowIntensity } : {}),
        ...(showMenstrualBlock && smartCycle.cycleDay !== null
          ? { cycleDay: isFlowing === true && flowDay === 1 ? 1 : smartCycle.cycleDay }
          : {}),
        ...(showMenstrualBlock && smartCycle.phaseKey
          ? { cyclePhase: isFlowing === true && flowDay === 1 ? "menstrual" : smartCycle.phaseKey }
          : {}),
        ...(Object.keys(symptomLevels).length > 0 ? { symptomLevels } : {}),
        ...(medicationTakenToday !== null ? { medicationTakenToday } : {}),
        ...(focusScore !== null ? { focusScore } : {}),
        ...(hyperfocusOccurred !== null ? { hyperfocusOccurred } : {}),
        ...(dayType !== null ? { dayType } : {}),
        ...(mixedEpisodeNote.trim() ? { mixedEpisodeNote } : {}),
        ...(note.trim() ? { note } : {}),
        ...(Object.keys(signalMetadata).length > 0 ? { signalMetadata } : {}),
      });
      const outcome = await addCheckin(entry);
      if (outcome.status === "queued") {
        trackProductEvent("checkin.queued.v1", "checkin", {
          idempotencyKey: outcome.idempotencyKey,
          retryCount: 0,
          inputMode,
        });
        trackEvent("checkin_queued", {
          flow: "contextual",
          idempotency_key: outcome.idempotencyKey,
          factors_count: factors.length,
        });
        setSubmitError(l(
          "Sem conexão. O check-in completo ficou guardado neste dispositivo e será enviado quando a internet voltar. Ele ainda não foi confirmado.",
          "You are offline. The complete check-in is stored on this device and will be sent when the connection returns. It is not confirmed yet.",
        ));
        return;
      }
      await finalizeContextualCheckin({
        persist: async () => outcome,
        onConfirmed: (checkinAI) => {
          // Retorno tátil só aqui: o registro já voltou confirmado do servidor.
          // Vibrar no toque do botão comemoraria algo que ainda pode falhar.
          successHaptic();
          if (cleanIntention) saveDailyIntentionLocal(dayContext.localDate, cleanIntention);
          if (entry.emotion) setMood(EMOTION_TO_MOOD[entry.emotion] ?? "equilibrada");
          trackProductEvent("checkin.completed.v1", "checkin", {
            checkinId: outcome.checkinId,
            hasOptionalContext: optionalFieldsCount > 0,
            inputMode,
          });
          trackEvent("checkin_completed", {
            flow: "contextual",
            factors_count: factors.length,
            explicit_no_factor: noFactorIdentified,
            emotions_count: emotions.length,
            has_voice_context: Boolean(voiceTranscript.trim()),
            has_optional_context: [sono, sleepHours, clareza, irritabilidade, fisico, social, isFlowing, medicationTakenToday, focusScore, hyperfocusOccurred, dayType].some((value) => value !== null),
          });
          navigate("/checkin-result", { state: checkinAI });
        },
      });
    } catch (error) {
      trackProductEvent("checkin.save_failed.v1", "checkin", {
        failureCode: navigator.onLine ? "server" : "offline",
        retryable: true,
        networkState: navigator.onLine ? "online" : "offline",
      });
      console.error("Erro ao registrar check-in contextual:", error);
      setSubmitError(l(
        "Não foi possível salvar o check-in. Seus dados continuam nesta tela para você tentar novamente.",
        "Could not save the check-in. Your data remains on this screen so you can try again.",
      ));
    } finally {
      setIsSaving(false);
    }
  }

  return (
    <div
      data-testid="checkin-contextual-flow"
      style={{
        flex: 1,
        overflowY: "auto",
        // A tela responde enquanto ela responde: o fundo pega cor de humor e
        // energia. Antes tudo era cinza igual, e é isso que faz um check-in de
        // nove escalas parecer formulário.
        background: checkinAmbience(humor, energia),
        transition: "background 600ms ease",
        paddingBottom: 36,
      }}
    >
      <div className="screen-content stitch-checkin">
        {/* Cabeçalho Stitch: seta circular, "Passo X de 5" centralizado,
            barra de progresso. A seta volta ao passo anterior; no passo 1
            ela sai do check-in. */}
        <div style={{ display: "grid", gridTemplateColumns: "44px 1fr 44px", alignItems: "center", margin: "8px 0 14px" }}>
          <button
            type="button"
            className="airia-plain-btn"
            aria-label={step > 1 ? l("Voltar ao passo anterior", "Back to previous step") : l("Sair do check-in", "Leave check-in")}
            onClick={() => { tapHaptic(); if (step > 1) setStep(step - 1); else navigate(-1); }}
            style={{
              width: 44, height: 44, borderRadius: "50%",
              border: "1.5px solid #F2EDEB", background: "#FFFFFF",
              display: "flex", alignItems: "center", justifyContent: "center",
              color: "#1D1B1A", cursor: "pointer",
            }}
          >
            <ArrowLeft size={20} />
          </button>
          <p style={{ margin: 0, textAlign: "center", fontSize: 14, fontWeight: 600, color: "#57423D" }}>
            {expressMode && step === 1 ? l("Registro rápido · menos de 1 minuto", "Quick check-in · under 1 minute") : l(`Passo\u00A0${step}\u00A0de\u00A05`, `Step ${step} of 5`)}
          </p>
          <span aria-hidden="true" />
        </div>
        <div
          role="progressbar"
          aria-label={l(`Passo\u00A0${step}\u00A0de\u00A05`, `Step ${step} of 5`)}
          aria-valuemin={1}
          aria-valuemax={5}
          aria-valuenow={step}
          style={{ height: 6, borderRadius: 99, background: "#F2EDEB", overflow: "hidden", margin: "0 0 28px" }}
        >
          <div style={{ height: "100%", width: `${step * 20}%`, borderRadius: 99, background: "#1D1B1A", transition: "width 300ms ease" }} />
        </div>

        {step === 1 && (
          <StepHeading
            title={l("Como está seu estado?", "How is your state?")}
            subtitle={l("Sinta seu momento atual sem tentar mudar nada.", "Feel your current moment without trying to change anything.")}
            mascotPhase={humor !== null && energia !== null ? resolvePhaseFromMoodEnergy(humor, energia) : null}
          />
        )}
        {step === 2 && (
          <StepHeading
            title={l("Como está a sua mente e qual sua intenção?", "How is your mind, and what is your intention?")}
            subtitle={l("Escolha o ritmo dos seus pensamentos e o que deseja cultivar hoje.", "Choose the rhythm of your thoughts and what you want to cultivate today.")}
          />
        )}
        {step === 3 && (
          <StepHeading
            title={l("O que influenciou o seu estado?", "What influenced your state?")}
            subtitle={l("Selecione os fatores que mais pesaram ou trouxeram leveza hoje.", "Select the factors that weighed most or brought lightness today.")}
          />
        )}
        {step === 4 && (
          <StepHeading
            title={l("Como está o seu corpo hoje?", "How is your body today?")}
            subtitle={l("Avalie de 1 (baixo) a 5 (alto) cada sinal físico.", "Rate each physical signal from 1 (low) to 5 (high).")}
          />
        )}
        {step === 5 && (
          <StepHeading
            title={l("Quer contar por voz ou texto?", "Want to share by voice or text?")}
            subtitle={l("Fale ou escreva livremente sobre o que está passando por aí agora.", "Speak or write freely about what is going on right now.")}
          />
        )}

        {/* ── Passo 1 · Estado ── */}
        <Section hidden={step !== 1} section="mood-energy">
          {suggestion && (
            <p
              style={{
                display: "inline-flex", alignItems: "center", gap: 6,
                margin: "0 0 16px", padding: "7px 13px", borderRadius: 999,
                background: "#D8F0DF", color: "#7A4658",
                fontSize: 13, fontWeight: 700,
              }}
            >
              <History size={14} aria-hidden="true" />
              {suggestion.source === "yesterday"
                ? l("Sugerido a partir de ontem — ajuste se mudou", "Suggested from yesterday — adjust if it changed")
                : suggestion.source === "today"
                  ? l("Sugerido do check-in de hoje — ajuste se mudou", "Suggested from today's check-in — adjust if it changed")
                  : l("Sugerido do seu último check-in — ajuste se mudou", "Suggested from your last check-in — adjust if it changed")}
            </p>
          )}
          <div style={{ background: "#FFFFFF", borderRadius: 24, padding: "18px 20px 8px", marginBottom: 14 }}>
            <ScoreSlider
              label={l("Humor", "Mood")}
              value={humor}
              onChange={setHumor}
              emptyHint={l("arraste", "drag")}
              minLabel={l("1 · Pesado", "1 · Heavy")}
              maxLabel={l("10 · Radiante", "10 · Radiant")}
              hideClear
            />
          </div>
          <div style={{ background: "#FFFFFF", borderRadius: 24, padding: "18px 20px 8px", marginBottom: 24 }}>
            <ScoreSlider
              label={l("Energia", "Energy")}
              value={energia}
              onChange={setEnergia}
              emptyHint={l("arraste", "drag")}
              minLabel={l("1 · Esgotada", "1 · Drained")}
              maxLabel={l("10 · Vibrante", "10 · Vibrant")}
              hideClear
            />
          </div>
          {liveReading && (
            <div
              role="status"
              style={{
                display: "flex", alignItems: "center", gap: 10,
                borderRadius: 16, padding: "10px 13px", marginBottom: 24,
                background: liveReading.surfaceBg,
                border: `1.5px solid ${liveReading.glow}`,
                transition: "all 260ms ease",
              }}
            >
              <span aria-hidden="true" style={{ width: 10, height: 10, borderRadius: "50%", background: liveReading.accent, flexShrink: 0 }} />
              <div>
                <strong style={{ display: "block", fontSize: 13, color: "#1D1B1A" }}>
                  {l(liveReading.labelPt, liveReading.labelEn)}
                </strong>
                <span style={{ display: "block", fontSize: 11.5, color: "#57423D" }}>
                  {l(liveReading.shortCuePt, liveReading.shortCueEn)}
                </span>
              </div>
            </div>
          )}
          <h2 style={{ margin: "0 0 14px", fontSize: 18, fontWeight: 800, color: "#1D1B1A" }}>
            {l("Quais emoções estão presentes?", "Which emotions are present?")}
          </h2>
          <div style={{ display: "flex", flexWrap: "wrap", gap: 9 }}>
            {PRIMARY_EMOTIONS.map((emotion) => (
              <ChoiceButton
                key={emotion.id}
                active={emotions.includes(emotion.id)}
                onClick={() => setEmotions((current) => toggleEmotionSelection(current, emotion.id))}
              >
                {l(emotion.pt, emotion.en)}
              </ChoiceButton>
            ))}
          </div>
          <CollapsedExtras
            label={l("Outras emoções", "More emotions")}
            open={extraEmotionsOpen}
            onToggle={() => setExtraEmotionsOpen((open) => !open)}
            controlsId="checkin-extra-emotions"
          >
            <div style={{ display: "flex", flexWrap: "wrap", gap: 9 }}>
              {EXTRA_EMOTIONS.map((id) => (
                <ChoiceButton
                  key={id}
                  active={emotions.includes(id)}
                  onClick={() => setEmotions((current) => toggleEmotionSelection(current, id))}
                >
                  {t(`${emotionLabelNamespace}.${id}`)}
                </ChoiceButton>
              ))}
            </div>
          </CollapsedExtras>
        </Section>

        {/* ── Passo 2 · Mente e intenção ──
            O ciclo não mora aqui nem vaza para todos os passos: ele fica
            nos extras recolhidos do passo 4 (corpo). */}
        <Section hidden={step !== 2} section="presence">
          <h2 style={{ margin: "0 0 14px", fontSize: 18, fontWeight: 800, color: "#1D1B1A" }}>
            {l("Como está a mente", "How your mind is")}
          </h2>
          <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: 10, marginBottom: 28 }}>
            {MIND_STATES.map((choice) => (
              <ChoiceButton
                key={choice.id}
                variant="card"
                active={mindStates.includes(choice.id)}
                onClick={() => setMindStates((current) => current.includes(choice.id) ? current.filter((id) => id !== choice.id) : [...current, choice.id])}
              >
                {l(choice.pt, choice.en)}
              </ChoiceButton>
            ))}
          </div>
          <label htmlFor="checkin-intention" style={{ display: "block", margin: "0 0 12px", fontSize: 18, fontWeight: 800, color: "#1D1B1A" }}>
            {l("Intenção do dia", "Intention for the day")}
          </label>
          <textarea
            id="checkin-intention"
            value={dailyIntention}
            onChange={(event) => setDailyIntention(event.target.value)}
            maxLength={180}
            rows={3}
            placeholder={l(
              "Cuidar da minha energia antes de responder às demandas do dia.",
              "Care for my energy before answering the day's demands.",
            )}
            style={{
              width: "100%", boxSizing: "border-box",
              padding: "16px 18px", borderRadius: 24,
              border: "1.5px solid #DEC0B9", background: "#FFFFFF",
              fontSize: 16, lineHeight: 1.5, color: "#1D1B1A",
              fontFamily: "inherit", resize: "vertical",
            }}
          />
          <div style={{ display: "flex", flexWrap: "wrap", gap: 8, marginTop: 12 }}>
            {[
              { pt: "Manter a calma", en: "Keep calm" },
              { pt: "Focar no essencial", en: "Focus on the essential" },
            ].map((preset) => (
              <button
                key={preset.pt}
                type="button"
                onClick={() => {
                  tapHaptic();
                  const text = l(preset.pt, preset.en);
                  setDailyIntention((current) => {
                    const clean = current.trim();
                    if (!clean) return `${text}.`;
                    if (clean.toLowerCase().includes(text.toLowerCase())) return current;
                    return `${clean.replace(/\.*$/, "")}. ${text}.`.slice(0, 180);
                  });
                }}
                style={{
                  border: 0, borderRadius: 999, padding: "8px 14px",
                  background: "#F8F2F0", color: "#57423D",
                  fontSize: 13, fontWeight: 600, fontFamily: "inherit", cursor: "pointer",
                }}
              >
                + {l(preset.pt, preset.en)}
              </button>
            ))}
          </div>
        </Section>

        {/* ── Passo 3 · O que influenciou ──
            10 áreas do Stitch mapeadas para fatores existentes; todos os
            outros fatores continuam nos extras recolhidos abaixo. */}
        <Section hidden={step !== 3} section="influences">
          <div style={{ display: "flex", flexWrap: "wrap", gap: 10 }}>
            {CHECKIN_INFLUENCE_AREAS.map((area) => {
              const label = INFLUENCE_AREA_LABELS[area.id];
              const Icon = label.Icon;
              return (
                <ChoiceButton
                  key={area.id}
                  active={influenceAreas.includes(area.id)}
                  onClick={() => toggleArea(area.id)}
                >
                  <span style={{ display: "inline-flex", alignItems: "center", gap: 8 }}>
                    <Icon size={18} aria-hidden="true" />
                    {l(label.pt, label.en)}
                  </span>
                </ChoiceButton>
              );
            })}
          </div>
          {!noFactorIdentified && factors.length === 0 && (
            <p style={{ margin: "16px 0 0", fontSize: 13, lineHeight: 1.5, color: "#7D444F" }}>
              {l(
                "Escolha ao menos um fator — ou abra os extras e marque que não identificou um agora.",
                "Choose at least one factor — or open the extras and mark that you did not identify one.",
              )}
            </p>
          )}
          <CollapsedExtras
            label={l("Mais fatores", "More factors")}
            open={extraFactorsOpen}
            onToggle={() => setExtraFactorsOpen((open) => !open)}
            controlsId="checkin-extra-factors"
          >
            {(["positive", "negative"] as const).map((category) => (
              <div key={category} style={{ marginBottom: 16 }}>
                <p style={{ margin: "0 0 9px", fontSize: 12, fontWeight: 800, color: category === "positive" ? "#C98A9B" : "#7D444F" }}>
                  {category === "positive" ? l("O que ajudou", "What helped") : l("O que pesou", "What weighed on you")}
                </p>
                <div style={{ display: "flex", flexWrap: "wrap", gap: 8 }}>
                  {FACTORS.filter((factor) => factor.category === category).map((factor) => (
                    <ChoiceButton key={factor.id} active={factors.includes(factor.id)} onClick={() => toggleFactor(factor.id)}>
                      {t(`checkin.factors.${factor.id}`)}
                    </ChoiceButton>
                  ))}
                </div>
              </div>
            ))}
            <ChoiceButton active={noFactorIdentified} onClick={() => {
              const next = !noFactorIdentified;
              setNoFactorIdentified(next);
              if (next) { setFactors([]); setInfluenceAreas([]); }
            }}>
              {l("Não identifiquei um fator agora", "I did not identify a factor right now")}
            </ChoiceButton>
          </CollapsedExtras>
        </Section>

        {/* ── Passo 4 · Corpo ──
            As 6 escalas 1–5 ficam visíveis no card (Stitch), mapeadas para
            os campos 1–10 existentes. O resto que a tela já coletava —
            horas de sono, ciclo, medicação, foco profundo, tipo do dia —
            continua nos extras recolhidos abaixo, sem apagar dado nenhum. */}
        <Section hidden={step !== 4} section="optional-context">
          <div style={{ background: "#FFFFFF", borderRadius: 24, padding: "6px 20px" }}>
            <FivePointScale label={l("Sono", "Sleep")} value={sono} onChange={setSono} />
            <FivePointScale label={l("Clareza", "Clarity")} value={clareza} onChange={setClareza} />
            <FivePointScale label={l("Irritabilidade", "Irritability")} value={irritabilidade} onChange={setIrritabilidade} />
            <FivePointScale label={l("Físico", "Physical")} value={fisico} onChange={setFisico} />
            <FivePointScale label={l("Carga social", "Social load")} value={social} onChange={setSocial} />
            <FivePointScale label={l("Foco", "Focus")} value={focusScore} onChange={setFocusScore} last />
          </div>
          <CollapsedExtras
            label={contextOpen ? l("Esconder detalhes", "Hide details") : l("Mais detalhes do corpo", "More body details")}
            open={contextOpen}
            onToggle={() => setContextOpen((open) => {
              const isOpen = !open;
              trackProductEvent("checkin.optional_context_toggled.v1", "checkin", { isOpen, section: "context" });
              return isOpen;
            })}
            controlsId="checkin-context-details"
          >
            <div style={{ display: "grid", gap: 20 }}>
              <ScoreSlider label={l("Horas de sono", "Sleep hours")} value={sleepHours} onChange={setSleepHours} min={3} max={12} suffix="h" emptyHint={l("arraste", "drag")} />
              {showMenstrualBlock && smartCycle.showDirectly && (
                <Section
                  section="cycle-window"
                  title={l("Ciclo", "Cycle")}
                  subtitle={
                    smartCycle.cycleDay !== null && smartCycle.phaseLabelPt
                      ? l(
                          `Dia ${smartCycle.cycleDay} · Fase ${smartCycle.phaseLabelPt}`,
                          `Day ${smartCycle.cycleDay} · ${smartCycle.phaseLabelEn ?? smartCycle.phaseLabelPt} phase`,
                        )
                      : undefined
                  }
                >
                  <div data-choice-group="menstrual-status">
                    <ChoiceButton
                      active={isFlowing === true}
                      ariaLabel={cycleQuestionLabel}
                      onClick={() => {
                        const next = isFlowing === true ? null : true;
                        setIsFlowing(next);
                        if (next === true) {
                          setFlowDay(smartCycle.mode === "active_flow" && smartCycle.cycleDay ? smartCycle.cycleDay : 1);
                        } else {
                          setFlowDay(null);
                          setFlowIntensity(null);
                          setSymptomLevels({});
                        }
                      }}
                    >
                      {isFlowing === true ? `✓ ${cycleQuestionLabel}` : cycleQuestionLabel}
                    </ChoiceButton>
                    {isFlowing === true && (
                      <div style={{ marginTop: 12, display: "grid", gap: 12 }}>
                        <fieldset data-choice-group="flow-intensity" style={{ margin: 0, padding: 0, border: 0 }}>
                          <legend style={{ margin: "0 0 8px", padding: 0, fontSize: 12, fontWeight: 700 }}>{l("Intensidade do fluxo", "Flow intensity")}</legend>
                          <div style={{ display: "grid", gridTemplateColumns: "repeat(3, 1fr)", gap: 7 }}>
                            {(["leve", "moderado", "intenso"] as FlowIntensity[]).map((intensity) => (
                              <ChoiceButton key={intensity} active={flowIntensity === intensity} onClick={() => setFlowIntensity(flowIntensity === intensity ? null : intensity)}>
                                {{ leve: l("Leve", "Light"), moderado: l("Moderado", "Moderate"), intenso: l("Intenso", "Heavy") }[intensity]}
                              </ChoiceButton>
                            ))}
                          </div>
                        </fieldset>
                        {(["colica", "dorCabeca"] as const).map((symptom) => (
                          <div key={symptom}>
                            <p style={{ margin: "0 0 8px", fontSize: 12, fontWeight: 700 }}>{symptom === "colica" ? l("Cólica", "Cramps") : l("Dor de cabeça", "Headache")}</p>
                            <div style={{ display: "grid", gridTemplateColumns: "repeat(3, 1fr)", gap: 7 }}>
                              {([1, 2, 3] as const).map((level) => (
                                <ChoiceButton
                                  key={level}
                                  active={symptomLevels[symptom] === level}
                                  onClick={() => setSymptomLevels((current) => ({ ...current, [symptom]: current[symptom] === level ? undefined : level }))}
                                >
                                  {level}
                                </ChoiceButton>
                              ))}
                            </div>
                          </div>
                        ))}
                      </div>
                    )}
                  </div>
                </Section>
              )}
              {showMenstrualBlock && !smartCycle.showDirectly && (
                <div data-choice-group="menstrual-early">
                  {smartCycle.cycleDay !== null && smartCycle.phaseLabelPt && (
                    <p style={{ margin: "0 0 6px", fontSize: 11.5, color: "#57423D", fontWeight: 600 }}>
                      {l(
                        `Ciclo: dia ${smartCycle.cycleDay} · ${smartCycle.phaseLabelPt}`,
                        `Cycle: day ${smartCycle.cycleDay} · ${smartCycle.phaseLabelEn ?? smartCycle.phaseLabelPt}`,
                      )}
                    </p>
                  )}
                  {!earlyPeriodOpen && isFlowing !== true ? (
                    <button
                      type="button"
            className="airia-plain-btn"
                      onClick={() => { tapHaptic(); setEarlyPeriodOpen(true); }}
                      style={{
                        border: 0,
                        background: "transparent",
                        padding: "4px 0",
                        fontSize: 12,
                        fontWeight: 700,
                        color: "#7D444F",
                        textDecoration: "underline",
                        cursor: "pointer",
                        fontFamily: "inherit",
                      }}
                    >
                      {smartCycle.mode === "unconfigured"
                        ? l("Registrar início da menstruação", "Log period start")
                        : l("Menstruação veio antes? Registrar", "Period started early? Log it")}
                    </button>
                  ) : (
                    <div style={{ display: "grid", gap: 10 }}>
                      <ChoiceButton
                        active={isFlowing === true}
                        ariaLabel={l("Minha menstruação começou hoje", "My period started today")}
                        onClick={() => {
                          const next = isFlowing === true ? null : true;
                          setIsFlowing(next);
                          if (next === true) {
                            setFlowDay(1);
                          } else {
                            setFlowDay(null);
                            setFlowIntensity(null);
                            setSymptomLevels({});
                          }
                        }}
                      >
                        {isFlowing === true
                          ? `✓ ${l("Menstruação começou hoje", "Period started today")}`
                          : l("Menstruação começou hoje", "Period started today")}
                      </ChoiceButton>
                      {isFlowing === true && (
                        <fieldset data-choice-group="flow-intensity" style={{ margin: 0, padding: 0, border: 0 }}>
                          <legend style={{ margin: "0 0 8px", padding: 0, fontSize: 12, fontWeight: 700 }}>{l("Intensidade do fluxo", "Flow intensity")}</legend>
                          <div style={{ display: "grid", gridTemplateColumns: "repeat(3, 1fr)", gap: 7 }}>
                            {(["leve", "moderado", "intenso"] as FlowIntensity[]).map((intensity) => (
                              <ChoiceButton key={intensity} active={flowIntensity === intensity} onClick={() => setFlowIntensity(flowIntensity === intensity ? null : intensity)}>
                                {{ leve: l("Leve", "Light"), moderado: l("Moderado", "Moderate"), intenso: l("Intenso", "Heavy") }[intensity]}
                              </ChoiceButton>
                            ))}
                          </div>
                        </fieldset>
                      )}
                    </div>
                  )}
                </div>
              )}
              {showMedicationQuestion && (
                <BooleanChoice value={medicationTakenToday} onChange={setMedicationTakenToday} legend={l("Tomou a medicação hoje?", "Did you take medication today?")} group="medication-status" yes={l("Sim", "Yes")} no={l("Não", "No")} />
              )}
              <BooleanChoice value={hyperfocusOccurred} onChange={setHyperfocusOccurred} legend={l("Entrou em foco profundo?", "Did you enter deep focus?")} group="hyperfocus-status" yes={l("Sim", "Yes")} no={l("Não", "No")} />
              <fieldset data-choice-group="day-type" style={{ margin: 0, padding: 0, border: 0 }}>
                <legend style={{ margin: "0 0 8px", padding: 0, fontSize: 13, fontWeight: 800, color: "#1D1B1A" }}>{l("Tipo do dia", "Day type")}</legend>
                <div style={{ display: "grid", gridTemplateColumns: "repeat(2, 1fr)", gap: 8 }}>
                  {(["up", "down", "mixed", "stable"] as DayType[]).map((type) => (
                    <ChoiceButton key={type} active={dayType === type} onClick={() => setDayType(dayType === type ? null : type)}>
                      {{ up: l("Para cima", "Up"), down: l("Para baixo", "Down"), mixed: l("Misto", "Mixed"), stable: l("Estável", "Stable") }[type]}
                    </ChoiceButton>
                  ))}
                </div>
                {dayType === "mixed" && <input value={mixedEpisodeNote} onChange={(event) => setMixedEpisodeNote(event.target.value)} maxLength={500} placeholder={t("checkin.mixedPlaceholder")} style={{ width: "100%", boxSizing: "border-box", marginTop: 8, padding: 12, borderRadius: 14, border: "1.5px solid #DEC0B9", fontFamily: "inherit" }} />}
              </fieldset>
            </div>
          </CollapsedExtras>
        </Section>

        {/* ── Passo 5 · Voz ou texto ──
            A voz saiu do passo 1 e mora aqui: microfone grande, divisor,
            textarea. A nota continua sendo o sinal de maior peso no
            servidor — por isso ela é a tela inteira, não um extra. */}
        <Section hidden={step !== 5} section="voice-note">
          <div style={{ background: "#FFFFFF", borderRadius: 24, padding: "30px 22px 26px", textAlign: "center" }}>
            <button
              type="button"
            className="airia-plain-btn"
              onClick={startVoiceCheckin}
              disabled={voiceLoading}
              aria-label={isListening ? t("checkin.listeningStop") : l("Gravar um áudio rápido", "Record a quick audio")}
              style={{
                width: 92, height: 92, borderRadius: "50%",
                border: `1.5px solid ${isListening ? "#FDB2BF" : "#DEC0B9"}`,
                background: isListening ? "#FFD9DE" : "#FEF8F6",
                display: "inline-flex", alignItems: "center", justifyContent: "center",
                color: "#1D1B1A", cursor: voiceLoading ? "wait" : "pointer",
                transition: "background 200ms ease, border-color 200ms ease",
              }}
            >
              {voiceLoading ? <Loader size={34} /> : isListening ? <MicOff size={34} /> : <Mic size={34} />}
            </button>
            <p style={{ margin: "18px 0 4px", fontSize: 18, fontWeight: 800, color: "#1D1B1A" }}>
              {voiceLoading
                ? t("checkin.processing")
                : isListening
                  ? t("checkin.listeningStop")
                  : l("Gravar um áudio rápido", "Record a quick audio")}
            </p>
            <p style={{ margin: 0, fontSize: 14, color: "#57423D" }}>
              {l("Toque no microfone para começar a falar", "Tap the microphone to start speaking")}
            </p>
            <div aria-live="polite" aria-atomic="true">
              {voiceTranscript && <p style={{ margin: "14px 0 0", fontSize: 13, color: "#57423D", lineHeight: 1.5 }}>“{voiceTranscript}”</p>}
              {voiceError && <p role="alert" style={{ margin: "14px 0 0", fontSize: 13, color: "#7D444F" }}>{voiceError}</p>}
            </div>
          </div>

          <div aria-hidden="true" style={{ display: "flex", alignItems: "center", gap: 14, margin: "24px 0" }}>
            <span style={{ flex: 1, height: 1, background: "#DEC0B9" }} />
            <span style={{ fontSize: 13, color: "#57423D" }}>{l("ou escreva livremente", "or write freely")}</span>
            <span style={{ flex: 1, height: 1, background: "#DEC0B9" }} />
          </div>

          <label htmlFor="checkin-note" style={{ position: "absolute", width: 1, height: 1, overflow: "hidden", clip: "rect(0 0 0 0)", whiteSpace: "nowrap" }}>
            {l("Escreva livremente sobre seu momento", "Write freely about your moment")}
          </label>
          <textarea
            id="checkin-note"
            value={note}
            onChange={(event) => setNote(event.target.value)}
            rows={5}
            maxLength={5000}
            placeholder={l("Escreva livremente sobre seu momento", "Write freely about your moment")}
            style={{
              width: "100%", boxSizing: "border-box",
              padding: "18px 20px", borderRadius: 24,
              border: "1.5px solid #DEC0B9", background: "#FFFFFF",
              fontSize: 16, lineHeight: 1.55, color: "#1D1B1A",
              fontFamily: "inherit", resize: "vertical",
            }}
          />
        </Section>

        {submitError && (
          <p
            role="alert"
            aria-live="assertive"
            style={{
              margin: "0 0 14px", padding: "12px 16px", borderRadius: 16,
              background: "#FFD9DE", color: "#51212B",
              fontSize: 14, lineHeight: 1.5,
            }}
          >
            {submitError}
          </p>
        )}

        {/* Continuar nunca trava: validação é suave e só o Concluir volta
            ao passo pendente, dizendo o que falta. */}
        {expressMode && step === 1 && (
          <div style={{ display: "grid", gap: 12 }}>
            <button type="button" className="airia-plain-btn" onClick={() => handleSubmit("express")} disabled={isSaving} style={{ width: "100%", minHeight: 60, borderRadius: 999, border: 0, background: "#C98A9B", color: "#FFFFFF", fontSize: 17, fontWeight: 800, fontFamily: "inherit", cursor: "pointer" }}>
              {isSaving ? l("Registrando...", "Saving...") : l("Concluir registro rápido", "Finish quick check-in")}
            </button>
            <button type="button" className="airia-plain-btn" onClick={() => { tapHaptic(); setExpressMode(false); setStep(2); }} style={{ width: "100%", minHeight: 56, borderRadius: 999, border: "1.5px solid #DEC0B9", background: "#FFFFFF", color: "#1D1B1A", fontSize: 16, fontWeight: 800, fontFamily: "inherit", cursor: "pointer" }}>
              {l("Quero completar com mais detalhes", "I want to add more details")}
            </button>
            <p style={{ margin: 0, textAlign: "center", fontSize: 13, color: "#57423D" }}>{l("Humor e energia já bastam. O resto é opcional e nada do que você marcou se perde.", "Mood and energy are enough. The rest is optional and nothing you picked is lost.")}</p>
          </div>
        )}
        {step < 5 && !(expressMode && step === 1) && (
          <button
            type="button"
            className="airia-plain-btn"
            onClick={() => { tapHaptic(); setSubmitError(null); setStep(step + 1); }}
            style={{
              width: "100%", minHeight: 60, borderRadius: 999, border: 0,
              background: "#C98A9B", color: "#FFFFFF",
              fontSize: 17, fontWeight: 800, fontFamily: "inherit", cursor: "pointer",
            }}
          >
            {l("Continuar", "Continue")}
          </button>
        )}
        {step === 5 && (
          <AuraButtonV2
            variant="primary"
            onClick={() => handleSubmit("full")}
            disabled={isSaving}
            style={{ width: "100%", minHeight: 60, borderRadius: 999, fontSize: 17, fontWeight: 800 }}
          >
            {isSaving ? l("Registrando...", "Saving...") : l("Concluir check-in", "Finish check-in")}
          </AuraButtonV2>
        )}
      </div>
    </div>
  );
}
