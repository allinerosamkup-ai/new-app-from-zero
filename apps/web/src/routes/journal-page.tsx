import { useEffect, useMemo, useRef, useState } from "react";
import { useTranslation } from "react-i18next";
import { resolveIntlLocale, useLocalizedCopy } from "../i18n";
import { useLocation, useNavigate } from "react-router-dom";

import { AuraButtonV2 } from "../components/editorial/AuraButtonV2";
import { SafetyProtocolCard, type RiskSafety } from "../components/aura/SafetyProtocolCard";
import { useToast } from "../components/Toast";
import { CommandPlanCard } from "../components/aura/CommandPlanCard";
import { AiriaMascot } from "../components/airia/AiriaMascot";
import { JournalObjectiveCards } from "../components/airia/QuickCaptureCards";
import { JornadaOptionalCard } from "../components/JornadaOptionalCard";
import { shouldRenderCommandPlan } from "../features/aura/command-checkin-receipt";
import type { AuraCommandPlan } from "../features/aura/command-types";
import { isDuplicateObjectiveTitle, type DetectedObjectiveSuggestion } from "../lib/airia-interlink";
import { SmartEmptyState } from "../components/activation/SmartEmptyState";
import { useAuraStore } from "../features/aura/store";
import { api, getClientTimeContext, getAdaptiveSnapshot } from "../lib/api";
import { trackEvent, trackProductEvent } from "../lib/track";
import { tapHaptic } from "../utils/haptics";
import { supabase } from "../lib/supabase";
import {
  buildJournalClosePrompt,
  buildJournalGuideContext,
  buildJournalMemory,
  lastJournalMemoryLine,
  JOURNAL_GUIDES,
  JOURNAL_TONES,
  nextGuidePrompt,
  stripCheckinOperations,
  type JournalGuideMode,
  type JournalTone,
} from "./journal-page.helpers";
import { isSpeechRecognitionSupported, VOICE_MAX_DURATION_MS } from "./journal-voice.helpers";
import {
  type BrowserRecognitionLike,
  type BrowserSpeechWindow,
  createTranscriptResultHandler,
  releaseRecognition,
  stopActiveRecognition,
  TranscriptSession,
} from "../features/voice/transcript-session";
import "../styles/aura.css";
import { computeMoodCycle } from "../utils/mood-cycle-engine";
import { MessageSquareText } from "lucide-react";
import { useAiriaReading } from "../lib/airia-reading";

type Message = {
  id?: string;
  role: "assistant" | "user";
  content: string;
};

type JournalSessionCard = {
  id: string;
  localDate: string;
  status: "active" | "completed" | string;
  summary: string | null;
  emotions: string[];
  themes: string[];
  startedAt: string;
  finalizedAt: string | null;
};

type JournalSummary = {
  text: string;
  emotions: string[];
  themes: string[];
  suggestions?: string[];
};

type SuggestedTask = {
  title: string;
  category: "trabalho" | "saude" | "rotina" | "social";
  time?: string;
};

type JournalFinalizationResult = {
  summary: JournalSummary | null;
  suggestedTasks: SuggestedTask[];
  temporalLabel: string;
};

const INITIAL_ASSISTANT_MESSAGE =
  "Oi, eu tô aqui com você. Pode falar ou escrever do seu jeito — pensamento solto, emoção embolada, o que pesou ou o que brilhou hoje. Eu escuto, registro e cruzo com o seu estado, sem formulário e sem pressa.";

const DAY_KEYWORDS: Array<{ regex: RegExp; label: string }> = [
  { regex: /\b(hoje|agora|nesta noite|essa noite)\b/i, label: "Hoje" },
  { regex: /\b(amanha|amanhã)\b/i, label: "Amanhã" },
  { regex: /\bsegunda(-feira)?\b/i, label: "Segunda" },
  { regex: /\bterca(-feira)?|terça(-feira)?\b/i, label: "Terça" },
  { regex: /\bquarta(-feira)?\b/i, label: "Quarta" },
  { regex: /\bquinta(-feira)?\b/i, label: "Quinta" },
  { regex: /\bsexta(-feira)?\b/i, label: "Sexta" },
  { regex: /\bsabado|sábado\b/i, label: "Sábado" },
  { regex: /\bdomingo\b/i, label: "Domingo" },
];

function resolveTemporalLabelFromConversation(messages: Message[]): string {
  const recentUserText = messages
    .filter((message) => message.role === "user")
    .slice(-6)
    .map((message) => message.content)
    .join(" ");

  for (const marker of DAY_KEYWORDS) {
    if (marker.regex.test(recentUserText)) return marker.label;
  }

  const hour = new Date().getHours();
  if (hour >= 20 || hour < 5) return "Amanhã";
  return "Hoje";
}

function buildCommitmentSuggestions(summary: JournalSummary | null, temporalLabel: string): string[] {
  if (!summary?.suggestions?.length) return [];
  return summary.suggestions.slice(0, 3).map((suggestion) => `${temporalLabel}: ${suggestion}`);
}

function formatSessionDate(localDate: string, startedAt: string, locale: string): string {
  const date = localDate ? new Date(`${localDate}T12:00:00`) : new Date(startedAt);

  return date.toLocaleDateString(locale, {
    day: "2-digit",
    month: "short",
  });
}

