import { useEffect, useMemo, useRef, useState } from "react";
import { useTranslation } from "react-i18next";
import { useNavigate } from "react-router-dom";
import { Check, ChevronDown, ChevronLeft, Loader, Mic, MicOff } from "lucide-react";

import { AuraButtonV2 } from "../components/editorial/AuraButtonV2";
import { useAuraStore } from "../features/aura/store";
import { tracksMenstrualCycle } from "../features/aura/onboarding";
import {
  computePresenceFlowReading,
  computeSmartCyclePrompt,
  getSavedDailyIntention,
  saveDailyIntentionLocal,
  type PresenceState,
} from "../features/aura/presence-flow";
import { PRESENCE_CHOICES } from "../features/story-onboarding/steps";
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
  missingCheckinAnswers,
  finalizeContextualCheckin,
  parseVoiceCheckinResponse,
} from "./checkin-form-model";
import "../styles/aura.css";
import "../styles/editorial.css";

const FACTORS = [
  { id: "slept_well", icon: "😴", category: "positive" },
  { id: "slept_little", icon: "🪫", category: "negative" },
  { id: "woke_up_night", icon: "🌑", category: "negative" },
  { id: "exercise", icon: "🏃", category: "positive" },
  { id: "no_exercise", icon: "🪑", category: "negative" },
  { id: "healthy_meal", icon: "🥗", category: "positive" },
  { id: "skipped_meals", icon: "😶", category: "negative" },
  { id: "took_meds", icon: "💊", category: "positive" },
  { id: "forgot_meds", icon: "🔴", category: "negative" },
  { id: "fresh_air", icon: "🌿", category: "positive" },
  { id: "good_talk", icon: "💬", category: "positive" },
  { id: "kind_words", icon: "❤️", category: "positive" },
  { id: "support", icon: "🤝", category: "positive" },
  { id: "social_drain", icon: "😮‍💨", category: "negative" },
  { id: "loneliness", icon: "🫥", category: "negative" },
  { id: "relationship_conflict", icon: "💔", category: "negative" },
  { id: "focused_session", icon: "🔥", category: "positive" },
  { id: "hyperfocus_stuck", icon: "🌀", category: "negative" },
  { id: "small_win", icon: "⭐", category: "positive" },
  { id: "finished_task", icon: "✅", category: "positive" },
  { id: "feeling_valued", icon: "🏆", category: "positive" },
  { id: "work_pressure", icon: "⚙️", category: "negative" },
  { id: "plan_changed", icon: "🔄", category: "negative" },
  { id: "hard_decision", icon: "⚖️", category: "negative" },
  { id: "dissociated", icon: "🌫️", category: "negative" },
  { id: "low_dopamine", icon: "🩶", category: "negative" },
  { id: "stuck", icon: "🪨", category: "negative" },
  { id: "overwhelmed", icon: "🌊", category: "negative" },
  { id: "self_trust", icon: "💪", category: "positive" },
  { id: "rest", icon: "🛋️", category: "positive" },
  { id: "fiz_algo_gosto", icon: "🎨", category: "positive" },
  { id: "financial_stress", icon: "💸", category: "negative" },
  { id: "bad_news", icon: "📰", category: "negative" },
  { id: "pms_symptoms", icon: "🌸", category: "negative" },
  { id: "heavy_period", icon: "🩸", category: "negative" },
] as const;

const EMOTIONS = [
  { id: "radiant", emoji: "✨" }, { id: "calm", emoji: "😌" },
  { id: "happy", emoji: "🙂" }, { id: "anxious", emoji: "😰" },
  { id: "tired", emoji: "😴" }, { id: "focused", emoji: "🔥" },
  { id: "sad", emoji: "😢" }, { id: "angry", emoji: "😤" },
  { id: "stressed", emoji: "😵" }, { id: "sensitive", emoji: "🌙" },
  { id: "exhausted", emoji: "😩" }, { id: "agitated", emoji: "🫨" },
] as const;

