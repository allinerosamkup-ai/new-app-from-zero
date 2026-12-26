import { useEffect, useMemo, useRef, useState } from "react";
import { useNavigate } from "react-router-dom";
import { Mic, Sparkles, Square, X } from "lucide-react";

import { api } from "../../lib/api";
import { trackProductEvent } from "../../lib/track";
import { useAuraStore } from "../../features/aura/store";
import { useToast } from "../Toast";
import { resolveIntlLocale, useLocalizedCopy } from "../../i18n";
import { tapHaptic } from "../../utils/haptics";
import {
  type BrowserRecognitionLike,
  type BrowserSpeechWindow,
  createTranscriptResultHandler,
  releaseRecognition,
  stopActiveRecognition,
  TranscriptSession,
} from "../../features/voice/transcript-session";
import { isSpeechRecognitionSupported, VOICE_MAX_DURATION_MS } from "../../routes/journal-voice.helpers";
import {
  buildCreateObjectivePayload,
  buildPreviewRequest,
  previewEnergyTotal,
  previewSteps,
  type QuickObjectivePreview,
} from "./quick-objective.helpers";

// Acesso rápido do centro (mascote): falar ou escrever, a Airia monta o
// objetivo e a pessoa confirma. Sem passar por check-in em nenhum passo.
// Visual Stitch inline, igual ao Diário/Hoje: verde #3d674d, creme #fffdf9,
// sage #88b696, Plus Jakarta Sans, raio 24/pílula.
const FONT = "'Plus Jakarta Sans', sans-serif";