const EMOTION_PT: Record<string,string> = { calm:"Calma", happy:"Alegria", sad:"Tristeza", anxious:"Ansiedade", angry:"Raiva", tired:"Cansaço", grateful:"Gratidão", focused:"Foco", hopeful:"Esperança", stressed:"Estresse" };
function emotionLabel(e:string){ return EMOTION_PT[e.trim().toLowerCase()] ?? e; }
export function JournalPage() {
  const { t, i18n } = useTranslation();
  const l = useLocalizedCopy();
  const { state, refreshData } = useAuraStore();
  const { showError, showSuccess } = useToast();
  const { reading: canonicalReading } = useAiriaReading();
  const location = useLocation();
  const navigate = useNavigate();
  const routeState = location.state as { initialDraft?: string; contextLabel?: string } | null;
  const initialDraft = typeof routeState?.initialDraft === "string" ? routeState.initialDraft : "";
  const cycleReport = useMemo(() => computeMoodCycle(state.checkinHistory || []), [state.checkinHistory]);

  // Diário abre direto na conversa acolhedora (tipo Justly): falar/escrever
  // primeiro; a lista de registros fica atrás, no botão de voltar.
  const [view, setView] = useState<"overview" | "chat">("chat");
  const [messages, setMessages] = useState<Message[]>([]);
  const [sessionId, setSessionId] = useState<string | null>(null);
  const [input, setInput] = useState(initialDraft);
  const [isTyping, setIsTyping] = useState(false);
  // Proposta vinda do diário: check-in e/ou meta montados a partir do que foi
  // contado. Fica esperando confirmação — o diário nunca aplica sozinho.
  const [commandPlan, setCommandPlan] = useState<AuraCommandPlan | null>(null);
  const [applyingPlan, setApplyingPlan] = useState(false);
  const [detectedObjectives, setDetectedObjectives] = useState<DetectedObjectiveSuggestion[]>([]);

  function updatePlanOperation(
    operationId: string,
    patch: { selected?: boolean; payload?: Record<string, unknown> },
  ) {
    setCommandPlan((current) => current ? {
      ...current,
      operations: current.operations.map((operation) => (
        operation.id === operationId ? { ...operation, ...patch } : operation
      )),
    } : current);
  }

  async function applyJournalPlan() {
    if (!commandPlan || applyingPlan) return;
    const selected = commandPlan.operations.filter((operation) => operation.selected);
    if (selected.length === 0) return;

    setApplyingPlan(true);
    try {
      await api.patch(`/aura/command/plans/${commandPlan.id}`, {
        operations: commandPlan.operations.map((operation) => ({
          id: operation.id,
          selected: operation.selected,
          payload: operation.payload,
        })),
      });
      const applied = await api.post(`/aura/command/plans/${commandPlan.id}/apply`, {
        operationIds: selected.map((operation) => operation.id),
        // Chave estável por plano: reenviar não duplica check-in nem meta.
        idempotencyKey: `journal:${commandPlan.id}`,
      }) as { plan?: AuraCommandPlan };
      setCommandPlan(applied.plan ?? null);
      await refreshData();
      showSuccess(l("Registrado.", "Saved."));
    } catch (error) {
      showError(error instanceof Error ? error.message : l("Não consegui registrar agora.", "Could not save right now."));
    } finally {
      setApplyingPlan(false);
    }
  }
  const [isFinalizing, setIsFinalizing] = useState(false);
  const [lastRiskSafety, setLastRiskSafety] = useState<RiskSafety | null>(null);
  const [sessions, setSessions] = useState<JournalSessionCard[]>([]);
  const [isSessionsLoading, setIsSessionsLoading] = useState(true);
  const [latestSummary, setLatestSummary] = useState<JournalSummary | null>(null);
  const [expandedSessionId, setExpandedSessionId] = useState<string | null>(null);
  /**
   * Aba visível. Escrever hoje e reler o que passou são duas intenções
   * diferentes, e empilhadas na mesma tela a segunda ficava soterrada abaixo da
   * primeira — quem queria reler tinha que rolar por tudo.
   */
  const [journalTab, setJournalTab] = useState<"today" | "past">("past");
  const [searchQuery, setSearchQuery] = useState("");
  const [filterEmotion, setFilterEmotion] = useState<string | null>(null);
  const [isRecording, setIsRecording] = useState(false);
  const [interimVoice, setInterimVoice] = useState("");
  const voiceSupported = useMemo(() => isSpeechRecognitionSupported(), []);
  const voiceTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const [showFinalizationModal, setShowFinalizationModal] = useState(false);
  const [finalizationResult, setFinalizationResult] = useState<JournalFinalizationResult | null>(null);
  const [addedToPlanner, setAddedToPlanner] = useState<Set<string>>(new Set());
  const [guideMode, setGuideMode] = useState<JournalGuideMode>("livre");
  const [journalTone, setJournalTone] = useState<JournalTone>(() => {
    try {
      const saved = window.localStorage.getItem("airia.journal.tone");
      return saved === "direto-gentil" || saved === "celebrativo" ? saved : "acolhedor";
    } catch {
      return "acolhedor";
    }
  });
  const guideContext = buildJournalGuideContext(guideMode, journalTone);
  const journalMemory = useMemo(() => buildJournalMemory(sessions), [sessions]);
  const userMessageCount = messages.filter((message) => message.role === "user").length;
  const guidePrompt = nextGuidePrompt(guideMode, userMessageCount);
  const [liveReplyPending, setLiveReplyPending] = useState(false);

  const sharedRiskSafety = canonicalReading?.riskSafety ?? lastRiskSafety;

  const liveReplyTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const recognitionRef = useRef<BrowserRecognitionLike | null>(null);
  const voiceInputBaseRef = useRef("");
  const transcriptSessionRef = useRef<TranscriptSession | null>(null);
  const chatEndRef = useRef<HTMLDivElement>(null);
  const hasAutoOpenedRef = useRef(false);
  const journalOpenedRef = useRef(false);

  const API_URL = (import.meta.env.VITE_API_URL || "/api").replace(/\/+$/, "");

  useEffect(() => {
    void loadSessions();
  }, []);

  useEffect(() => {
    chatEndRef.current?.scrollIntoView({ behavior: "smooth" });
  }, [messages, isTyping, lastRiskSafety]);

  useEffect(() => {
    // Abre a sessão sozinho: entrar no Diário já é estar na conversa.
    // A sessão registra cada mensagem e a IA cruza com estado/objetivos
    // pelo contexto existente — sem exigir check-in antes.
    if (hasAutoOpenedRef.current) return;
    hasAutoOpenedRef.current = true;
    void openJournal();
  }, []);

  useEffect(() => {
    if (journalOpenedRef.current || isSessionsLoading) return;
    journalOpenedRef.current = true;
    const today = new Date().toLocaleDateString("en-CA");
    trackProductEvent("journal.opened.v1", "journal", {
      hasEntryToday: sessions.some((session) => session.status === "completed" && session.localDate === today),
    });
  }, [isSessionsLoading, sessions]);

  // Diário ao vivo: depois de 4s sem digitar + mínimo 50 chars, Airia responde automaticamente
  useEffect(() => {
    if (liveReplyTimerRef.current) {
      clearTimeout(liveReplyTimerRef.current);
      liveReplyTimerRef.current = null;
    }
    setLiveReplyPending(false);

    const trimmed = input.trim();
    if (trimmed.length < 50 || isTyping || isFinalizing || !sessionId) return;

    // Só ativa se já houve pelo menos uma mensagem do assistente (sessão em andamento)
    if (messages.length < 2) return;

    setLiveReplyPending(true);
    liveReplyTimerRef.current = setTimeout(() => {
      setLiveReplyPending(false);
      void sendMessage();
    }, 4000);

    return () => {
      if (liveReplyTimerRef.current) clearTimeout(liveReplyTimerRef.current);
    };
   
  }, [input]);

  async function loadSessions() {
    setIsSessionsLoading(true);
    try {
      const result = await api.get("/journal/sessions?limit=50");
      const nextSessions = Array.isArray(result) ? result : [];
      setSessions(nextSessions);
      if (nextSessions.some((session) => session.status === "completed")) {
        window.localStorage.setItem("airia.journal.hasEntry", "true");
      }
    } catch (error) {
      showError(error instanceof Error ? error.message : "Não foi possível carregar seus resumos do diário.");
      setSessions([]);
    } finally {
      setIsSessionsLoading(false);
    }
  }

  async function startSession() {
    try {
      const response = await api.post("/journal/start", {
        moodCycleContext: [cycleReport.aiContext, guideContext].filter(Boolean).join(" "),
      }) as {
        sessionId: string;
        created?: boolean;
        openingContext?: string | null;
        messages?: Message[];
      };

      setSessionId(response.sessionId);
      setView("chat");

      if (Array.isArray(response.messages) && response.messages.length > 0) {
        // Se tem openingContext e a sessão é nova, injeta como primeira mensagem da Airia
        if (response.created && response.openingContext) {
          const hasAssistantMsg = response.messages.some(m => m.role === "assistant");
          if (!hasAssistantMsg) {
            setMessages([
              { role: "assistant", content: response.openingContext },
              ...response.messages,
            ]);
          } else {
            setMessages(response.messages);
          }
        } else {
          setMessages(response.messages);
        }
      } else {
        // Sessão nova sem mensagens: usa openingContext se disponível
        const openingMsg = response.created && response.openingContext
          ? response.openingContext
          : (initialDraft
              ? "Trouxe sua nota do check-in para iniciar o diário. Complete do seu jeito e me envie quando quiser organizar isso."
              : l(INITIAL_ASSISTANT_MESSAGE, "This space is yours. Start wherever you are: a loose thought, a tangled emotion, or something you simply need to let out."));
        setMessages([{ role: "assistant", content: openingMsg }]);
      }

      void loadSessions();
    } catch (error) {
      showError(error instanceof Error ? error.message : "Não foi possível abrir o diário agora.");
    }
  }

  async function openJournal() {
    if (sessionId && messages.length > 0) {
      setView("chat");
      return;
    }

    await startSession();
  }

  async function sendMessage() {
    const text = input.trim();
    if (!text || !sessionId || isTyping || isFinalizing) return;

    const userMessage: Message = { role: "user", content: text };
    setMessages((prev) => [...prev, userMessage]);
    setInput("");
    setIsTyping(true);
    setLastRiskSafety(null);

    try {
      const { data: { session: authSession } } = await supabase.auth.getSession();

      const response = await fetch(`${API_URL}/journal/message/stream`, {
        method: "POST",
        headers: {
          Authorization: `Bearer ${authSession?.access_token}`,
          "Content-Type": "application/json",
          Accept: "text/event-stream",
        },
        body: JSON.stringify({
          sessionId,
          message: text,
          moodCycleContext: [cycleReport.aiContext, guideContext].filter(Boolean).join(" "),
          ...getClientTimeContext(),
          ...getAdaptiveSnapshot(),
        }),
      });

      const contentType = (response.headers.get("content-type") ?? "").toLowerCase();
      if (!response.ok || !response.body || contentType.includes("text/html")) {
        throw new Error("Não foi possível continuar a sessão agora.");
      }

      const reader = response.body.getReader();
      const decoder = new TextDecoder();
      let assistantMessage = "";
      let sseBuffer = "";
      setMessages((prev) => [...prev, { role: "assistant", content: "" }]);

      const processLine = (line: string) => {
        if (!line.startsWith("data: ")) return;
        try {
          const data = JSON.parse(line.slice(6));
          if (data.chunk) {
            assistantMessage += data.chunk;
            setMessages((prev) => {
              const next = [...prev];
              next[next.length - 1] = { role: "assistant", content: assistantMessage };
              return next;
            });
          } else if (data.message) {
            setMessages((prev) => {
              const next = [...prev];
              next[next.length - 1] = data.message;
              return next;
            });
          }

          // Objetivo detectado chega como cartão para confirmar em 1 toque.
          // Operação de check-in é descartada aqui: o Diário registra e
          // cruza o estado sem virar check-in nem mandar para essa tela.
          if (data.plan) {
            setCommandPlan(stripCheckinOperations(data.plan as AuraCommandPlan));
          }

          const incomingRisk = data.riskSafety as RiskSafety | undefined;
          const isCrisisOrSupport =
            incomingRisk?.route === "human_support" ||
            incomingRisk?.route === "crisis_protocol";

          if (incomingRisk) {
            setLastRiskSafety(incomingRisk);
            if (isCrisisOrSupport) {
              setDetectedObjectives([]);
              trackEvent("risk_protocol_triggered", {
                surface: "journal",
                action: "protocol_shown",
                riskLevel: incomingRisk.riskLevel,
                route: incomingRisk.route,
                signals: incomingRisk.signals ?? [],
              });
            }
          }

          if (!isCrisisOrSupport && Array.isArray(data.detectedObjectives) && data.detectedObjectives.length > 0) {
            const activeGoalTitles = (state.goals || [])
              .filter((g) => !g.pausedAt && g.completedPct < 100)
              .map((g) => g.title);
            const incoming = (data.detectedObjectives as DetectedObjectiveSuggestion[])
              .filter((item) => item && typeof item.title === "string" && item.title.trim().length >= 2)
              .map((item, idx) => ({
                ...item,
                id: item.id || `j-obj-${Date.now()}-${idx}`,
                title: item.title.trim(),
                sourceQuote: item.sourceQuote ?? text,
              }));

            if (incoming.length > 0) {
              setDetectedObjectives((prev) => {
                const seenTitles = [...activeGoalTitles, ...prev.map((p) => p.title)];
                const fresh: DetectedObjectiveSuggestion[] = [];
                for (const cand of incoming) {
                  if (isDuplicateObjectiveTitle(cand.title, seenTitles)) continue;
                  seenTitles.push(cand.title);
                  fresh.push(cand);
                }
                return fresh.length > 0 ? [...prev, ...fresh].slice(-3) : prev;
              });
            }
          }
        } catch {
          return;
        }
      };

      for (;;) {
        const { done, value } = await reader.read();
        if (done) {
          sseBuffer += decoder.decode();
          if (sseBuffer.trim()) {
            for (const line of sseBuffer.split("\n")) processLine(line.trim());
          }
          break;
        }

        sseBuffer += decoder.decode(value, { stream: true });
        const lines = sseBuffer.split("\n");
        sseBuffer = lines.pop() ?? "";
        for (const line of lines) {
          processLine(line.trim());
        }
      }
    } catch (error) {
      showError(error instanceof Error ? error.message : "Não foi possível enviar a mensagem agora.");
      setMessages((prev) => [
        ...prev,
        {
          role: "assistant",
          content: "Tive um problema para responder agora. Se quiser, tente de novo em seguida.",
        },
      ]);
    } finally {
      setIsTyping(false);
    }
  }

  async function finalizeSession() {
    if (!sessionId || isFinalizing) return;

    setIsFinalizing(true);
    try {
      const result = await api.post("/journal/finalize", { sessionId, currentHour: new Date().getHours() }) as {
        summary?: JournalSummary;
        suggestedTasks?: SuggestedTask[];
        sessionStatus?: string;
      };

      const temporalLabel = resolveTemporalLabelFromConversation(messages);
      setLatestSummary(result.summary ?? null);
      setFinalizationResult({
        summary: result.summary ?? null,
        suggestedTasks: Array.isArray(result.suggestedTasks) ? result.suggestedTasks : [],
        temporalLabel,
      });
      setShowFinalizationModal(true);
      window.localStorage.setItem("airia.journal.hasEntry", "true");
      trackProductEvent("journal.entry_saved.v1", "journal", {
        sessionId,
        hasGoalLink: false,
      });
      setSessionId(null);
      setMessages([]);
      setExpandedSessionId(null);
      setView("overview");
      await loadSessions();
      showSuccess(t("journal.finishedSaved"));
    } catch (error) {
      showError(error instanceof Error ? error.message : t("journal.finishError"));
    } finally {
      setIsFinalizing(false);
    }
  }

  function stopVoice() {
    if (voiceTimerRef.current) {
      clearTimeout(voiceTimerRef.current);
      voiceTimerRef.current = null;
    }
    stopActiveRecognition(recognitionRef);
    transcriptSessionRef.current?.reset();
    transcriptSessionRef.current = null;
    setInterimVoice("");
    setIsRecording(false);
  }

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
    // Contínuo + interim: aguenta pausas ("falar 30s") e mostra o texto ao vivo.
    recognition.continuous = true;
    recognition.interimResults = true;
    const transcriptSession = new TranscriptSession();
    transcriptSessionRef.current = transcriptSession;
    voiceInputBaseRef.current = input;
    recognition.onresult = createTranscriptResultHandler(transcriptSession, (snapshot) => {
      setInput([voiceInputBaseRef.current.trim(), snapshot.finalText].filter(Boolean).join(" "));
      setInterimVoice(snapshot.interimText);
    });
    recognition.onend = () => {
      if (!releaseRecognition(recognitionRef, recognition)) return;
      stopVoice();
    };
    recognition.onerror = () => {
      if (!releaseRecognition(recognitionRef, recognition)) return;
      stopVoice();
    };
    recognition.start();
    recognitionRef.current = recognition;
    setIsRecording(true);
    // Para sozinho depois do limite de segurança.
    voiceTimerRef.current = setTimeout(() => stopVoice(), VOICE_MAX_DURATION_MS);
  }

  // Encerra o ditado se a usuária sair da tela no meio.
  useEffect(() => {
    return () => {
      if (voiceTimerRef.current) clearTimeout(voiceTimerRef.current);
      stopActiveRecognition(recognitionRef);
      transcriptSessionRef.current?.reset();
      transcriptSessionRef.current = null;
    };
  }, []);

  // Auto-encerra sessão ativa à meia-noite
  useEffect(() => {
    if (!sessionId) return;
    const now = new Date();
    const midnight = new Date(now);
    midnight.setHours(24, 0, 0, 0);
    const msUntilMidnight = midnight.getTime() - now.getTime();
    const midnightTimer = setTimeout(() => {
      void finalizeSession();
    }, msUntilMidnight);
    return () => clearTimeout(midnightTimer);
  }, [sessionId]);  

  /**
   * Sugestão do diário entra nas Próximas ações, sem hora.
   *
   * Antes virava bloco no Planner, e por isso precisava de um diálogo
   * "hoje ou amanhã?" — decisão de agenda para quem acabou de escrever sobre um
   * dia difícil. A régua mudou: o que importa é concluir, não caber no relógio.
   */
  async function addSuggestionToNextActions(key: string, _task: SuggestedTask) {
    // O Diário não transforma texto em tarefa. Ele guarda contexto; a decisão
    // compartilhada aparece na Home quando há base e destino operacional.
    setAddedToPlanner((prev) => new Set([...prev, key]));
    navigate("/home");
  }

  // Cards da lista Stitch: registros reais do check-in, mais recentes primeiro.
  const journalEntries = [...(state.checkinHistory || [])]
    .sort((a, b) => `${b.date}T${b.recordedAt ?? ""}`.localeCompare(`${a.date}T${a.recordedAt ?? ""}`))
    .slice(0, 30);
  const journalEntryDayLabel = (dateKey: string, recordedAt?: string) => {
    const today = new Date(); today.setHours(12, 0, 0, 0);
    const day = new Date(`${dateKey}T12:00:00`);
    const diffDays = Math.round((today.getTime() - day.getTime()) / 86_400_000);
    const label = diffDays === 0 ? l("Hoje", "Today")
      : diffDays === 1 ? l("Ontem", "Yesterday")
      : new Intl.DateTimeFormat(resolveIntlLocale(i18n.language), { weekday: "long" }).format(day).replace(/^./, (c) => c.toUpperCase());
    const time = recordedAt && recordedAt.includes("T")
      ? new Intl.DateTimeFormat(resolveIntlLocale(i18n.language), { hour: "2-digit", minute: "2-digit" }).format(new Date(recordedAt))
      : null;
    return time ? `${label} · ${time}` : label;
  };
  const journalEntryIsAudio = (entry: (typeof journalEntries)[number]) => {
    const meta = entry.signalMetadata ?? {};
    const mode = String(meta.inputMode ?? meta.input_mode ?? entry.source ?? "").toLowerCase();
    return mode.includes("voice") || mode.includes("audio") || mode.includes("áudio");
  };

  const activePersistedSession = sessions.find((session) => session.status === "active");
  const mainButtonLabel = sessionId || activePersistedSession ? "Continuar meu diário" : "Abrir meu diário";

  const commitmentSuggestions = buildCommitmentSuggestions(finalizationResult?.summary ?? null, finalizationResult?.temporalLabel ?? "Hoje");
  const journalClosePrompt = buildJournalClosePrompt({
    hasSummary: Boolean(finalizationResult?.summary?.text),
    suggestedTaskCount: finalizationResult?.suggestedTasks.length ?? 0,
    commitmentCount: commitmentSuggestions.length,
    l,
  });

  const finalizationModal = showFinalizationModal && finalizationResult ? (
    <div
      style={{
        position: "fixed",
        inset: 0,
        background: "rgba(17, 24, 39, 0.36)",
        backdropFilter: "blur(2px)",
        zIndex: 1200,
        display: "flex",
        alignItems: "center",
        justifyContent: "center",
        padding: "20px",
      }}
    >
      <div
        style={{
          width: "100%",
          maxWidth: 420,
          maxHeight: "82vh",
          overflowY: "auto",
          background: "#fff",
          borderRadius: 20,
          border: "1.5px solid var(--warm-border)",
          boxShadow: "0 24px 64px rgba(17,24,39,.18)",
          padding: 18,
          display: "flex",
          flexDirection: "column",
          gap: 14,
        }}
      >
        <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between" }}>
          <p style={{ margin: 0, fontSize: 12, fontWeight: 800, letterSpacing: ".12em", textTransform: "uppercase", color: "var(--accent-peach)" }}>
            {t("journal.finished")}
          </p>
          <button
            type="button"
            onClick={() => setShowFinalizationModal(false)}
            style={{ border: "1px solid var(--warm-border)", background: "#fff", borderRadius: 8, width: 28, height: 28, cursor: "pointer" }}
            aria-label={t("journal.closeSummary")}
          >
            ×
          </button>
        </div>

        <div style={{ background: "var(--airia-surface-soft)", borderRadius: 14, border: "1px solid var(--phase-border)", padding: "12px 13px" }}>
          <p style={{ margin: "0 0 6px", fontSize: 11, fontWeight: 700, textTransform: "uppercase", letterSpacing: ".08em", color: "var(--text-3)" }}>
            {l("Resumo do dia", "Day summary")}
          </p>
          <p style={{ margin: 0, fontSize: 13.5, lineHeight: 1.6, color: "var(--text-1)" }}>
            {finalizationResult.summary?.text ?? l("Resumo indisponível para esta sessão.", "Summary unavailable for this session.")}
          </p>
        </div>

        {(finalizationResult.summary?.emotions?.length || finalizationResult.summary?.themes?.length) ? (
          <div style={{ display: "flex", flexDirection: "column", gap: 10 }}>
            {finalizationResult.summary?.emotions?.length ? (
              <div>
                <p style={{ margin: "0 0 6px", fontSize: 11, fontWeight: 800, textTransform: "uppercase", letterSpacing: ".08em", color: "var(--text-3)" }}>{l("Emoções que apareceram", "Emotions that showed up")}</p>
                <div style={{ display: "flex", flexWrap: "wrap", gap: 6 }}>
                  {finalizationResult.summary.emotions.map((emotion) => (
                    <span key={emotion} style={{ borderRadius: 999, background: "#ffd9de", color: "#7d444f", fontSize: 12, fontWeight: 700, padding: "4px 10px", textTransform: "capitalize" }}>{emotionLabel(emotion)}</span>
                  ))}
                </div>
              </div>
            ) : null}
            {finalizationResult.summary?.themes?.length ? (
              <div>
                <p style={{ margin: "0 0 6px", fontSize: 11, fontWeight: 800, textTransform: "uppercase", letterSpacing: ".08em", color: "var(--text-3)" }}>{l("Temas guardados na memória", "Themes kept in memory")}</p>
                <div style={{ display: "flex", flexWrap: "wrap", gap: 6 }}>
                  {finalizationResult.summary.themes.map((theme) => (
                    <span key={theme} style={{ borderRadius: 999, background: "#d8f0df", color: "#254f36", fontSize: 12, fontWeight: 700, padding: "4px 10px", textTransform: "capitalize" }}>{theme}</span>
                  ))}
                </div>
              </div>
            ) : null}
            {finalizationResult.summary?.suggestions?.[0] ? (
              <div style={{ background: "#fffdf9", border: "1px solid #f2edeb", borderRadius: 14, padding: "11px 12px" }}>
                <p style={{ margin: "0 0 4px", fontSize: 11, fontWeight: 800, textTransform: "uppercase", letterSpacing: ".08em", color: "#3d674d" }}>{l("Próximo passo gentil", "Gentle next step")}</p>
                <p style={{ margin: 0, fontSize: 13.5, lineHeight: 1.55, color: "var(--text-1)" }}>{finalizationResult.summary.suggestions[0]}</p>
              </div>
            ) : null}
          </div>
        ) : null}

        <div style={{ display: "flex", alignItems: "center", gap: 8, flexWrap: "wrap" }}>
          <span style={{ fontSize: 11, fontWeight: 700, color: "var(--text-3)" }}>{l("Base de contexto:", "Context base:")}</span>
          <span style={{ fontSize: 11, padding: "4px 8px", borderRadius: 999, background: "var(--phase-accent-soft)", color: "var(--phase-accent-text)", fontWeight: 700 }}>
            Check-in: {cycleReport.phaseLabel}
          </span>
          <span style={{ fontSize: 11, padding: "4px 8px", borderRadius: 999, background: "var(--accent-primary-a1)", color: "var(--text-1)", fontWeight: 700 }}>
            Janela: {finalizationResult.temporalLabel}
          </span>
        </div>

        <div style={{ display: "flex", flexDirection: "column", gap: 10 }}>
          <p style={{ margin: 0, fontSize: 11, fontWeight: 800, letterSpacing: ".08em", textTransform: "uppercase", color: "var(--text-3)" }}>
            Compromissos sugeridos
          </p>
          {commitmentSuggestions.length === 0 ? (
                <p style={{ margin: 0, fontSize: 12, color: "var(--text-2)" }}>{t("journal.noCommitment")}</p>
          ) : (
            commitmentSuggestions.map((item, idx) => {
              const key = `commit-${idx}`;
              const added = addedToPlanner.has(key);
              const fakeTask: SuggestedTask = { title: item.replace(/^(Hoje|Amanhã|[^:]+):\s*/, ""), category: "rotina" };
              return (
                <div key={item} style={{ borderRadius: 12, border: "1px solid var(--phase-border)", background: "var(--airia-surface-strong)", padding: "10px 12px", display: "flex", flexDirection: "column", gap: 8 }}>
                  <p style={{ margin: 0, fontSize: 12.5, color: "var(--text-1)", lineHeight: 1.5 }}>{item}</p>
                  <button
                    onClick={() => { if (!added) void addSuggestionToNextActions(key, fakeTask); }}
                    disabled={added}
                    style={{
                      alignSelf: "flex-start", border: "none", borderRadius: 8, cursor: added ? "default" : "pointer",
                      padding: "5px 12px", fontSize: 11, fontWeight: 700,
                      background: "var(--phase-accent-soft)",
                      color: "var(--phase-accent-text)",
                      transition: "all 200ms",
                    }}
                  >
                    {added ? l("✓ Lido na Home", "✓ Opened in Home") : l("Ver leitura na Home", "View reading in Home")}
                  </button>
                </div>
              );
            })
          )}
        </div>

        <div style={{ display: "flex", flexDirection: "column", gap: 10 }}>
          <p style={{ margin: 0, fontSize: 11, fontWeight: 800, letterSpacing: ".08em", textTransform: "uppercase", color: "var(--text-3)" }}>
            Tarefas sugeridas
          </p>
          {finalizationResult.suggestedTasks.length === 0 ? (
            <p style={{ margin: 0, fontSize: 12, color: "var(--text-2)" }}>{t("journal.noSuggestedTasks")}</p>
          ) : (
            finalizationResult.suggestedTasks.map((task, index) => {
              const key = `task-${index}`;
              const added = addedToPlanner.has(key);
              return (
                <div key={`${task.title}-${index}`} style={{ borderRadius: 12, border: "1px solid var(--phase-border)", background: "var(--phase-accent-soft)", padding: "10px 12px", display: "flex", flexDirection: "column", gap: 8 }}>
                  <p style={{ margin: 0, fontSize: 13, color: "var(--text-1)", fontWeight: 700 }}>{task.title}</p>
                  <div style={{ display: "flex", gap: 6, flexWrap: "wrap", alignItems: "center" }}>
                    <span style={{ fontSize: 10.5, padding: "3px 7px", borderRadius: 999, background: "var(--airia-surface-strong)", border: "1px solid var(--phase-border)", color: "var(--text-2)", fontWeight: 700 }}>
                      {finalizationResult.temporalLabel}
                    </span>
                    <span style={{ fontSize: 10.5, padding: "3px 7px", borderRadius: 999, background: "var(--airia-surface-strong)", border: "1px solid var(--phase-border)", color: "var(--text-2)", fontWeight: 700 }}>
                      {task.category}
                    </span>
                    {task.time ? (
                      <span style={{ fontSize: 10.5, padding: "3px 7px", borderRadius: 999, background: "var(--airia-surface-strong)", border: "1px solid var(--phase-border)", color: "var(--text-2)", fontWeight: 700 }}>
                        {task.time}
                      </span>
                    ) : null}
                    <button
                      onClick={() => { if (!added) void addSuggestionToNextActions(key, task); }}
                      disabled={added}
                      style={{
                        marginLeft: "auto", border: "none", borderRadius: 8, cursor: added ? "default" : "pointer",
                        padding: "5px 12px", fontSize: 11, fontWeight: 700,
                        background: added ? "var(--phase-accent-soft)" : "var(--phase-accent-solid)",
                        color: added ? "var(--phase-accent-text)" : "#fff",
                        boxShadow: added ? "none" : "0 2px 8px var(--phase-aura-glow)",
                        transition: "all 200ms",
                      }}
                    >
                      {added ? l("✓ Lido na Home", "✓ Opened in Home") : l("Ver leitura na Home", "View reading in Home")}
                    </button>
                  </div>
                </div>
              );
            })
          )}
        </div>



        <div style={{ borderRadius: 14, background: "rgba(176,180,196,.10)", border: "1px solid rgba(176,180,196,.26)", padding: "11px 12px" }}>
          <p style={{ margin: "0 0 4px", fontSize: 12, fontWeight: 800, color: "var(--text-1)" }}>
            {journalClosePrompt.label}
          </p>
          <p style={{ margin: 0, fontSize: 12, color: "var(--text-2)", lineHeight: 1.45 }}>
            {journalClosePrompt.description}
          </p>
        </div>

        <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: 8 }}>
          <AuraButtonV2 className="btn btn-ghost" onClick={() => setShowFinalizationModal(false)}>
            {t("common.continue")}
          </AuraButtonV2>
          <AuraButtonV2
            className="ui-btn-gradient"
            onClick={() => {
              setShowFinalizationModal(false);
              navigate("/daily-summary");
            }}
          >
            Revisar dia
          </AuraButtonV2>
        </div>
        <AuraButtonV2
          className="btn btn-ghost"
          onClick={() => {
            setShowFinalizationModal(false);
            navigate("/goals", {
              state: {
                composer: "note",
                noteDraft: finalizationResult.summary?.text ?? "",
              },
            });
          }}
        >
          {l("Transformar em objetivo", "Turn into a goal")}
        </AuraButtonV2>
      </div>
    </div>
  ) : null;

  if (view === "overview") {
    return (
      <div style={{ flex: 1, overflowY: "auto", background: "var(--warm-bg)" }}>
        <div className="screen-content journal-stitch" style={{ padding: "20px 24px 28px", display: "flex", flexDirection: "column", gap: 16 }}>
          {/* Header Stitch: eyebrow + H1 à esquerda, mascote à direita */}
          <div style={{ display: "flex", alignItems: "flex-start", justifyContent: "space-between", gap: 12 }}>
            <div>
              <p style={{ margin: 0, fontSize: 13, fontWeight: 600, color: "#57423d" }}>{l("Sua história emocional", "Your emotional story")}</p>
              <h1 style={{ margin: "2px 0 0", fontSize: 34, lineHeight: 1.1, fontWeight: 800, color: "#1d1b1a", fontFamily: "'Plus Jakarta Sans', sans-serif" }}>{l("Diário", "Journal")}</h1>
            </div>
            <AiriaMascot phase={cycleReport.phase} motion="listen" size={64} decorative />
          </div>

          <button
            type="button"
            onClick={() => { tapHaptic(); void openJournal(); }}
            style={{
              width: "100%", minHeight: 56, border: 0, borderRadius: 999, cursor: "pointer",
              background: "#3d674d", color: "#ffffff", fontSize: 16, fontWeight: 800,
              fontFamily: "'Plus Jakarta Sans', sans-serif",
              display: "flex", alignItems: "center", justifyContent: "center", gap: 8,
              boxShadow: "0 10px 24px rgba(61,103,77,.22)",
            }}
          >
            <span aria-hidden="true" style={{ fontSize: 20, lineHeight: 1 }}>+</span>
            {l("Novo registro", "New entry")}
          </button>

          {sharedRiskSafety && <SafetyProtocolCard riskSafety={sharedRiskSafety} surface="journal" />}

          <JornadaOptionalCard />

          {/* Lista de registros: sessões do diário (voz/texto) + registros de estado */}
          {sessions.filter((session) => session.summary?.trim()).map((session) => (
            <article
              key={session.id}
              style={{ background: "#ffffff", border: "1px solid #f2edeb", borderRadius: 24, padding: "18px", boxShadow: "0 8px 24px rgba(87,66,61,.05)" }}
            >
              <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", gap: 10 }}>
                <span style={{ fontSize: 13.5, fontWeight: 600, color: "#57423d" }}>{journalEntryDayLabel(session.localDate, session.startedAt)}</span>
                <span style={{ flexShrink: 0, borderRadius: 999, padding: "5px 11px", fontSize: 12.5, fontWeight: 700, background: "#d8f0df", color: "#254f36" }}>
                  {l("Diário com IA", "AI journal")}
                </span>
              </div>
              {session.emotions?.length > 0 && (
                <strong style={{ display: "block", marginTop: 10, fontSize: 18, fontWeight: 800, color: "#1d1b1a", fontFamily: "'Plus Jakarta Sans', sans-serif", textTransform: "capitalize" }}>
                  {session.emotions.slice(0, 3).map(emotionLabel).join(" · ")}
                </strong>
              )}
              <p style={{ margin: "9px 0 0", fontSize: 14.5, lineHeight: 1.55, color: "#57423d" }}>{session.summary}</p>
            </article>
          ))}
          {journalEntries.length === 0 && !sessions.some((session) => session.summary?.trim()) ? (
            <p style={{ margin: 0, fontSize: 14.5, lineHeight: 1.55, color: "#57423d", background: "#ffffff", border: "1px solid #f2edeb", borderRadius: 24, padding: "20px 18px" }}>
              {l("Nenhum registro ainda. Toque em Novo registro e fale ou escreva — eu escuto e guardo pra você.", "No entries yet. Tap New entry and speak or write — I'll listen and keep it for you.")}
            </p>
          ) : journalEntries.map((entry, index) => {
            const emotion = entry.emotion || entry.emotions?.[0] || entry.stateLabel || l("Registro", "Entry");
            const audio = journalEntryIsAudio(entry);
            return (
              <article
                key={`${entry.date}-${entry.recordedAt ?? index}`}
                style={{ background: "#ffffff", border: "1px solid #f2edeb", borderRadius: 24, padding: "18px", boxShadow: "0 8px 24px rgba(87,66,61,.05)" }}
              >
                <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", gap: 10 }}>
                  <span style={{ fontSize: 13.5, fontWeight: 600, color: "#57423d" }}>{journalEntryDayLabel(entry.date, entry.recordedAt)}</span>
                  <span style={{
                    flexShrink: 0, borderRadius: 999, padding: "5px 11px", fontSize: 12.5, fontWeight: 700,
                    background: entry.humor >= 7 ? "#d8f0df" : "#f5efed",
                    color: entry.humor >= 7 ? "#254f36" : "#57423d",
                  }}>
                    {l("Humor", "Mood")} {entry.humor} · {l("Energia", "Energy")} {entry.energia}
                  </span>
                </div>
                <div style={{ display: "flex", alignItems: "center", gap: 9, marginTop: 10 }}>
                  <strong style={{ fontSize: 18, fontWeight: 800, color: "#1d1b1a", fontFamily: "'Plus Jakarta Sans', sans-serif", textTransform: "capitalize" }}>{emotionLabel(emotion)}</strong>
                  <span style={{
                    borderRadius: 999, padding: "3px 10px", fontSize: 12, fontWeight: 700,
                    background: audio ? "#f5efed" : "#ffd9de",
                    color: audio ? "#57423d" : "#7d444f",
                  }}>
                    {audio ? `🎙 ${l("Áudio", "Audio")}` : l("Texto", "Text")}
                  </span>
                </div>
                {entry.note?.trim() && (
                  <p style={{ margin: "9px 0 0", fontSize: 14.5, lineHeight: 1.55, color: "#57423d" }}>“{entry.note.trim()}”</p>
                )}
              </article>
            );
          })}

          {/* Chat do diário continua acessível, abaixo da lista */}
          <button
            type="button"
            onClick={() => { tapHaptic(); void openJournal(); }}
            style={{
              width: "100%", minHeight: 52, borderRadius: 999, cursor: "pointer",
              border: "1.5px solid #88b696", background: "#fffdf9", color: "#254f36",
              fontSize: 15, fontWeight: 800, fontFamily: "'Plus Jakarta Sans', sans-serif",
            }}
          >
            {sessionId || activePersistedSession
              ? l("Continuar conversa com a Airia", "Continue chatting with Airia")
              : l("Conversar com a Airia no diário", "Chat with Airia in the journal")}
          </button>

          {/* Extras abaixo, recolhidos: sessões, resumos e busca */}
          <details>
            <summary style={{ cursor: "pointer", fontSize: 14, fontWeight: 800, color: "#3d674d", padding: "8px 2px", fontFamily: "'Plus Jakarta Sans', sans-serif" }}>
              {l("Sessões e resumos anteriores", "Past sessions and summaries")}
            </summary>
            <div style={{ display: "flex", flexDirection: "column", gap: 16, marginTop: 10 }}>
          <div
            role="tablist"
            aria-label={l("Seções do diário", "Journal sections")}
            style={{
              display: "grid",
              gridTemplateColumns: "1fr 1fr",
              gap: 4,
              padding: 4,
              borderRadius: 999,
              background: "rgba(17,24,39,.04)",
            }}
          >
            {([
              { id: "today" as const, label: l("Hoje", "Today") },
              { id: "past" as const, label: l("Anteriores", "Past entries") },
            ]).map((tab) => {
              const active = journalTab === tab.id;
              return (
                <button
                  key={tab.id}
                  type="button"
                  role="tab"
                  aria-selected={active}
                  onClick={() => { tapHaptic(); setJournalTab(tab.id); }}
                  style={{
                    minHeight: 38,
                    borderRadius: 999,
                    border: 0,
                    cursor: "pointer",
                    fontSize: 13,
                    fontWeight: 800,
                    fontFamily: "inherit",
                    background: active ? "#fff" : "transparent",
                    color: active ? "var(--text-1)" : "var(--text-3)",
                    boxShadow: active ? "0 2px 8px rgba(31,42,54,.06)" : "none",
                    transition: "background 160ms ease, color 160ms ease",
                  }}
                >
                  {tab.label}
                  {tab.id === "past" && sessions.length > 0 ? ` (${sessions.length})` : ""}
                </button>
              );
            })}
          </div>

          {journalTab === "today" && (
          <div
            style={{
              background: "#fff",
              borderRadius: "24px",
              border: "1.5px solid var(--warm-border)",
              padding: "18px 18px 16px",
              boxShadow: "0 10px 24px rgba(31,42,54,0.05)",
              display: "flex",
              flexDirection: "column",
              gap: 14,
            }}
          >
            <div style={{ display: "flex", flexDirection: "column", gap: 6 }}>
              <p style={{ fontSize: 10.5, fontWeight: 700, letterSpacing: ".14em", textTransform: "uppercase", color: "var(--primary)", margin: 0 }}>
                {t("journal.singleEntry")}
              </p>
              <p style={{ fontSize: 16, fontWeight: 800, color: "var(--text-1)", margin: 0 }}>
                {t("journal.livingJournal")}
              </p>
              <p style={{ fontSize: 13, color: "var(--text-2)", lineHeight: 1.55, margin: 0 }}>
                {t("journal.livingJournalBody")}
              </p>
            </div>

            <AuraButtonV2 className="ui-btn-gradient" style={{ width: "100%", height: "52px" }} onClick={openJournal}>
              {mainButtonLabel}
            </AuraButtonV2>
          </div>
          )}

          {journalTab === "today" && latestSummary && (
            <div
              style={{
                background: "var(--airia-surface-strong)",
                borderRadius: "22px",
                border: "1.5px solid var(--phase-border)",
                padding: "16px 18px",
                boxShadow: "0 8px 24px rgba(31,42,54,0.04)",
                display: "flex",
                flexDirection: "column",
                gap: 10,
              }}
            >
              <p style={{ fontSize: 10.5, fontWeight: 700, letterSpacing: ".14em", textTransform: "uppercase", color: "var(--phase-accent-text)", margin: 0 }}>
                {t("journal.recentlySaved")}
              </p>
              <p style={{ fontSize: 14, lineHeight: 1.6, color: "var(--text-1)", margin: 0 }}>
                {latestSummary.text}
              </p>
              <div style={{ display: "flex", flexWrap: "wrap", gap: 8 }}>
                {latestSummary.emotions.map((emotion) => (
                  <span
                    key={emotion}
                    style={{
                      padding: "6px 10px",
                      borderRadius: 999,
                      background: "var(--phase-accent-soft)",
                      color: "var(--phase-accent-text)",
                      fontSize: 11,
                      fontWeight: 700,
                    }}
                  >
                    {emotion}
                  </span>
                ))}
                {latestSummary.themes.map((theme) => (
                  <span
                    key={theme}
                    style={{
                      padding: "6px 10px",
                      borderRadius: 999,
                      background: "var(--accent-primary-a1)",
                      color: "var(--text-1)",
                      fontSize: 11,
                      fontWeight: 700,
                    }}
                  >
                    {theme}
                  </span>
                ))}
              </div>
            </div>
          )}

          {journalTab === "past" && (
          <div style={{ display: "flex", flexDirection: "column", gap: 12 }}>
            <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between" }}>
              <p style={{ fontSize: 12, fontWeight: 700, letterSpacing: ".08em", textTransform: "uppercase", color: "var(--text-3)", margin: 0 }}>
                {t("journal.memory")}
              </p>
              <AuraButtonV2 variant="glass" size="sm" onClick={() => void loadSessions()}>
                Atualizar
              </AuraButtonV2>
            </div>

            {/* ── Search + emotion filter ── */}
            {sessions.length > 0 && (
              <div style={{ display: "flex", flexDirection: "column", gap: 8 }}>
                <div style={{ position: "relative" }}>
                  <span style={{
                    position: "absolute", left: 12, top: "50%", transform: "translateY(-50%)",
                    fontSize: 14, pointerEvents: "none", color: "var(--text-3)",
                  }}>🔍</span>
                  <input
                    type="text"
                    value={searchQuery}
                    onChange={(e) => setSearchQuery(e.target.value)}
                    placeholder={t("journal.searchPlaceholder", "Buscar por tema, emoção ou conteúdo...")}
                    style={{
                      width: "100%",
                      padding: "10px 12px 10px 34px",
                      borderRadius: 12,
                      border: searchQuery ? "1.5px solid rgba(99,152,169,0.45)" : "1.5px solid var(--warm-border)",
                      background: "#fff",
                      fontSize: 13,
                      color: "var(--text-1)",
                      outline: "none",
                      boxSizing: "border-box",
                      fontFamily: "'Plus Jakarta Sans', sans-serif",
                      transition: "border-color 0.2s",
                    }}
                  />
                </div>
                {/* Unique emotions as filter chips */}
                {(() => {
                  const allEmotions = [...new Set(sessions.flatMap(s => s.emotions))].slice(0, 8);
                  if (allEmotions.length === 0) return null;
                  return (
                    <div style={{ display: "flex", gap: 6, overflowX: "auto", paddingBottom: 2 }}>
                      {allEmotions.map(em => (
                        <button
                          key={em}
                          onClick={() => setFilterEmotion(filterEmotion === em ? null : em)}
                          style={{
                            flexShrink: 0,
                            padding: "5px 11px",
                            borderRadius: 999,
                            border: `1.5px solid ${filterEmotion === em ? "var(--phase-accent)" : "var(--phase-border)"}`,
                            background: filterEmotion === em ? "var(--phase-accent-soft)" : "var(--airia-surface-strong)",
                            color: filterEmotion === em ? "var(--phase-accent-text)" : "var(--text-3)",
                            fontSize: 11,
                            fontWeight: 700,
                            cursor: "pointer",
                            transition: "all 0.15s",
                            fontFamily: "'Plus Jakarta Sans', sans-serif",
                          }}
                        >
                          {em}
                        </button>
                      ))}
                    </div>
                  );
                })()}
              </div>
            )}

            {isSessionsLoading ? (
              <div style={{ display: "flex", flexDirection: "column", gap: 12 }}>
                {[1, 2, 3].map((i) => (
                  <div key={i} style={{ background: "#fff", borderRadius: 20, border: "1.5px solid var(--warm-border)", padding: 18, display: "flex", flexDirection: "column", gap: 10 }}>
                    <div style={{ display: "flex", gap: 10, alignItems: "center" }}>
                      <div className="skeleton" style={{ width: 36, height: 36, borderRadius: 10, flexShrink: 0 }} />
                      <div style={{ flex: 1, display: "flex", flexDirection: "column", gap: 6 }}>
                        <div className="skeleton" style={{ height: 13, width: "60%", borderRadius: 6 }} />
                        <div className="skeleton" style={{ height: 11, width: "35%", borderRadius: 6 }} />
                      </div>
                    </div>
                    <div className="skeleton" style={{ height: 11, width: "90%", borderRadius: 6 }} />
                    <div className="skeleton" style={{ height: 11, width: "70%", borderRadius: 6 }} />
                  </div>
                ))}
              </div>
            ) : sessions.length === 0 ? (
              <SmartEmptyState
                icon={MessageSquareText}
                title={l("Use o diário para dar contexto", "Use the journal to provide context")}
                description={l("A Airia entende melhor seu humor e energia quando você conta o que aconteceu, não só a nota do check-in.", "Airia understands your mood and energy better when you share what happened, not just the check-in score.")}
              ctaLabel={t("journal.firstSession")}
                onAction={openJournal}
                examples={[
                  { title: l("Hoje pesou porque...", "Today felt heavy because..."), description: l("Bom para organizar um dia confuso.", "Useful for organizing a confusing day.") },
                  { title: l("Preciso decidir sobre...", "I need to decide about..."), description: l("Bom quando tem uma escolha travada.", "Useful when a choice feels stuck.") },
                  { title: l("Quero guardar que...", "I want to remember that..."), description: l("Bom para criar memória útil para depois.", "Useful for building meaningful memory for later.") },
                ]}
              />
            ) : (
              (() => {
                const q = searchQuery.toLowerCase().trim();
                const filteredSessions = sessions.filter(s => {
                  if (filterEmotion && !s.emotions.includes(filterEmotion)) return false;
                  if (!q) return true;
                  return (
                    (s.summary ?? '').toLowerCase().includes(q) ||
                    s.emotions.some(e => e.toLowerCase().includes(q)) ||
                    s.themes.some(t => t.toLowerCase().includes(q))
                  );
                });
                if (filteredSessions.length === 0) return (
                  <div style={{ padding: "16px", textAlign: "center", color: "var(--text-3)", fontSize: 13 }}>
                    {t("journal.noSessionFound", { query: searchQuery || filterEmotion })}
                  </div>
                );
                return filteredSessions.map((session) => {
                const expanded = expandedSessionId === session.id;
                const isActive = session.status === "active";

                return (
                  <div
                    key={session.id}
                    onClick={() => setExpandedSessionId(expanded ? null : session.id)}
                    style={{
                      width: "100%",
                      textAlign: "left",
                      background: "#fff",
                      borderRadius: "20px",
                      border: "1.5px solid var(--warm-border)",
                      padding: "16px 18px",
                      boxShadow: "0 6px 16px rgba(31,42,54,0.04)",
                      display: "flex",
                      flexDirection: "column",
                      gap: 10,
                      cursor: "pointer",
                    }}
                  >
                    <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", gap: 10 }}>
                      <div style={{ display: "flex", flexDirection: "column", gap: 4 }}>
                        <p style={{ margin: 0, fontSize: 10.5, fontWeight: 700, letterSpacing: ".12em", textTransform: "uppercase", color: "var(--text-3)" }}>
                          {formatSessionDate(session.localDate, session.startedAt, resolveIntlLocale(i18n.language))}
                        </p>
                        <p style={{ margin: 0, fontSize: 14, fontWeight: 700, color: "var(--text-1)" }}>
                          {isActive ? l("Sessão em andamento", "Session in progress") : l("Sessão concluída", "Session completed")}
                        </p>
                      </div>
                      <span
                        style={{
                          padding: "6px 10px",
                          borderRadius: 999,
                          background: isActive ? "var(--phase-accent-soft)" : "var(--accent-primary-a1)",
                          color: isActive ? "var(--phase-accent-text)" : "var(--text-1)",
                          fontSize: 10.5,
                          fontWeight: 700,
                        }}
                      >
                        {isActive ? l("Retomar", "Resume") : l("Resumo", "Summary")}
                      </span>
                    </div>

                    <p style={{ margin: 0, fontSize: 13, lineHeight: 1.6, color: "var(--text-2)" }}>
                      {session.summary || l("Esta sessão ainda está aberta. Toque para retomar a conversa.", "This session is still open. Tap to resume the conversation.")}
                    </p>

                    {expanded && (
                      <div style={{ display: "flex", flexDirection: "column", gap: 10 }}>
                        {(session.emotions.length > 0 || session.themes.length > 0) && (
                          <div style={{ display: "flex", flexWrap: "wrap", gap: 8 }}>
                            {session.emotions.map((emotion) => (
                              <span
                                key={`${session.id}-${emotion}`}
                                style={{
                                  padding: "6px 10px",
                                  borderRadius: 999,
                                  background: "var(--phase-accent-soft)",
                                  color: "var(--phase-accent-text)",
                                  fontSize: 11,
                                  fontWeight: 700,
                                }}
                              >
                                {emotion}
                              </span>
                            ))}
                            {session.themes.map((theme) => (
                              <span
                                key={`${session.id}-${theme}`}
                                style={{
                                  padding: "6px 10px",
                                  borderRadius: 999,
                                  background: "var(--accent-primary-a1)",
                                  color: "var(--text-1)",
                                  fontSize: 11,
                                  fontWeight: 700,
                                }}
                              >
                                {theme}
                              </span>
                            ))}
                          </div>
                        )}

                        {isActive && (
                          <AuraButtonV2
                            variant="primary"
                            size="sm"
                            onClick={(event) => {
                              event.stopPropagation();
                              void openJournal();
                            }}
                          >
                            {t("journal.continueSession")}
                          </AuraButtonV2>
                        )}
                      </div>
                    )}
                  </div>
                );
              });
              })()
            )}
          </div>
          )}
            </div>
          </details>
        </div>
        {finalizationModal}
      </div>
    );
  }

  return (
    <div style={{ flex: 1, display: "flex", flexDirection: "column", background: "var(--warm-bg)", overflow: "hidden" }}>
      <div className="screen-content journal-stitch" style={{ flex: 1, overflowY: "auto", display: "flex", flexDirection: "column", padding: "16px 16px 24px" }}>
        <div style={{ display: "flex", alignItems: "center", gap: "12px", marginBottom: "24px" }}>
          <AuraButtonV2
            onClick={() => setView("overview")}
            style={{
              width: "40px",
              height: "40px",
              borderRadius: "50%",
              border: "1.5px solid var(--warm-border-2)",
              background: "#fff",
              display: "flex",
              alignItems: "center",
              justifyContent: "center",
              cursor: "pointer",
              flexShrink: 0,
              boxShadow: "0 2px 8px rgba(31,42,54,0.04)",
            }}
          >
            <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="var(--text-1)" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
              <line x1="19" y1="12" x2="5" y2="12" />
              <polyline points="12 19 5 12 12 5" />
            </svg>
          </AuraButtonV2>
          {/* A escuta acontece aqui, na conversa aberta — não só na visão geral.
              O diário abre direto neste modo quando há sessão em andamento, que
              é a maior parte das vezes. */}
          <AiriaMascot phase={cycleReport.phase} motion="listen" size={40} decorative />
          <div>
            <h2 style={{ fontFamily: "'Poppins'", fontSize: "16px", fontWeight: 800, color: "var(--text-1)", margin: 0 }}>
              {t("journal.aiJournal")}
            </h2>
            <div style={{ display: "flex", alignItems: "center", gap: "6px" }}>
              <span
                style={{
                  width: "6px",
                  height: "6px",
                  borderRadius: "50%",
                  background: isTyping ? "var(--accent-sage)" : "var(--accent-sky)",
                  animation: isTyping ? "pulse 1.2s infinite" : "none",
                }}
              />
              <p style={{ fontSize: "10.5px", fontWeight: 700, letterSpacing: ".1em", textTransform: "uppercase", color: "var(--text-3)", margin: 0 }}>
                {isTyping ? l("Airia contemplando...", "Airia is reflecting...") : l("Sessão aberta", "Session open")}
              </p>
            </div>
          </div>
        </div>

        {!isTyping && (
          <div style={{ marginBottom: 18, display: "flex", flexDirection: "column", gap: 10 }}>
            <div style={{ display: "flex", flexWrap: "wrap", gap: 8 }} role="tablist" aria-label={l("Modo da conversa", "Conversation mode")}>
              {(Object.keys(JOURNAL_GUIDES) as JournalGuideMode[]).map((mode) => (
                <button
                  key={mode}
                  type="button"
                  role="tab"
                  aria-selected={guideMode === mode}
                  onClick={() => { tapHaptic(); setGuideMode(mode); }}
                  style={{
                    minHeight: 38, padding: "0 14px", borderRadius: 999, cursor: "pointer",
                    border: "1.5px solid #88b696",
                    background: guideMode === mode ? "#3d674d" : "#fffdf9",
                    color: guideMode === mode ? "#ffffff" : "#254f36",
                    fontSize: 13, fontWeight: 800, fontFamily: "'Plus Jakarta Sans', sans-serif",
                  }}
                >
                  {JOURNAL_GUIDES[mode].label}
                </button>
              ))}
            </div>
            <div style={{ display: "flex", flexWrap: "wrap", gap: 8, alignItems: "center" }} aria-label={l("Tom da Airia", "Airia's tone")}>
              <span style={{ fontSize: 12, fontWeight: 700, color: "#57423d" }}>{l("Tom:", "Tone:")}</span>
              {(Object.keys(JOURNAL_TONES) as JournalTone[]).map((tone) => (
                <button
                  key={tone}
                  type="button"
                  aria-pressed={journalTone === tone}
                  onClick={() => {
                    tapHaptic();
                    setJournalTone(tone);
                    try { window.localStorage.setItem("airia.journal.tone", tone); } catch { /* sem persistência */ }
                  }}
                  style={{
                    minHeight: 32, padding: "0 12px", borderRadius: 999, cursor: "pointer",
                    border: "1px solid #e7e1df",
                    background: journalTone === tone ? "#d8f0df" : "#ffffff",
                    color: "#254f36", fontSize: 12.5, fontWeight: 700,
                    fontFamily: "'Plus Jakarta Sans', sans-serif",
                  }}
                >
                  {JOURNAL_TONES[tone].label}
                </button>
              ))}
            </div>
            {guidePrompt && (
              <button
                type="button"
                onClick={() => { tapHaptic(); setInput(guidePrompt); }}
                style={{
                  alignSelf: "flex-start", minHeight: 40, padding: "8px 16px", borderRadius: 999, cursor: "pointer",
                  border: "1.5px dashed #88b696", background: "#fffdf9", color: "#254f36",
                  fontSize: 13.5, fontWeight: 700, fontFamily: "'Plus Jakarta Sans', sans-serif", textAlign: "left",
                }}
              >
                {guidePrompt}
              </button>
            )}
            {messages.length <= 1 && lastJournalMemoryLine(sessions) && (
              <p style={{ margin: 0, fontSize: 13, lineHeight: 1.55, color: "#254f36", background: "#eff9f1", border: "1px solid #d8f0df", borderRadius: 16, padding: "10px 14px" }}>
                {lastJournalMemoryLine(sessions)}
              </p>
            )}
            {(journalMemory.themes.length > 0 || journalMemory.emotions.length > 0) && (
              <p style={{ margin: 0, fontSize: 12.5, lineHeight: 1.55, color: "#57423d" }}>
                {l("Sua memória aqui: ", "Your memory here: ")}
                {[...journalMemory.themes, ...journalMemory.emotions].slice(0, 5).map((item) => `${item.value} (${item.count}x)`).join(" · ")}
                {l(" — eu cruzo isso com seu estado, objetivos e padrões.", " — I cross this with your state, goals and patterns.")}
              </p>
            )}
            <p style={{ margin: 0, fontSize: 12, lineHeight: 1.5, color: "#57423d" }}>
              {l("Sua memória e sua voz são só suas — nada é vendido nem usado para anúncio. Exportar ou apagar fica em Configurações.", "Your memory and voice are yours alone — never sold or used for ads. Export or delete lives in Settings.")}
            </p>
          </div>
        )}

        <div className="chat-wrap" style={{ flex: 1, display: "flex", flexDirection: "column", gap: "16px" }}>
          {messages.map((message, index) =>
            message.role === "assistant" ? (
              <div key={message.id ?? index} className="bubble" style={{ maxWidth: "88%" }}>
                <p className="bubble-name" style={{ color: "var(--text-2)", fontWeight: 700, fontSize: "10px", marginBottom: "6px" }}>
                  Airia
                </p>
                <div
                  className="bubble-ai"
                  style={{
                    background: "#fff",
                    border: "1.2px solid var(--warm-border)",
                    borderRadius: "20px 20px 20px 4px",
                    boxShadow: "0 4px 12px rgba(31,42,54,0.03)",
                    padding: "14px 16px",
                    color: "var(--text-1)",
                    fontSize: "14px",
                    lineHeight: "1.55",
                  }}
                >
                  {message.content}
                </div>
              </div>
            ) : (
              <div
                key={message.id ?? index}
                className="bubble bubble-user"
                style={{
                  alignSelf: "flex-end",
                  maxWidth: "88%",
                  background: "var(--accent-primary-a3)",
                  border: "1px solid var(--airia-border-strong)",
                  color: "var(--text-1)",
                  borderRadius: "20px 20px 4px 20px",
                  padding: "14px 16px",
                  fontSize: "14px",
                  lineHeight: "1.55",
                  boxShadow: "0 10px 20px var(--phase-aura-glow)",
                }}
              >
                {message.content}
              </div>
            ),
          )}

          {isTyping && messages[messages.length - 1]?.role !== "assistant" && (
            <div className="bubble" style={{ maxWidth: "88%" }}>
              <div
                className="bubble-ai"
                style={{
                  background: "var(--airia-surface-strong)",
                  border: "1.2px solid var(--warm-border)",
                  borderRadius: "20px 20px 20px 4px",
                  padding: "14px 16px",
                  color: "var(--text-3)",
                }}
              >
                ✦ Digitando...
              </div>
            </div>
          )}

          {/* Proposta de check-in e/ou meta a partir do que foi contado.
              Aparece depois da resposta, com confirmação — o diário é lugar de
              desabafo, e gravar sem pedir transformaria isso em formulário. */}
          {shouldRenderCommandPlan(commandPlan) && commandPlan && (
            <CommandPlanCard
              plan={commandPlan}
              applying={applyingPlan}
              onChange={updatePlanOperation}
              onApply={applyJournalPlan}
            />
          )}

          {sharedRiskSafety?.route !== "human_support" &&
            sharedRiskSafety?.route !== "crisis_protocol" &&
            detectedObjectives.length > 0 && (
              <JournalObjectiveCards
                items={detectedObjectives}
                onDismiss={(id) =>
                  setDetectedObjectives((prev) => prev.filter((item) => item.id !== id))
                }
              />
            )}

          <SafetyProtocolCard
            riskSafety={sharedRiskSafety}
            surface="journal"
            
          />

          <div ref={chatEndRef} />
        </div>

        <div style={{ marginTop: "20px" }}>
          <div
            className="journal-input-row"
            style={{
              background: "var(--airia-surface-strong)",
              border: "1.5px solid var(--warm-border-2)",
              backdropFilter: "blur(14px)",
              borderRadius: "24px",
              padding: "8px 8px 8px 16px",
              boxShadow: "0 8px 24px rgba(31,42,54,0.06)",
              gap: "10px",
            }}
          >
            <textarea
              className="journal-input"
              placeholder={t("journal.placeholder", "O que você está pensando?")}
              value={input}
              onChange={(event) => setInput(event.target.value)}
              disabled={isTyping || isFinalizing}
              rows={4}
              style={{
                fontSize: "14px",
                color: "var(--text-1)",
                fontWeight: 500,
                minHeight: "96px",
                resize: "none",
                lineHeight: 1.45,
              }}
            />
            {liveReplyPending && (
              <div style={{
                display: "flex",
                alignItems: "center",
                justifyContent: "space-between",
                padding: "6px 4px 2px",
                gap: 8,
              }}>
                <span style={{ fontSize: 11, color: "var(--text-3)", display: "flex", alignItems: "center", gap: 5 }}>
                  <span style={{ display: "inline-block", width: 6, height: 6, borderRadius: "50%", background: "var(--phase-accent-solid)", animation: "voicePulse 1.4s ease-in-out infinite" }} />
                  {t("journal.responding")}
                </span>
                <button
                  type="button"
                  onClick={() => {
                    if (liveReplyTimerRef.current) clearTimeout(liveReplyTimerRef.current);
                    setLiveReplyPending(false);
                  }}
                  style={{ fontSize: 11, color: "var(--text-3)", background: "none", border: "none", cursor: "pointer", padding: "0 2px", textDecoration: "underline" }}
                >
                  {t("common.cancel")}
                </button>
              </div>
            )}
            <div style={{ display: "flex", gap: "6px" }}>
              {voiceSupported && (
              <button
                type="button"
                onClick={() => toggleVoice()}
                title={isRecording ? t("journal.stop") : t("journal.speak")}
                aria-label={isRecording ? t("journal.stopRecording") : t("journal.dictate")}
                style={{
                  minWidth: "84px",
                  height: "40px",
                  padding: "0 14px",
                  borderRadius: "999px",
                  border: "1.5px solid #88b696",
                  background: isRecording ? "#3d674d" : "#fffdf9",
                  display: "flex",
                  alignItems: "center",
                  justifyContent: "center",
                  gap: "6px",
                  cursor: "pointer",
                  transition: "all 200ms",
                  color: isRecording ? "#fff" : "#254f36",
                  fontSize: "13px",
                  fontWeight: 800,
                  fontFamily: "'Plus Jakarta Sans', sans-serif",
                  animation: isRecording ? "voicePulse 1.4s ease-in-out infinite" : "none",
                }}
              >
                <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
                  <path d="M12 1a3 3 0 0 0-3 3v8a3 3 0 0 0 6 0V4a3 3 0 0 0-3-3z" />
                  <path d="M19 10v2a7 7 0 0 1-14 0v-2" />
                  <line x1="12" y1="19" x2="12" y2="23" />
                  <line x1="8" y1="23" x2="16" y2="23" />
                </svg>
                {isRecording ? l("Parar", "Stop") : l("Falar", "Speak")}
              </button>
              )}
              <button
                type="button"
                className="journal-send"
                aria-label={l("Enviar mensagem", "Send message")}
                aria-busy={isTyping}
                disabled={!input.trim() || !sessionId || isTyping || isFinalizing}
                onClick={() => void sendMessage()}
                style={{
                  width: "36px",
                  height: "36px",
                  borderRadius: "50%",
                  border: "none",
                  background: "var(--primary)",
                  display: "flex",
                  alignItems: "center",
                  justifyContent: "center",
                  cursor: (!input.trim() || !sessionId || isTyping || isFinalizing) ? "default" : "pointer",
                  boxShadow: "var(--shadow-primary)",
                  opacity: (!input.trim() || !sessionId || isTyping || isFinalizing) ? 0.4 : 1,
                }}
              >
                <svg aria-hidden="true" width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="var(--text-1)" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round">
                  <line x1="22" y1="2" x2="11" y2="13" />
                  <polygon points="22 2 15 22 11 13 2 9 22 2" />
                </svg>
              </button>
            </div>
          </div>

          {isRecording && (
            <div style={{ display: "flex", alignItems: "center", gap: 8, marginTop: 8, padding: "0 4px" }}>
              <span style={{ width: 8, height: 8, borderRadius: "50%", background: "var(--accent-sage)", flexShrink: 0, animation: "voicePulse 1.4s ease-in-out infinite" }} />
              <p style={{ margin: 0, fontSize: 12, color: "var(--text-3)", lineHeight: 1.4, fontStyle: interimVoice ? "italic" : "normal" }}>
                {interimVoice || l("Ouvindo… pode falar, eu escrevo pra você.", "Listening… go ahead, I'll write it down for you.")}
              </p>
            </div>
          )}
          <style>{`@keyframes voicePulse { 0%,100% { opacity: 1; } 50% { opacity: 0.35; } }`}</style>

          <button
            type="button"
            onClick={() => void finalizeSession()}
            disabled={!sessionId || isFinalizing}
            style={{
              display: "block",
              width: "auto",
              margin: "10px auto 0",
              background: "none",
              border: "none",
              padding: "4px 0",
              color: "var(--text-3)",
              fontSize: "11px",
              fontWeight: 500,
              letterSpacing: ".03em",
              cursor: !sessionId || isFinalizing ? "default" : "pointer",
              opacity: !sessionId || isFinalizing ? 0.4 : 0.7,
              textDecoration: "underline",
              textDecorationStyle: "dotted",
              textUnderlineOffset: "3px",
            }}
          >
            {isFinalizing ? l("Salvando...", "Saving...") : l("encerrar e salvar sessão", "end and save session")}
          </button>
        </div>
      </div>
      {finalizationModal}
    </div>
  );
}