const EMOTION_TO_MOOD: Record<string, MoodOption> = {
  radiant: "focada", focused: "focada", calm: "equilibrada", happy: "equilibrada",
  anxious: "tensa", stressed: "tensa", tired: "cansada", exhausted: "cansada",
  sad: "sensivel", sensitive: "sensivel", angry: "sobrecarregada", agitated: "sobrecarregada",
};

export const INITIAL_EMOTIONS_SELECTED: string[] = [];

export function toggleEmotionSelection(current: string[], emotionId: string, maxSelections = 3): string[] {
  if (current.includes(emotionId)) return current.filter((id) => id !== emotionId);
  if (current.length >= maxSelections) return current;
  return [...current, emotionId];
}

function Section({ title, subtitle, children, section, hidden }: {
  title: string;
  subtitle?: string;
  children: React.ReactNode;
  section: string;
  hidden?: boolean;
}) {
  if (hidden) return null;
  return (
    <section data-section={section} style={{ marginBottom: 28 }}>
      <h2 style={{ margin: "0 0 4px", fontSize: 18, color: "var(--text-1)" }}>{title}</h2>
      {subtitle && <p style={{ margin: "0 0 14px", fontSize: 12, lineHeight: 1.5, color: "var(--text-3)" }}>{subtitle}</p>}
      {children}
    </section>
  );
}