export function QuickObjectiveSheet({ open, onClose }: { open: boolean; onClose: () => void }) {
  const l = useLocalizedCopy();
  const navigate = useNavigate();
  const { refreshData, state } = useAuraStore();
  const { showError, showSuccess } = useToast();
  const [text, setText] = useState("");
  const [preview, setPreview] = useState<QuickObjectivePreview | null>(null);
  const [busy, setBusy] = useState<"preview" | "save" | null>(null);
  const [previewFailed, setPreviewFailed] = useState(false);
  const [isRecording, setIsRecording] = useState(false);
  const [interimVoice, setInterimVoice] = useState("");
  const voiceSupported = useMemo(() => isSpeechRecognitionSupported(), []);
  const recognitionRef = useRef<BrowserRecognitionLike | null>(null);
  const transcriptSessionRef = useRef<TranscriptSession | null>(null);
  const voiceTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const voiceBaseRef = useRef("");

  function stopVoice() {
    if (voiceTimerRef.current) clearTimeout(voiceTimerRef.current);
    voiceTimerRef.current = null;
    stopActiveRecognition(recognitionRef);
    transcriptSessionRef.current?.reset();
    transcriptSessionRef.current = null;
    setInterimVoice("");
    setIsRecording(false);
  }

  useEffect(() => {
    if (!open) {
      stopVoice();
      setPreview(null);
      setPreviewFailed(false);
      setBusy(null);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open ]);

  useEffect(() => () => stopVoice(), []);

  if (!open) return null;

  const clean = text.trim();
  const steps = previewSteps(preview);
  const energyTotal = previewEnergyTotal(steps);
  const latestCheckin = [...(state.checkinHistory || [])].sort((a, b) =>
    `${b.date}T${b.recordedAt ?? ""}`.localeCompare(`${a.date}T${a.recordedAt ?? ""}`),
  )[0];
  const todayKey = new Date().toLocaleDateString("en-CA");
  const energyToday = latestCheckin?.date === todayKey ? latestCheckin.energia : null;
  const capacityToday = energyToday === null ? null : energyToday <= 4 ? 45 : energyToday >= 7 ? 150 : 90;
  const firstStepFits = capacityToday === null || (steps[0]?.cost.minutes ?? 0) <= capacityToday;
  const previewTitle = preview?.suggestedTitle?.trim() || clean;

  function toggleVoice() {
    const speechWindow = window as BrowserSpeechWindow;
    const SpeechRecognitionApi = speechWindow.SpeechRecognition ?? speechWindow.webkitSpeechRecognition;
    if (!SpeechRecognitionApi) return;
    if (isRecording && recognitionRef.current) {
      stopVoice();
      return;
    }
    const recognition = new SpeechRecognitionApi();
    recognition.lang = resolveIntlLocale();
    recognition.continuous = true;
    recognition.interimResults = true;
    const transcriptSession = new TranscriptSession();
    transcriptSessionRef.current = transcriptSession;
    voiceBaseRef.current = text;
    recognition.onresult = createTranscriptResultHandler(transcriptSession, (snapshot) => {
      setText([voiceBaseRef.current.trim(), snapshot.finalText].filter(Boolean).join(" "));
      setPreview(null);
      setInterimVoice(snapshot.interimText);
    });
    recognition.onend = () => {
      if (releaseRecognition(recognitionRef, recognition)) stopVoice();
    };
    recognition.onerror = () => {
      if (releaseRecognition(recognitionRef, recognition)) stopVoice();
    };
    recognition.start();
    recognitionRef.current = recognition;
    setIsRecording(true);
    voiceTimerRef.current = setTimeout(() => stopVoice(), VOICE_MAX_DURATION_MS);
  }

  async function mountObjective() {
    if (clean.length < 2 || busy) return;
    stopVoice();
    setBusy("preview");
    setPreviewFailed(false);
    try {
      const response = (await api.post(
        "/objectives/preview-breakdown",
        buildPreviewRequest(clean, navigator.language || "pt-BR"),
      )) as QuickObjectivePreview;
      setPreview(response);
    } catch {
      // IA fora do ar não trava o acesso rápido: dá para criar direto.
      setPreviewFailed(true);
    } finally {
      setBusy(null);
    }
  }

  async function saveObjective() {
    if (clean.length < 2 || busy) return;
    stopVoice();
    setBusy("save");
    try {
      const created = (await api.post(
        "/objectives",
        buildCreateObjectivePayload(clean, preview, navigator.language || "pt-BR"),
      )) as { id?: string | number; objective?: { id?: string | number } };
      const createdId = created?.id ?? created?.objective?.id ?? null;
      await refreshData();
      trackProductEvent("goal.created.v1", "goals", {
        goalId: createdId ? String(createdId) : "unknown",
        creationMode: preview ? "quick_ai" : "quick_direct",
        hasDeadline: false,
      });
      showSuccess(l("Objetivo criado.", "Goal created."));
      setText("");
      setPreview(null);
      onClose();
      navigate("/goals", createdId ? { state: { openGoalId: createdId } } : undefined);
    } catch (error) {
      showError(error instanceof Error ? error.message : l("Não foi possível criar o objetivo.", "Could not create the goal."));
    } finally {
      setBusy(null);
    }
  }

  return (
    <div
      role="presentation"
      onClick={(event) => {
        if (event.target === event.currentTarget) onClose();
      }}
      style={{
        position: "fixed", inset: 0, zIndex: 600,
        background: "rgba(29,27,26,.38)", backdropFilter: "blur(2px)",
        display: "flex", alignItems: "flex-end", justifyContent: "center",
      }}
    >
      <section
        role="dialog"
        aria-modal="true"
        aria-label={l("Novo objetivo rápido", "Quick new goal")}
        style={{
          width: "100%", maxWidth: 480, maxHeight: "88vh", overflowY: "auto",
          background: "#fffdf9", borderRadius: "28px 28px 0 0",
          border: "1px solid #f2edeb", borderBottom: 0,
          padding: "14px 20px calc(20px + env(safe-area-inset-bottom))",
          fontFamily: FONT, boxSizing: "border-box",
          boxShadow: "0 -12px 40px rgba(87,66,61,.16)",
        }}
      >
        <div aria-hidden="true" style={{ width: 44, height: 5, borderRadius: 999, background: "#e7e1df", margin: "0 auto 14px" }} />
        <div style={{ display: "flex", alignItems: "flex-start", justifyContent: "space-between", gap: 12 }}>
          <div>
            <p style={{ margin: 0, fontSize: 13, fontWeight: 600, color: "#57423d" }}>
              {l("Acesso rápido · Objetivos", "Quick access · Goals")}
            </p>
            <h2 style={{ margin: "2px 0 0", fontSize: 26, lineHeight: 1.15, fontWeight: 800, color: "#1d1b1a" }}>
              {l("O que você quer alcançar?", "What do you want to achieve?")}
            </h2>
            <p style={{ margin: "6px 0 0", fontSize: 14, lineHeight: 1.5, color: "#57423d" }}>
              {l("Fale ou escreva do seu jeito. Eu monto o objetivo com os primeiros passos.", "Speak or write it your way. I'll build the goal with its first steps.")}
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label={l("Fechar", "Close")}
            style={{
              flexShrink: 0, width: 36, height: 36, borderRadius: 999, cursor: "pointer",
              border: "1px solid #f2edeb", background: "#ffffff", color: "#57423d",
              display: "flex", alignItems: "center", justifyContent: "center",
            }}
          >
            <X size={17} aria-hidden="true" />
          </button>
        </div>

        <textarea
          value={text}
          onChange={(event) => {
            setText(event.target.value);
            setPreview(null);
            setPreviewFailed(false);
          }}
          rows={3}
          autoFocus
          placeholder={l("Ex.: quero voltar a treinar sem me machucar…", "E.g.: I want to get back to training without getting hurt…")}
          aria-label={l("Escreva seu objetivo", "Write your goal")}
          style={{
            width: "100%", boxSizing: "border-box", marginTop: 16, resize: "none",
            borderRadius: 24, border: "1.5px solid #e7e1df", background: "#ffffff",
            padding: "14px 16px", fontSize: 15, lineHeight: 1.5, color: "#1d1b1a",
            fontFamily: FONT, outlineColor: "#88b696",
          }}
        />
        {isRecording && (
          <p style={{ margin: "8px 2px 0", fontSize: 12.5, color: "#57423d", fontStyle: interimVoice ? "italic" : "normal" }}>
            {interimVoice || l("Ouvindo… pode falar, eu escrevo pra você.", "Listening… go ahead, I'll write it down for you.")}
          </p>
        )}

        {preview && (
          <div style={{ marginTop: 16, background: "#ffffff", border: "1px solid #f2edeb", borderRadius: 24, padding: "16px 18px", boxShadow: "0 8px 24px rgba(87,66,61,.05)" }}>
            <p style={{ margin: 0, fontSize: 12, fontWeight: 800, letterSpacing: ".08em", textTransform: "uppercase", color: "#3d674d" }}>
              {l("Objetivo montado", "Goal built")}
            </p>
            <p style={{ margin: "6px 0 0", fontSize: 18, fontWeight: 800, color: "#1d1b1a", lineHeight: 1.3 }}>{previewTitle}</p>
            {preview.resultDefinition && (
              <p style={{ margin: "6px 0 0", fontSize: 13.5, lineHeight: 1.5, color: "#57423d" }}>{preview.resultDefinition}</p>
            )}
            {steps.length > 0 && (
              <ol style={{ margin: "12px 0 0", padding: 0, listStyle: "none", display: "flex", flexDirection: "column", gap: 8 }}>
                {steps.slice(0, 6).map((step, index) => (
                  <li key={`${step.title}-${index}`} style={{ display: "flex", gap: 10, alignItems: "flex-start", fontSize: 14, lineHeight: 1.45, color: "#1d1b1a" }}>
                    <span aria-hidden="true" style={{
                      flexShrink: 0, width: 22, height: 22, borderRadius: 999, marginTop: 1,
                      background: "#d8f0df", color: "#254f36", fontSize: 12, fontWeight: 800,
                      display: "flex", alignItems: "center", justifyContent: "center",
                    }}>{index + 1}</span>
                    <span style={{ flex: 1 }}>{step.title}</span>
                    <span style={{ flexShrink: 0, borderRadius: 999, background: step.cost.level === "pesado" ? "#ffd9de" : step.cost.level === "medio" ? "#f5efed" : "#d8f0df", color: "#32302f", fontSize: 11.5, fontWeight: 800, padding: "3px 9px" }}>
                      {step.cost.minutes} min · {step.cost.level}
                    </span>
                  </li>
                ))}
              </ol>
            )}
          </div>
        )}

        {preview && steps.length > 0 && (
          <p style={{ margin: "12px 2px 0", fontSize: 13, lineHeight: 1.55, color: "#57423d" }}>
            {l(
              `Custo de energia do objetivo inteiro: ~${energyTotal.minutes} min (${energyTotal.level}), em ${steps.length} passo(s).`,
              `Whole-goal energy cost: ~${energyTotal.minutes} min (${energyTotal.level}), across ${steps.length} step(s).`,
            )}{" "}
            {capacityToday !== null
              ? firstStepFits
                ? l(`Com sua energia de hoje (${energyToday}/10), o primeiro passo cabe — o resto espera sem culpa.`, `With today's energy (${energyToday}/10), the first step fits — the rest waits, no guilt.`)
                : l(`Com sua energia de hoje (${energyToday}/10), melhor guardar o primeiro passo para um dia mais leve — o objetivo fica salvo.`, `With today's energy (${energyToday}/10), better save the first step for a lighter day — the goal stays saved.`)
              : l("Você não precisa fazer tudo de uma vez: um passo por vez, no seu ritmo.", "You don't have to do it all at once: one step at a time, at your pace.")}
          </p>
        )}

        {previewFailed && (
          <p style={{ margin: "12px 2px 0", fontSize: 13, lineHeight: 1.5, color: "#7d444f" }}>
            {l("A IA não montou agora — mas dá para criar o objetivo direto, do jeito que você escreveu.", "AI couldn't build it right now — but you can create the goal directly, just as you wrote it.")}
          </p>
        )}

        <div style={{ display: "flex", gap: 10, marginTop: 18 }}>
          {voiceSupported && (
            <button
              type="button"
              onClick={() => { tapHaptic(); toggleVoice(); }}
              aria-label={isRecording ? l("Parar de falar", "Stop speaking") : l("Falar meu objetivo", "Speak my goal")}
              style={{
                flex: "0 0 auto", minHeight: 56, padding: "0 20px", borderRadius: 999, cursor: "pointer",
                border: "1.5px solid #88b696",
                background: isRecording ? "#3d674d" : "#ffffff",
                color: isRecording ? "#ffffff" : "#254f36",
                fontSize: 15, fontWeight: 800, fontFamily: FONT,
                display: "flex", alignItems: "center", gap: 8,
              }}
            >
              {isRecording ? <Square size={16} aria-hidden="true" /> : <Mic size={18} aria-hidden="true" />}
              {isRecording ? l("Parar", "Stop") : l("Falar", "Speak")}
            </button>
          )}
          {preview || previewFailed ? (
            <button
              type="button"
              disabled={clean.length < 2 || busy !== null}
              onClick={() => void saveObjective()}
              style={{
                flex: 1, minHeight: 56, border: 0, borderRadius: 999,
                cursor: clean.length < 2 || busy ? "default" : "pointer",
                background: "#3d674d", color: "#ffffff", fontSize: 16, fontWeight: 800, fontFamily: FONT,
                opacity: clean.length < 2 || busy ? 0.45 : 1,
                boxShadow: "0 10px 24px rgba(61,103,77,.22)",
              }}
            >
              {busy === "save" ? l("Criando…", "Creating…") : l("Criar objetivo", "Create goal")}
            </button>
          ) : (
            <button
              type="button"
              disabled={clean.length < 2 || busy !== null}
              onClick={() => void mountObjective()}
              style={{
                flex: 1, minHeight: 56, border: 0, borderRadius: 999,
                cursor: clean.length < 2 || busy ? "default" : "pointer",
                background: "#3d674d", color: "#ffffff", fontSize: 16, fontWeight: 800, fontFamily: FONT,
                opacity: clean.length < 2 || busy ? 0.45 : 1,
                boxShadow: "0 10px 24px rgba(61,103,77,.22)",
                display: "flex", alignItems: "center", justifyContent: "center", gap: 8,
              }}
            >
              <Sparkles size={18} aria-hidden="true" />
              {busy === "preview" ? l("Montando…", "Building…") : l("Montar objetivo", "Build goal")}
            </button>
          )}
        </div>

        <button
          type="button"
          onClick={() => { tapHaptic(); onClose(); navigate("/goals"); }}
          style={{
            display: "block", margin: "14px auto 0", background: "none", border: 0, cursor: "pointer",
            fontSize: 13.5, fontWeight: 700, color: "#3d674d", fontFamily: FONT, padding: 6,
          }}
        >
          {l("Ver meus objetivos", "See my goals")}
        </button>
      </section>
    </div>
  );
}