function ChoiceButton({ active, onClick, children, ariaLabel }: {
  active: boolean;
  onClick: () => void;
  children: React.ReactNode;
  ariaLabel?: string;
}) {
  return (
    <button
      type="button"
      aria-label={ariaLabel}
      aria-pressed={active}
      onClick={() => { tapHaptic(); onClick(); }}
      style={{
        minHeight: 42,
        borderRadius: 12,
        border: `1.5px solid ${active ? "var(--phase-accent)" : "var(--airia-border)"}`,
        background: active ? "var(--phase-accent-soft)" : "var(--airia-surface)",
        color: active ? "var(--phase-accent-text)" : "var(--text-2)",
        padding: "8px 10px",
        fontWeight: active ? 800 : 600,
        cursor: "pointer",
        transition: "background 220ms ease, border-color 220ms ease, color 220ms ease",
      }}
    >
      {children}
    </button>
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

function ScoreSlider({ label, value, onChange, min = 1, max = 10, suffix = "", emptyHint }: {
  label: string;
  value: number | null;
  onChange: (value: number | null) => void;
  min?: number;
  max?: number;
  suffix?: string;
  emptyHint: string;
}) {
  const l = useLocalizedCopy();
  const answered = value !== null;
  const sliderValue = answered ? value : sliderRestingValue(min, max);
  const inputId = `score-slider-${label.replace(/\s+/g, "-").toLowerCase()}`;

  return (
    <div style={{ margin: "0 0 16px" }}>
      <div style={{ display: "flex", alignItems: "baseline", justifyContent: "space-between", gap: 8, margin: "0 0 6px" }}>
        <label htmlFor={inputId} style={{ fontSize: 12, fontWeight: 800, color: "var(--text-2)" }}>{label}</label>
        <span
          aria-hidden="true"
          style={{
            fontSize: answered ? 18 : 13,
            fontWeight: 800,
            color: answered ? "var(--phase-accent-text)" : "var(--text-3)",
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
          accentColor: answered ? "var(--phase-accent-solid)" : "var(--warm-border-2)",
          background: "transparent",
          opacity: answered ? 1 : 0.55,
          // Sem isso o Android não repassa o arrasto horizontal para o input,
          // porque o container do check-in já captura o gesto de scroll.
          touchAction: "none",
        }}
      />
      <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", gap: 8, marginTop: -2 }}>
        <span style={{ fontSize: 10, color: "var(--text-3)", fontVariantNumeric: "tabular-nums" }}>{min}{suffix}</span>
        {answered && (
          <button
            type="button"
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
        <span style={{ fontSize: 10, color: "var(--text-3)", fontVariantNumeric: "tabular-nums" }}>{max}{suffix}</span>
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
  const [humor, setHumor] = useState<number | null>(null);
  const [energia, setEnergia] = useState<number | null>(null);
  const [presenceState, setPresenceState] = useState<PresenceState | null>(null);
  const [dailyIntention, setDailyIntention] = useState<string>(() =>
    getSavedDailyIntention(dayContext.localDate, state.checkinHistory ?? []),
  );
  const [earlyPeriodOpen, setEarlyPeriodOpen] = useState(false);
  const [emotions, setEmotions] = useState<string[]>(INITIAL_EMOTIONS_SELECTED);
  const [factors, setFactors] = useState<string[]>([]);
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
        if (result.emotions?.length) setEmotions(result.emotions.slice(0, 3));
        if (result.factors?.length) {
          setFactors((current) => mergeVoiceFactors(current, result.factors));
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

  const missing = missingCheckinAnswers({ humor, energia, factors, noFactorIdentified });
  const canSubmit = missing.length === 0;

  async function handleSubmit() {
    if (isSaving) return;
    if (!canSubmit) {
      trackProductEvent("checkin.validation_blocked.v1", "checkin", {
        missingFieldCodes: missing.map((field) => field === "humor" ? "mood" : field === "energia" ? "energy" : "factors"),
      });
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
        ...(cleanIntention ? { dailyIntention: cleanIntention } : {}),
      };
      const entry = buildContextualCheckinEntry({
        humor,
        energia,
        emotions,
        factors,
        noFactorIdentified,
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
        <div style={{ display: "flex", alignItems: "center", gap: 8, margin: "8px 0 22px" }}>
          <button type="button" aria-label={l("Voltar", "Back")} onClick={() => navigate(-1)} style={{ border: 0, background: "none", padding: 4, color: "var(--text-1)" }}>
            <ChevronLeft size={22} />
          </button>
          <p style={{ margin: 0, fontSize: 12, color: "var(--text-3)", fontWeight: 600 }}>{dayContext.dateWithWeekdayLabel}</p>
        </div>

        <div aria-label={l(`Passo ${step} de 5`, `Step ${step} of 5`)} style={{ margin: "0 0 24px" }}>
          <div style={{ height: 8, borderRadius: 99, background: "rgba(61,103,77,.15)", overflow: "hidden" }}>
            <div style={{ height: "100%", width: `${step * 20}%`, borderRadius: 99, background: "#3D674D", transition: "width 300ms ease" }} />
          </div>
          <p style={{ margin: "8px 0 0", fontSize: 12, fontWeight: 700, color: "var(--text-3)" }}>{l(`Passo ${step} de 5`, `Step ${step} of 5`)}</p>
        </div>

        <Section hidden={step !== 1} section="voice-emotion" title={l("Como você está agora?", "How are you right now?")} subtitle={l("Fale livremente ou escolha até três emoções.", "Speak freely or choose up to three emotions.")}>
          <button type="button" onClick={startVoiceCheckin} disabled={voiceLoading} style={{ width: "100%", minHeight: 56, borderRadius: 16, border: "1.5px solid var(--accent-peach)", background: "var(--accent-peach-a3)", display: "flex", alignItems: "center", justifyContent: "center", gap: 10, color: "var(--accent-peach-ink)", fontWeight: 800 }}>
            {voiceLoading ? <Loader size={19} /> : isListening ? <MicOff size={19} /> : <Mic size={19} />}
            {voiceLoading ? t("checkin.processing") : isListening ? t("checkin.listeningStop") : t("checkin.speakHow")}
          </button>
          <div aria-live="polite" aria-atomic="true">
            {voiceTranscript && <p style={{ fontSize: 12, color: "var(--text-3)", lineHeight: 1.5 }}>“{voiceTranscript}”</p>}
            {voiceError && <p role="alert" style={{ fontSize: 12, color: "var(--accent-peach-ink)" }}>{voiceError}</p>}
          </div>
          <div style={{ display: "grid", gridTemplateColumns: "repeat(3, minmax(0, 1fr))", gap: 8, marginTop: 14 }}>
            {EMOTIONS.map((emotion) => (
              <ChoiceButton key={emotion.id} active={emotions.includes(emotion.id)} onClick={() => setEmotions((current) => toggleEmotionSelection(current, emotion.id))}>
                <span style={{ display: "block", fontSize: 22 }}>{emotion.emoji}</span>
                <span style={{ display: "block", fontSize: 10 }}>{t(`${emotionLabelNamespace}.${emotion.id}`)}</span>
              </ChoiceButton>
            ))}
          </div>
        </Section>

        <Section hidden={step !== 1} section="mood-energy" title={l("Humor e energia", "Mood and energy")}>
          <ScoreSlider label={l("Humor", "Mood")} value={humor} onChange={setHumor} emptyHint={l("arraste", "drag")} />
          <ScoreSlider label={l("Energia", "Energy")} value={energia} onChange={setEnergia} emptyHint={l("arraste", "drag")} />
          {liveReading && (
            <div
              role="status"
              style={{
                display: "flex",
                alignItems: "center",
                gap: 10,
                borderRadius: 14,
                padding: "10px 13px",
                background: liveReading.surfaceBg,
                border: `1.5px solid ${liveReading.glow}`,
                transition: "all 260ms ease",
              }}
            >
              <span
                aria-hidden="true"
                style={{
                  width: 10,
                  height: 10,
                  borderRadius: "50%",
                  background: liveReading.accent,
                  flexShrink: 0,
                }}
              />
              <div>
                <strong style={{ display: "block", fontSize: 13, color: "var(--text-1)" }}>
                  {l(liveReading.labelPt, liveReading.labelEn)}
                </strong>
                <span style={{ display: "block", fontSize: 11.5, color: "var(--text-2)" }}>
                  {l(liveReading.shortCuePt, liveReading.shortCueEn)}
                </span>
              </div>
            </div>
          )}
        </Section>

        <Section
          hidden={step !== 2}
          section="presence"
          title={l("Onde está sua mente agora?", "Where is your mind right now?")}
        >
          <div style={{ display: "grid", gridTemplateColumns: "repeat(3, minmax(0, 1fr))", gap: 8 }}>
            {PRESENCE_CHOICES.map((choice) => {
              const active = presenceState === choice.id;
              const enLabel = choice.id === "past" ? "In the past" : choice.id === "present" ? "In the present" : "In the future";
              return (
                <ChoiceButton
                  key={choice.id}
                  active={active}
                  onClick={() => setPresenceState(active ? null : choice.id)}
                >
                  <span style={{ display: "block", fontSize: 12, fontWeight: active ? 800 : 700 }}>
                    {l(choice.label, enLabel)}
                  </span>
                </ChoiceButton>
              );
            })}
          </div>
          <input
            type="text"
            value={dailyIntention}
            onChange={(event) => setDailyIntention(event.target.value)}
            maxLength={180}
            placeholder={l("Intenção de hoje (opcional) — ex.: terminar com leveza", "Today's intention (optional) — e.g. finish with ease")}
            aria-label={l("Intenção de hoje", "Today's intention")}
            style={{
              width: "100%",
              boxSizing: "border-box",
              marginTop: 10,
              padding: "11px 12px",
              borderRadius: 12,
              border: "1.5px solid var(--warm-border-2)",
              background: "rgba(255,255,255,.78)",
              fontSize: 13,
              color: "var(--text-1)",
              fontFamily: "inherit",
            }}
          />
        </Section>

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

        <Section hidden={step !== 3} section="influences" title={l("O que influenciou?", "What influenced this?")}>
          {(["positive", "negative"] as const).map((category) => (
            <div key={category} style={{ marginBottom: 14 }}>
              <p style={{ margin: "0 0 8px", fontSize: 11, fontWeight: 800, color: category === "positive" ? "var(--accent-sage)" : "#C44444" }}>
                {category === "positive" ? l("O que ajudou", "What helped") : l("O que pesou", "What weighed on you")}
              </p>
              <div style={{ display: "flex", flexWrap: "wrap", gap: 7 }}>
                {FACTORS.filter((factor) => factor.category === category).map((factor) => (
                  <ChoiceButton key={factor.id} active={factors.includes(factor.id)} onClick={() => toggleFactor(factor.id)}>
                    {factor.icon} {t(`checkin.factors.${factor.id}`)}
                  </ChoiceButton>
                ))}
              </div>
            </div>
          ))}
          <ChoiceButton active={noFactorIdentified} onClick={() => {
            const next = !noFactorIdentified;
            setNoFactorIdentified(next);
            if (next) setFactors([]);
          }}>
            {l("Não identifiquei um fator agora", "I did not identify a factor right now")}
          </ChoiceButton>
          {!noFactorIdentified && factors.length === 0 && (
            <p style={{ margin: "10px 0 0", fontSize: 12, color: "#A24B43" }}>
              {l("Escolha ao menos um fator ou marque que não identificou um agora.", "Choose at least one factor or mark that you did not identify one.")}
            </p>
          )}
        </Section>

        {/* ── Detalhes recolhidos ──
            Esta seção é a maior da tela e é inteira opcional: onze campos que
            ninguém precisa responder para registrar o dia. Aberta por padrão,
            ela transformava o check-in num questionário longo e empurrava o
            botão de registrar para fora da tela. Recolhida, o obrigatório cabe
            de uma vez e quem quiser detalhar continua a um toque. ── */}
        <Section hidden={step !== 4} section="optional-context" title={l("Detalhes do contexto", "Context details")} subtitle={l("Opcionais, mas importantes para correlações mais precisas.", "Optional, but important for more precise correlations.")}>
          <button
            type="button"
            aria-expanded={contextOpen}
            aria-controls="checkin-context-details"
            onClick={() => {
              tapHaptic();
              setContextOpen((open) => {
                const isOpen = !open;
                trackProductEvent("checkin.optional_context_toggled.v1", "checkin", { isOpen, section: "context" });
                return isOpen;
              });
            }}
            style={{
              width: "100%",
              minHeight: 46,
              marginBottom: contextOpen ? 16 : 0,
              borderRadius: 12,
              border: "1.5px solid var(--warm-border-2)",
              background: "rgba(255,255,255,.78)",
              color: "var(--text-2)",
              fontSize: 13,
              fontWeight: 700,
              fontFamily: "inherit",
              cursor: "pointer",
              display: "flex",
              alignItems: "center",
              justifyContent: "space-between",
              padding: "0 14px",
            }}
          >
            <span>
              {contextOpen
                ? l("Esconder detalhes", "Hide details")
                : l("Detalhar sono, foco e mais", "Add sleep, focus and more")}
            </span>
            <ChevronDown
              size={17}
              aria-hidden="true"
              style={{ transform: contextOpen ? "rotate(180deg)" : "none", transition: "transform 180ms ease" }}
            />
          </button>
          <div id="checkin-context-details" hidden={!contextOpen} style={{ display: contextOpen ? "grid" : "none", gap: 18 }}>
            <div>
              <ScoreSlider label={l("Qualidade do sono", "Sleep quality")} value={sono} onChange={setSono} emptyHint={l("arraste", "drag")} />
              <ScoreSlider label={l("Horas de sono", "Sleep hours")} value={sleepHours} onChange={setSleepHours} min={3} max={12} suffix="h" emptyHint={l("arraste", "drag")} />
            </div>
            {/* Clareza e irritabilidade tinham coluna no banco, campo no contrato
                e nenhuma pergunta. A irritabilidade é a que pesa: o motor lê o
                valor na agregação diária e a Airia usa nível alto para baixar a
                exigência do dia — sem coleta, os dois liam null para sempre. */}
            <ScoreSlider label={l("Clareza mental", "Mental clarity")} value={clareza} onChange={setClareza} emptyHint={l("arraste", "drag")} />
            <ScoreSlider label={l("Irritabilidade", "Irritability")} value={irritabilidade} onChange={setIrritabilidade} emptyHint={l("arraste", "drag")} />
            <ScoreSlider label={l("Estado físico", "Physical state")} value={fisico} onChange={setFisico} emptyHint={l("arraste", "drag")} />
            <ScoreSlider label={l("Carga social", "Social load")} value={social} onChange={setSocial} emptyHint={l("arraste", "drag")} />

            {/* ── Ciclo: uma marcação por mês, não uma pergunta por dia ──
                A pergunta anterior era sobre estar menstruada no dia, repetida
                em todo check-in — inclusive no dia seguinte ao que a pessoa já
                tinha dito que sim, e ao lado dos fatores "Sintomas de TPM" e
                "Ciclo intenso hoje", que perguntam quase a mesma coisa.

                O único fato que o app não consegue deduzir é QUANDO o fluxo
                começou. Dado esse, dia do ciclo, fase, próxima menstruação e
                janela fértil são conta — `lib/menstrual-cycle.ts` faz. Por isso
                a pergunta virou "começou hoje?" e só aparece perto da janela
                prevista ou quando faz tempo demais sem registro.

                A intensidade continua sendo perguntada enquanto há fluxo: é o
                único detalhe que nenhum cálculo deduz. O dia do fluxo saiu —
                era pedir para a pessoa contar o que o app sabe somar.

                E não é um par "Sim / Ainda não": isso é falso par. Se começou,
                ela toca; se não começou, ela não toca em nada, e a ausência do
                toque já é a resposta. Pedir um segundo toque para dizer "não"
                é cobrar trabalho para registrar um não-evento. ── */}
            {showMenstrualBlock && !smartCycle.showDirectly && (
              <div data-choice-group="menstrual-early">
                {smartCycle.cycleDay !== null && smartCycle.phaseLabelPt && (
                  <p style={{ margin: "0 0 6px", fontSize: 11.5, color: "var(--text-3)", fontWeight: 600 }}>
                    {l(
                      `Ciclo: dia ${smartCycle.cycleDay} · ${smartCycle.phaseLabelPt}`,
                      `Cycle: day ${smartCycle.cycleDay} · ${smartCycle.phaseLabelEn ?? smartCycle.phaseLabelPt}`,
                    )}
                  </p>
                )}
                {!earlyPeriodOpen && isFlowing !== true ? (
                  <button
                    type="button"
                    onClick={() => { tapHaptic(); setEarlyPeriodOpen(true); }}
                    style={{
                      border: 0,
                      background: "transparent",
                      padding: "4px 0",
                      fontSize: 12,
                      fontWeight: 700,
                      color: "var(--accent-peach-ink)",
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
              <div>
                <BooleanChoice value={medicationTakenToday} onChange={setMedicationTakenToday} legend={l("Tomou a medicação hoje?", "Did you take medication today?")} group="medication-status" yes={l("Sim", "Yes")} no={l("Não", "No")} />
              </div>
            )}
            <ScoreSlider label={l("Foco", "Focus")} value={focusScore} onChange={setFocusScore} emptyHint={l("arraste", "drag")} />
            <div>
              <BooleanChoice value={hyperfocusOccurred} onChange={setHyperfocusOccurred} legend={l("Entrou em foco profundo?", "Did you enter deep focus?")} group="hyperfocus-status" yes={l("Sim", "Yes")} no={l("Não", "No")} />
            </div>
            <fieldset data-choice-group="day-type" style={{ margin: 0, padding: 0, border: 0 }}>
              <legend style={{ margin: "0 0 8px", padding: 0, fontSize: 12, fontWeight: 800 }}>{l("Tipo do dia", "Day type")}</legend>
              <div style={{ display: "grid", gridTemplateColumns: "repeat(2, 1fr)", gap: 7 }}>
                {(["up", "down", "mixed", "stable"] as DayType[]).map((type) => (
                  <ChoiceButton key={type} active={dayType === type} onClick={() => setDayType(dayType === type ? null : type)}>
                    {{ up: l("Para cima", "Up"), down: l("Para baixo", "Down"), mixed: l("Misto", "Mixed"), stable: l("Estável", "Stable") }[type]}
                  </ChoiceButton>
                ))}
              </div>
              {dayType === "mixed" && <input value={mixedEpisodeNote} onChange={(event) => setMixedEpisodeNote(event.target.value)} maxLength={500} placeholder={t("checkin.mixedPlaceholder")} style={{ width: "100%", boxSizing: "border-box", marginTop: 8, padding: 11, borderRadius: 10, border: "1.5px solid var(--warm-border-2)" }} />}
            </fieldset>
          </div>
        </Section>

        {/* ── A nota sai de dentro dos detalhes recolhidos ──
            De todos os campos da tela, este é o que o servidor trata com mais
            peso: `checkin.service.ts` o injeta no prompt marcado como SINAL
            PRIORITÁRIO — "dê mais peso a isto do que a inferências genéricas dos
            números" — e é ele que alimenta a busca de memória e a avaliação de
            risco. Estava enterrado atrás de um toggle fechado por padrão, junto
            com onze campos opcionais, o que é o oposto do peso que ele tem.
            Números dizem o tamanho do dia; a frase diz o que aconteceu nele. ── */}
        <Section hidden={step !== 5} section="airia-interpretation" title={l("A Airia cuida da próxima decisão", "Airia handles the next decision")} subtitle={l("Você registra o estado; a leitura e a direção vêm da Airia.", "You log your state; Airia provides the reading and direction.")}><span /></Section>
        <Section
          hidden={step !== 5}
          section="note"
          title={l("Quer contar o que aconteceu?", "Want to say what happened?")}
          subtitle={l("Opcional, e é o que mais me ajuda a entender o seu dia.", "Optional, and it's what helps me understand your day the most.")}
        >
          <label htmlFor="checkin-note" style={{ position: "absolute", width: 1, height: 1, overflow: "hidden", clip: "rect(0 0 0 0)", whiteSpace: "nowrap" }}>
            {l("Nota livre", "Free note")}
          </label>
          <textarea
            id="checkin-note"
            value={note}
            onChange={(event) => setNote(event.target.value)}
            rows={3}
            maxLength={5000}
            placeholder={t("checkin.notePlaceholder")}
            style={{ width: "100%", boxSizing: "border-box", padding: 12, borderRadius: 12, border: "1.5px solid var(--warm-border-2)", resize: "vertical" }}
          />
        </Section>

        <div style={{ display: "flex", gap: 10, margin: "8px 0 16px" }}>
          {step > 1 && (
            <button type="button" onClick={() => setStep(step - 1)} style={{ flex: 1, minHeight: 54, borderRadius: 16, border: "1.5px solid var(--airia-border)", background: "var(--airia-surface)", fontWeight: 800, color: "var(--text-1)" }}>
              {l("Voltar", "Back")}
            </button>
          )}
          {step < 5 && (
            <button type="button" onClick={() => setStep(step + 1)} style={{ flex: 2, minHeight: 54, borderRadius: 16, border: 0, background: "#3D674D", fontWeight: 800, color: "#fff" }}>
              {l("Continuar", "Continue")}
            </button>
          )}
        </div>

        {submitError && <p role="alert" aria-live="assertive" style={{ color: "#A24B43", fontSize: 13, lineHeight: 1.5 }}>{submitError}</p>}

        {/* ── Por que o botão não está liberado ──
            Botão desabilitado e mudo é indistinguível de botão quebrado, e foi
            assim que um check-in inteiro se perdeu: o registro não saiu, nada
            explicou, e a leitura foi "fiz o check-in e não apareceu o
            resultado". O log do servidor confirmou que nenhum envio chegou.
            Agora a tela diz o que falta, com o nome exato do campo. ── */}
        {step === 5 && !canSubmit && !isSaving && (
          <p
            aria-live="polite"
            style={{ margin: "0 0 10px", fontSize: 13, lineHeight: 1.5, color: "var(--text-2)", textAlign: "center" }}
          >
            {l("Falta responder: ", "Still missing: ")}
            <strong style={{ color: "var(--accent-primary-ink)" }}>
              {missing
                .map((field) => ({
                  humor: l("humor", "mood"),
                  energia: l("energia", "energy"),
                  fator: l("um fator (ou marcar que não identificou)", "one factor (or mark that you found none)"),
                }[field]))
                .join(l(" · ", " · "))}
            </strong>
          </p>
        )}

        {step === 5 && <AuraButtonV2 variant="primary" onClick={handleSubmit} disabled={!canSubmit || isSaving} style={{ width: "100%", minHeight: 54, fontWeight: 800 }}>
          {isSaving ? l("Registrando...", "Saving...") : <span style={{ display: "flex", alignItems: "center", justifyContent: "center", gap: 8 }}>{l("Registrar", "Save")} <Check size={16} /></span>}
        </AuraButtonV2>}
      </div>
    </div>
  );
}
