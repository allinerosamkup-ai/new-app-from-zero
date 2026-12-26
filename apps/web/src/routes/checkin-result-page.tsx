import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { useLocation, useNavigate } from "react-router-dom";
import { AnimatePresence, motion } from "framer-motion";
import {
  ArrowRight,
  BookOpen,
  Check,
  CloudSun,
  Compass,
  Moon,
  Play,
  Plus,
  RefreshCw,
  RotateCcw,
  Sparkles,
  Sun,
  X,
} from "lucide-react";
import { useAuraStore } from "../features/aura/store";
import { computeMoodCycle } from "../utils/mood-cycle-engine";
import { useLocalizedCopy } from "../i18n";
import { AiriaMascot } from "../components/airia/AiriaMascot";
import { AiLoading } from "../components/airia/AiLoading";
import { TaskFlowRunModal, type ActiveFocusTask } from "../components/airia/TaskFlowRunModal";
import { SafetyProtocolCard, type RiskSafety } from "../components/aura/SafetyProtocolCard";
import { useToast } from "../components/Toast";
import { api } from "../lib/api";
import { useAiriaReading } from "../lib/airia-reading";
import {
  POSITIVE_ZONE_TARGET,
  computePositiveZoneStatus,
  getDayPeriod,
  getDayPeriodLabel,
  getLatestCheckin,
  rankGoalsForEnergy,
  type CheckinGuidanceResponse,
  type DayPeriodKey,
} from "../lib/airia-interlink";
import { getLocalDateKey } from "../utils/day-context";
import { milestoneCopy, readRetention } from "../lib/retention";
import { successHaptic, tapHaptic } from "../utils/haptics";
import "../styles/aura.css";

type SavedCheckinReceipt = {
  analysisStatus?: string;
  riskSafety?: RiskSafety;
  mood?: number;
  energy?: number;
  note?: string;
  slot?: string;
};

type StepCandidate = {
  objectiveId: string;
  objectiveTitle: string;
  actionId: string;
  title: string;
  estimatedMinutes: number;
  reason?: string;
};

type ActiveModalTarget =
  | { kind: "objective"; objectiveId: string; actionId: string; task: ActiveFocusTask }
  | { kind: "fresh"; task: ActiveFocusTask };


// Stitch inline: resultado nunca depende de folha externa (print 26/12 botões crus).
const pillBase={display:"inline-flex",alignItems:"center",justifyContent:"center",gap:8,minHeight:52,padding:"14px 26px",borderRadius:999,fontSize:15,lineHeight:"20px",fontWeight:800,fontFamily:"inherit",cursor:"pointer",boxSizing:"border-box"} as const;
const pillPrimary={...pillBase,border:0,background:"#3D674D",color:"#FFFFFF",boxShadow:"0 4px 6px -1px rgba(0,0,0,.1),0 2px 4px -2px rgba(0,0,0,.1)"} as const;
const pillSoft={...pillBase,border:"1px solid transparent",background:"#D8F0DF",color:"#254F36"} as const;
const pillOutline={...pillBase,border:"1.5px solid #B9D4C2",background:"#FFFFFF",color:"#1D1B1A"} as const;
const pillSmall={...pillOutline,minHeight:44,padding:"10px 18px",fontSize:14} as const;
const resultCard={background:"#FFFFFF",border:"1px solid #D8E6DC",borderRadius:24,padding:22,boxShadow:"0 8px 24px rgba(61,103,77,.08)",boxSizing:"border-box",width:"100%"} as const;
const INTERNAL_LABELS:Record<string,string>={good_talk:"Boa conversa",kind_words:"Palavras gentis",slept_well:"Dormi bem",slept_little:"Dormi pouco",woke_up_night:"Acordei no meio da noite",no_exercise:"Fiquei parada",healthy_meal:"Me alimentei bem",skipped_meals:"Pulei refeições",took_meds:"Tomei minha medicação",forgot_meds:"Esqueci a medicação",fresh_air:"Ar fresco",social_drain:"Interação social me drenou",relationship_conflict:"Conflito no relacionamento",focused_session:"Consegui me concentrar",hyperfocus_stuck:"Hiperfoco travado",small_win:"Pequena vitória",finished_task:"Tarefa concluída",feeling_valued:"Me senti valorizada",work_pressure:"Pressão no trabalho",plan_changed:"Planos mudaram",hard_decision:"Decisão difícil",low_dopamine:"Nada parece interessante",financial_stress:"Estresse financeiro",bad_news:"Notícia ruim",pms_symptoms:"Sintomas de TPM",heavy_period:"Ciclo intenso",fiz_algo_gosto:"Fiz algo que gosto",self_trust:"Confiança em mim",overwhelmed:"Sobrecarga mental",dissociated:"Piloto automático",loneliness:"Solidão",support:"Me senti apoiada",exercise:"Mexi o corpo",stuck:"Paralisada",rest:"Descanso"};
export function humanizeInternalCodes(text?:string|null):string{if(!text)return "";let out=text;for(const [code,label] of Object.entries(INTERNAL_LABELS))out=out.split(code).join(label);return out.replace(/\b[a-z]+(?:_[a-z]+)+\b/g,(m)=>m.split("_").join(" "));}

function PeriodIcon({ period }: { period: DayPeriodKey }) {
  if (period === "morning") return <Sun size={14} strokeWidth={2.2} aria-hidden="true" />;
  if (period === "afternoon") return <CloudSun size={14} strokeWidth={2.2} aria-hidden="true" />;
  return <Moon size={14} strokeWidth={2.2} aria-hidden="true" />;
}

function focusTagLabel(
  tag: "presenca" | "energia" | "humor" | "flow" | "desacelerar",
  l: (pt: string, en: string) => string,
): string {
  switch (tag) {
    case "presenca":
      return l("Presença", "Presence");
    case "energia":
      return l("Energia", "Energy");
    case "humor":
      return l("Humor", "Mood");
    case "flow":
      return l("Flow", "Flow");
    case "desacelerar":
      return l("Desacelerar", "Wind down");
  }
}

function clampScore(value: number | null | undefined): number | null {
  if (typeof value !== "number" || !Number.isFinite(value)) return null;
  return Math.max(1, Math.min(10, Math.round(value * 10) / 10));
}

export function CheckinResultPage() {
  const l = useLocalizedCopy();
  const isEnglish = l("pt", "en") === "en";
  const navigate = useNavigate();
  const location = useLocation();
  const savedReceipt = (location.state as SavedCheckinReceipt | null) ?? null;
  const { state, moodPhase, prepareJournalFromMood, refreshData, refreshObjectives, toggleSubGoal } = useAuraStore();
  const { reading } = useAiriaReading();
  const retention = useMemo(
    () => readRetention(state.checkinHistory || [], { english: isEnglish }),
    [state.checkinHistory, isEnglish],
  );
  const { showSuccess, showError } = useToast();

  const [guidance, setGuidance] = useState<CheckinGuidanceResponse | null>(null);
  const [guidanceLoading, setGuidanceLoading] = useState(true);
  const [guidanceError, setGuidanceError] = useState<string | null>(null);
  const [retryNonce, setRetryNonce] = useState(0);
  const [stepIndex, setStepIndex] = useState(0);
  const [completedStepIds, setCompletedStepIds] = useState<string[]>([]);
  const [freshDone, setFreshDone] = useState(false);
  const [savingFresh, setSavingFresh] = useState(false);
  const [freshSavedGoalId, setFreshSavedGoalId] = useState<string | null>(null);
  const [activeModal, setActiveModal] = useState<ActiveModalTarget | null>(null);
  const lastFetchedKeyRef = useRef<string>("");

  useEffect(() => {
    successHaptic();
    void refreshData();
  }, []);

  const latest = useMemo(
    () => getLatestCheckin(state.checkinHistory),
    [state.checkinHistory],
  );

  const cycle = useMemo(
    () => computeMoodCycle(state.checkinHistory || []),
    [state.checkinHistory],
  );

  const moodScore = clampScore(savedReceipt?.mood ?? latest?.humor ?? reading?.currentState.moodScore);
  const energyScore = clampScore(savedReceipt?.energy ?? latest?.energia ?? reading?.currentState.energyScore);
  const currentNote = (savedReceipt?.note ?? latest?.note ?? "").trim();
  const currentSlot = savedReceipt?.slot ?? latest?.checkinSlot ?? undefined;
  const cyclePhase = latest?.cyclePhase ?? cycle.phaseLabel ?? null;

  const nowHour = useMemo(() => new Date().getHours(), []);
  const computedPeriod = useMemo(
    () => getDayPeriod(nowHour, currentSlot),
    [nowHour, currentSlot],
  );
  const displayPeriod: DayPeriodKey = guidance?.period ?? computedPeriod;
  const displayPeriodLabel = guidance?.periodLabel || getDayPeriodLabel(displayPeriod, isEnglish);

  const positiveZone = useMemo(
    () => computePositiveZoneStatus(moodScore, energyScore),
    [moodScore, energyScore],
  );

  const effectiveRiskSafety: RiskSafety | undefined =
    savedReceipt?.riskSafety ?? latest?.riskSafety ?? reading?.riskSafety;
  const safetySuppressed = Boolean(
    guidance?.safetySuppressed ||
      effectiveRiskSafety?.route === "crisis_protocol" ||
      effectiveRiskSafety?.route === "human_support",
  );

  const analysisUnavailable =
    savedReceipt?.analysisStatus === "unavailable" ||
    latest?.analysisStatus === "unavailable";

  const requestKey = `${latest?.recordedAt ?? latest?.date ?? "pending"}|${moodScore ?? ""}|${energyScore ?? ""}|${currentSlot ?? ""}|${retryNonce}`;

  const loadGuidance = useCallback(async (signal?: AbortSignal) => {
    setGuidanceLoading(true);
    setGuidanceError(null);
    const cacheKey = `airia-guidance:${getLocalDateKey()}|${currentSlot ?? ""}|${moodScore ?? ""}|${energyScore ?? ""}`;
    try {
      const cached = sessionStorage.getItem(cacheKey);
      if (cached) {
        setGuidance(JSON.parse(cached) as CheckinGuidanceResponse);
        setGuidanceLoading(false);
        return;
      }
    } catch { /* cache opcional */ }
    try {
      const payload: Record<string, unknown> = {
        localDate: getLocalDateKey(),
        hour: new Date().getHours(),
        locale: isEnglish ? "en-US" : "pt-BR",
      };
      if (currentSlot) payload.slot = currentSlot;
      if (moodScore !== null) payload.mood = moodScore;
      if (energyScore !== null) payload.energy = energyScore;
      if (currentNote) payload.note = currentNote.slice(0, 2000);
      if (cyclePhase) payload.cyclePhase = cyclePhase;

      const data = (await Promise.race([
        api.post("/checkin/guidance", payload),
        new Promise((_, reject) => setTimeout(() => reject(new Error("timeout")), 12000)),
      ])) as CheckinGuidanceResponse;
      if (signal?.aborted) return;
      try { sessionStorage.setItem(cacheKey, JSON.stringify(data)); } catch { /* cache opcional */ }
      setGuidance(data);
      setStepIndex(0);
    } catch (err) {
      if (signal?.aborted) return;
      const message =
        err instanceof Error && err.message.trim()
          ? err.message
          : l(
              "Não foi possível gerar o diagnóstico da IA agora. Seu check-in foi salvo.",
              "Could not generate AI guidance right now. Your check-in is saved.",
            );
      setGuidanceError(message);
    } finally {
      if (!signal?.aborted) setGuidanceLoading(false);
    }
  }, [currentNote, currentSlot, cyclePhase, energyScore, isEnglish, l, moodScore]);

  useEffect(() => {
    if (lastFetchedKeyRef.current === requestKey) return;
    lastFetchedKeyRef.current = requestKey;
    const controller = new AbortController();
    void loadGuidance(controller.signal);
    return () => {
      controller.abort();
      if (lastFetchedKeyRef.current === requestKey) {
        lastFetchedKeyRef.current = "";
      }
    };
  }, [loadGuidance, requestKey]);

  // Build objective step candidates: prefer Gemini-selected step + backend alternatives,
  // falling back to local energy ranking over real active goals while loading or if AI failed.
  const rankedLocalSteps = useMemo<StepCandidate[]>(() => {
    const ranked = rankGoalsForEnergy(state.goals || [], energyScore, moodScore);
    return ranked.slice(0, 5).map((item) => ({
      objectiveId: String(item.goal.id),
      objectiveTitle: item.goal.title,
      actionId: String(item.action.id),
      title: item.action.title,
      estimatedMinutes: item.estimatedMinutes,
      reason: isEnglish ? item.fitLabelEn : item.fitLabelPt,
    }));
  }, [energyScore, isEnglish, moodScore, state.goals]);

  const stepCandidates = useMemo<StepCandidate[]>(() => {
    const list: StepCandidate[] = [];
    const seen = new Set<string>();
    const pushUnique = (item: StepCandidate | null | undefined) => {
      if (!item || !item.actionId || seen.has(item.actionId)) return;
      if (completedStepIds.includes(item.actionId)) return;
      seen.add(item.actionId);
      list.push(item);
    };

    if (guidance?.objectiveStep) {
      pushUnique(guidance.objectiveStep);
    }
    if (guidance?.alternatives?.length) {
      for (const alt of guidance.alternatives) {
        pushUnique({
          objectiveId: alt.objectiveId,
          objectiveTitle: alt.objectiveTitle,
          actionId: alt.actionId,
          title: alt.title,
          estimatedMinutes: alt.estimatedMinutes,
        });
      }
    }
    if (list.length === 0) {
      for (const local of rankedLocalSteps) {
        pushUnique(local);
      }
    }
    return list;
  }, [completedStepIds, guidance, rankedLocalSteps]);

  const currentStep = stepCandidates.length > 0
    ? stepCandidates[stepIndex % stepCandidates.length]
    : null;
  const hasAlternatives = stepCandidates.length > 1;

  const avgMeterScore = useMemo(() => {
    if (moodScore !== null && energyScore !== null) return (moodScore + energyScore) / 2;
    return moodScore ?? energyScore ?? null;
  }, [energyScore, moodScore]);

  const meterPercent = avgMeterScore !== null ? Math.max(6, Math.min(100, (avgMeterScore / 10) * 100)) : 0;

  const headline =
    guidance?.headline ||
    (guidanceLoading
      ? l("Lendo seu momento…", "Reading your moment…")
      : analysisUnavailable
        ? l("Check-in salvo", "Check-in saved")
        : positiveZone.inPositiveZone
          ? l("Hoje você vibra em calma e presença.", "Today you vibrate in calm and presence.")
          : l("Check-in registrado", "Check-in recorded"));

  const gentleReminder =
    guidance?.positiveZone?.note ||
    (positiveZone.inPositiveZone
        ? l(
            "proteja pequenos intervalos de silêncio ao longo do dia para manter essa leveza até o fim.",
            "protect small pockets of silence through the day to keep this lightness until the end.",
          )
        : l(
            "um passo pequeno já conta — proteja seu ritmo sem pressa hoje.",
            "one small step already counts — protect your pace without rushing today.",
          ));

  const handleCycleStep = () => {
    tapHaptic();
    setStepIndex((prev) => prev + 1);
  };

  const handleStartObjectiveStep = (step: StepCandidate) => {
    tapHaptic();
    setActiveModal({
      kind: "objective",
      objectiveId: step.objectiveId,
      actionId: step.actionId,
      task: {
        id: step.actionId,
        title: step.title,
        goalTitle: step.objectiveTitle,
        humor: moodScore,
        energia: energyScore,
        cyclePhase,
      },
    });
  };

  const handleStartFreshAction = () => {
    if (!guidance?.freshAction) return;
    tapHaptic();
    setActiveModal({
      kind: "fresh",
      task: {
        id: `fresh-${Date.now()}`,
        title: guidance.freshAction.title,
        goalTitle: focusTagLabel(guidance.freshAction.focusTag, l),
        intention: guidance.freshAction.why,
        humor: moodScore,
        energia: energyScore,
        cyclePhase,
      },
    });
  };

  const handleSaveFreshAsObjective = async () => {
    if (!guidance?.freshAction || savingFresh || freshSavedGoalId) return;
    tapHaptic();
    setSavingFresh(true);
    try {
      const created = (await api.post("/objectives", {
        title: guidance.freshAction.title,
        description: guidance.freshAction.why,
        subgoals: [],
      })) as { id?: string; objective?: { id?: string } } | null;
      await refreshObjectives();
      const newId = String(created?.id ?? created?.objective?.id ?? "saved");
      setFreshSavedGoalId(newId);
      successHaptic();
      showSuccess(l("Salvo em Objetivos.", "Saved to Objectives."));
    } catch (err) {
      showError(
        err instanceof Error
          ? err.message
          : l("Não foi possível salvar agora.", "Could not save right now."),
      );
    } finally {
      setSavingFresh(false);
    }
  };

  const handleCompleteModal = async () => {
    if (!activeModal) return;
    if (activeModal.kind === "objective") {
      try {
        await toggleSubGoal(activeModal.objectiveId, activeModal.actionId);
        setCompletedStepIds((prev) => [...prev, activeModal.actionId]);
        setStepIndex(0);
        showSuccess(l("Passo concluído.", "Step completed."));
      } catch (err) {
        showError(
          err instanceof Error
            ? err.message
            : l("Não foi possível concluir o passo.", "Could not complete step."),
        );
      }
    } else {
      setFreshDone(true);
      showSuccess(l("Prática registrada.", "Practice recorded."));
    }
    setActiveModal(null);
  };

  const handleRetryGuidance = () => {
    tapHaptic();
    setRetryNonce((n) => n + 1);
  };

  return (
    <div className="result-shell">
      <div className="cr-screen">
        {/* Resultado Stitch: selo + X, frase grande, mascote grande,
            card de leitura. O resto (passo, ação, métricas, diário) é
            extra e mora abaixo dos CTAs. */}
        <motion.section
          initial={{ opacity: 0, y: 12 }}
          animate={{ opacity: 1, y: 0 }}
          transition={{ duration: 0.32, ease: [0.22, 1, 0.36, 1] }}
          aria-label={l("Resultado do check-in", "Check-in result")}
        >
          <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", gap: 12, marginBottom: 22 }}>
            <span
              style={{
                display: "inline-flex", alignItems: "center", gap: 6,
                padding: "8px 16px", borderRadius: 999,
                background: "#D8F0DF", color: "#254F36",
                fontSize: 14, fontWeight: 700,
              }}
            >
              <Check size={15} strokeWidth={2.6} aria-hidden="true" />
              {l("Check-in concluído", "Check-in complete")}
            </span>
            <button
              type="button"
              aria-label={l("Fechar e voltar para Hoje", "Close and go back to Today")}
              onClick={() => { tapHaptic(); navigate("/home", { replace: true }); }}
              style={{
                width: 46, height: 46, borderRadius: "50%",
                border: "1.5px solid #F2EDEB", background: "#FFFFFF",
                display: "flex", alignItems: "center", justifyContent: "center",
                color: "#1D1B1A", cursor: "pointer", flexShrink: 0,
              }}
            >
              <X size={20} />
            </button>
          </div>

          <h1 style={{ margin: "0 0 8px", fontSize: 34, lineHeight: 1.18, fontWeight: 800, letterSpacing: -0.5, color: "#1D1B1A" }}>
            {headline}
          </h1>

          <div
            aria-hidden="true"
            style={{
              display: "flex", justifyContent: "center", margin: "18px 0 26px",
            }}
          >
            <div
              style={{
                width: 196, height: 196, borderRadius: "50%",
                background: "radial-gradient(circle, #D8F0DF 0%, rgba(216,240,223,.45) 62%, rgba(216,240,223,0) 78%)",
                display: "flex", alignItems: "center", justifyContent: "center",
              }}
            >
              <AiriaMascot phase={moodPhase} motion="understand" size={168} decorative />
            </div>
          </div>

          {(retention.reachedMilestone || retention.microDiscovery) && (
            <div style={{ margin: "0 0 18px", padding: "16px 18px", borderRadius: 20, background: "#EFF9F1", border: "1px solid #B9D4C2", boxSizing: "border-box" }}>
              {retention.reachedMilestone && (
                <p style={{ margin: 0, fontSize: 16, fontWeight: 800, lineHeight: 1.45, color: "#254F36" }}>
                  {milestoneCopy(retention.reachedMilestone, isEnglish)}
                </p>
              )}
              {retention.microDiscovery && (
                <p style={{ margin: retention.reachedMilestone ? "8px 0 0" : 0, fontSize: 14.5, lineHeight: 1.55, color: "#1D1B1A" }}>
                  {retention.microDiscovery}
                </p>
              )}
              {!retention.reachedMilestone && retention.nextMilestone && (
                <p style={{ margin: "8px 0 0", fontSize: 13, lineHeight: 1.5, color: "#57423D" }}>
                  {l(
                    `${retention.presenceDays} ${retention.presenceDays === 1 ? "dia" : "dias"} de presença — faltam ${retention.daysToNextMilestone} para o marco de ${retention.nextMilestone}, no seu ritmo.`,
                    `${retention.presenceDays} ${retention.presenceDays === 1 ? "day" : "days"} present — ${retention.daysToNextMilestone} to the ${retention.nextMilestone}-day milestone, at your pace.`,
                  )}
                </p>
              )}
            </div>
          )}

          <div
            style={{
              background: "#FFFFFF", borderRadius: 24,
              padding: "22px 22px 24px",
              boxShadow: "0 10px 30px rgba(61,103,77,.08)",
            }}
          >
            <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", gap: 10, flexWrap: "wrap", marginBottom: 14 }}>
              <h2 style={{ margin: 0, fontSize: 14, fontWeight: 600, color: "#57423D" }}>
                {l("Leitura do seu estado", "Reading of your state")}
              </h2>
              {(moodScore !== null || energyScore !== null) && (
                <span
                  style={{
                    padding: "6px 13px", borderRadius: 999,
                    background: "#D8F0DF", color: "#254F36",
                    fontSize: 13, fontWeight: 700, fontVariantNumeric: "tabular-nums",
                  }}
                >
                  {[
                    moodScore !== null ? `${l("Humor", "Mood")} ${moodScore}` : null,
                    energyScore !== null ? `${l("Energia", "Energy")} ${energyScore}` : null,
                  ].filter(Boolean).join(" · ")}
                </span>
              )}
            </div>

            {guidanceLoading ? (
              <AiLoading english={isEnglish} />
            ) : guidanceError ? (
              <div role="alert">
                <p style={{ margin: "0 0 12px", fontSize: 15, lineHeight: 1.55, color: "#51212B" }}>{guidanceError}</p>
                <button
                  type="button"
                  onClick={handleRetryGuidance}
                  style={{
                    display: "inline-flex", alignItems: "center", gap: 7,
                    padding: "9px 16px", borderRadius: 999,
                    border: "1.5px solid #FDB2BF", background: "#FFD9DE",
                    color: "#51212B", fontSize: 13, fontWeight: 800,
                    fontFamily: "inherit", cursor: "pointer",
                  }}
                >
                  <RotateCcw size={13} aria-hidden="true" />
                  {l("Tentar de novo", "Try again")}
                </button>
              </div>
            ) : (
              <>
                {guidance?.diagnosis && (
                  <p style={{ margin: 0, fontSize: 16, lineHeight: 1.6, color: "#1D1B1A" }}>{humanizeInternalCodes(guidance.diagnosis)}</p>
                )}
                {(guidance?.proofSeals?.length ?? 0) > 0 && (
                  <div aria-label={l("Dados usados nesta leitura", "Data used in this reading")} style={{ display: "flex", flexWrap: "wrap", gap: 8, marginTop: 14 }}>
                    {guidance!.proofSeals!.map((seal) => (
                      <span key={seal} style={{ padding: "6px 12px", borderRadius: 999, background: "#D8F0DF", color: "#254F36", fontSize: 12.5, fontWeight: 700 }}>{humanizeInternalCodes(seal)}</span>
                    ))}
                  </div>
                )}
                {guidance?.stateReport && (
                  <p style={{ margin: "12px 0 0", fontSize: 13.5, lineHeight: 1.55, color: "#57423D" }}>
                    <strong style={{ color: "#3D674D" }}>{l("Frequência", "Frequency")} {String(guidance.stateReport.frequency).replace(".", ",")}/10</strong>
                    {" · "}{guidance.stateReport.combinationLabel}
                    {guidance.stateReport.trend ? ` · ${l("tendência", "trend")} ${guidance.stateReport.trend.frequency >= 0 ? "+" : ""}${String(guidance.stateReport.trend.frequency).replace(".", ",")}` : ""}
                    {" · "}{guidance.stateReport.label}
                  </p>
                )}
                <p style={{ margin: "16px 0 0", fontSize: 15, lineHeight: 1.6, color: "#57423D" }}>
                  <strong style={{ color: "#3D674D" }}>{l("Lembrete gentil: ", "Gentle reminder: ")}</strong>
                  {humanizeInternalCodes(gentleReminder)}
                </p>
                <div style={{ marginTop: 18, padding: "16px", borderRadius: 18, background: "#EFF9F1" }}>
                  <p style={{ margin: "0 0 6px", fontSize: 13, fontWeight: 800, color: "#254F36" }}>{l("Uma coisinha agora", "One small thing now")}</p>
                  <p style={{ margin: "0 0 12px", fontSize: 15, lineHeight: 1.55, color: "#1D1B1A" }}>
                    {humanizeInternalCodes(guidance?.freshAction?.title) || ((moodScore ?? 0) >= 7 && (energyScore ?? 0) >= 7
                      ? l("Use 2 minutos desse estado bom para adiantar algo que você quer manifestar.", "Use 2 minutes of this good state to move forward something you want to manifest.")
                      : l("Respire devagar por 1 minuto e beba um copo de água.", "Breathe slowly for 1 minute and drink a glass of water."))}
                  </p>
                  <button type="button" disabled={freshDone} onClick={() => { tapHaptic(); setFreshDone(true); }} style={{ minHeight: 48, padding: "0 22px", borderRadius: 999, border: 0, background: freshDone ? "#D8F0DF" : "#3D674D", color: freshDone ? "#254F36" : "#FFFFFF", fontSize: 15, fontWeight: 800, fontFamily: "inherit", cursor: freshDone ? "default" : "pointer" }}>
                    {freshDone ? l("Feito ✓", "Done ✓") : l("Fazer agora", "Do it now")}
                  </button>
                </div>
              </>
            )}
          </div>

          <div style={{ display: "grid", gap: 12, marginTop: 26 }}>
            <button
              type="button"
              onClick={() => { tapHaptic(); navigate("/home", { replace: true }); }}
              style={{
                width: "100%", minHeight: 60, borderRadius: 999, border: 0,
                background: "#3D674D", color: "#FFFFFF",
                fontSize: 17, fontWeight: 800, fontFamily: "inherit", cursor: "pointer",
              }}
            >
              {l("Voltar para Hoje", "Back to Today")}
            </button>
            <button
              type="button"
              onClick={() => { tapHaptic(); navigate("/insights"); }}
              style={{
                width: "100%", minHeight: 60, borderRadius: 999,
                border: "1.5px solid #DEC0B9", background: "#FFFFFF",
                color: "#1D1B1A", fontSize: 17, fontWeight: 800,
                fontFamily: "inherit", cursor: "pointer",
              }}
            >
              {l("Ver meus padrões", "See my patterns")}
            </button>
          </div>
        </motion.section>

        {/* Safety protocol takes absolute priority */}
        <SafetyProtocolCard riskSafety={effectiveRiskSafety} surface="checkin_result" />

        {/* Extras abaixo dos CTAs: período, métricas e próximos passos. */}
        <div style={{marginTop:26,background:"#FFFDF9",border:"1px solid #D8E6DC",borderRadius:28,padding:22,boxShadow:"0 8px 24px rgba(61,103,77,.06)",boxSizing:"border-box"}}>
          <h2 style={{ margin: 0, fontSize: 22, lineHeight:1.25, fontWeight: 800, color: "#1D1B1A" }}>
            {l("Próximos passos", "Next steps")}
          </h2>
          <p style={{ margin: "8px 0 0", fontSize: 14, lineHeight: 1.5, color: "#57423D", display: "flex", flexWrap: "wrap", alignItems: "center", gap: "4px 8px" }}>
            <PeriodIcon period={displayPeriod} />
            <span>{displayPeriodLabel}</span>
            {(moodScore !== null || energyScore !== null) && (
              <span aria-hidden="true">·</span>
            )}
            {moodScore !== null && <span>{l("Humor", "Mood")} <strong>{moodScore}/10</strong></span>}
            {moodScore !== null && energyScore !== null && <span aria-hidden="true">·</span>}
            {energyScore !== null && <span>{l("Energia", "Energy")} <strong>{energyScore}/10</strong></span>}
            <span aria-hidden="true">·</span>
            <span>{isEnglish ? positiveZone.labelEn : positiveZone.labelPt}</span>
          </p>
          {avgMeterScore !== null && (
            <div aria-hidden="true" style={{marginTop:14}}>
              <div style={{position:"relative",height:8,borderRadius:999,background:"#D8F0DF",overflow:"visible"}}>
                <motion.div
                  initial={{ width: 0 }}
                  animate={{ width: `${meterPercent}%` }}
                  transition={{ duration: 0.45, ease: [0.22, 1, 0.36, 1] }}
                  style={{height:"100%",borderRadius:999,background:"#3D674D"}}
                />
                <div
                  
                  style={{position:"absolute",left:`${(POSITIVE_ZONE_TARGET/10)*100}%`,top:"50%",width:2,height:16,borderRadius:2,transform:"translate(-50%,-50%)",background:"#254F36"}}
                  title={l("Referência zona positiva (7+)", "Positive zone target (7+)")}
                />
              </div>
              <div style={{position:"relative",marginTop:8,minHeight:18,display:"flex",justifyContent:"space-between",fontSize:12,fontWeight:700,color:"#57423D"}}>
                <span>1</span>
                <span style={{position:"absolute",left:"70%",transform:"translateX(-50%)",whiteSpace:"nowrap",color:"#254F36"}}>{l("Zona 7+", "7+ zone")}</span>
                <span>10</span>
              </div>
            </div>
          )}
        </div>

        {/* Two complementary directional cards (hidden when safety protocol demands pause) */}
        {!safetySuppressed && (
          <div style={{display:"grid",gap:14,marginTop:16}}>
            {/* Card 1: 1 step from user's Objectives */}
            <motion.section
              initial={{ opacity: 0, y: 12 }}
              animate={{ opacity: 1, y: 0 }}
              transition={{ duration: 0.34, delay: 0.06, ease: [0.22, 1, 0.36, 1] }}
              style={resultCard}
            >
              <div style={{display:"flex",flexWrap:"wrap",alignItems:"center",justifyContent:"space-between",gap:10}}>
                <p style={{margin:0,display:"inline-flex",alignItems:"center",gap:7,fontSize:13,fontWeight:800,color:"#254F36"}}>
                  <Compass size={14} strokeWidth={2.2} aria-hidden="true" />
                  <span>{l("Passo dos seus objetivos", "Step from your objectives")}</span>
                </p>
                {hasAlternatives && (
                  <button
                    type="button"
                    onClick={handleCycleStep}
                    style={pillSmall}
                  >
                    <RefreshCw size={12} strokeWidth={2.2} aria-hidden="true" />
                    <span>{l("Trocar passo", "Swap step")}</span>
                  </button>
                )}
              </div>

              <AnimatePresence mode="wait">
                {currentStep ? (
                  <motion.div
                    key={currentStep.actionId}
                    initial={{ opacity: 0, y: 4 }}
                    animate={{ opacity: 1, y: 0 }}
                    exit={{ opacity: 0, y: -4 }}
                    transition={{ duration: 0.18 }}
                    className="cr-step-body"
                  >
                    <p style={{margin:"16px 0 0",fontSize:14,fontWeight:700,color:"#57423D"}}>
                      {humanizeInternalCodes(currentStep.objectiveTitle)} · ~{currentStep.estimatedMinutes} min
                    </p>
                    <h2 style={{margin:"8px 0 0",fontSize:24,lineHeight:1.25,fontWeight:800,color:"#1D1B1A",overflowWrap:"anywhere"}}>{humanizeInternalCodes(currentStep.title)}</h2>
                    {currentStep.reason && (
                      <p style={{margin:"10px 0 0",fontSize:15,lineHeight:1.55,color:"#57423D"}}>{humanizeInternalCodes(currentStep.reason)}</p>
                    )}

                    <div style={{display:"flex",flexWrap:"wrap",gap:10,marginTop:18}}>
                      <button
                        type="button"
                        onClick={() => handleStartObjectiveStep(currentStep)}
                        style={pillPrimary}
                      >
                        <Play size={13} fill="currentColor" strokeWidth={2} aria-hidden="true" />
                        <span>{l("Começar", "Start")}</span>
                      </button>
                      <button
                        type="button"
                        onClick={() => {
                          tapHaptic();
                          navigate("/goals", {
                            state: {
                              openGoalId: currentStep.objectiveId,
                              actionId: currentStep.actionId,
                            },
                          });
                        }}
                        style={pillOutline}
                      >
                        <span>{l("Abrir", "Open")}</span>
                        <ArrowRight size={13} strokeWidth={2.2} aria-hidden="true" />
                      </button>
                    </div>
                  </motion.div>
                ) : guidanceLoading ? (
                  <div style={{display:"grid",gap:10,marginTop:16}}>
                    <div style={{height:14,width:"38%",borderRadius:999,background:"#EFF9F1"}} />
                    <div style={{height:14,width:"76%",borderRadius:999,background:"#EFF9F1"}} />
                  </div>
                ) : (
                  <div style={{display:"grid",gap:12,marginTop:14}}>
                    <p style={{margin:0,fontSize:15,lineHeight:1.55,color:"#57423D"}}>
                      {completedStepIds.length > 0
                        ? l("Passo concluído. Tudo em dia por aqui.", "Step completed. All caught up here.")
                        : l("Nenhum passo pendente nos seus objetivos ainda.", "No pending steps in your objectives yet.")}
                    </p>
                    <button
                      type="button"
                      onClick={() => {
                        tapHaptic();
                        navigate("/goals");
                      }}
                      style={pillSoft}
                    >
                      <Plus size={13} strokeWidth={2.2} aria-hidden="true" />
                      <span>{l("Despejar em Objetivos", "Add to Objectives")}</span>
                    </button>
                  </div>
                )}
              </AnimatePresence>
            </motion.section>

            {/* Card 2: 1 fresh energy & presence action */}
            {guidanceLoading ? (
              <section style={resultCard} aria-busy="true">
                <div style={{display:"grid",gap:10}}>
                  <div style={{height:14,width:"44%",borderRadius:999,background:"#EFF9F1"}} />
                  <div style={{height:14,width:"68%",borderRadius:999,background:"#EFF9F1"}} />
                  <div style={{height:14,width:"84%",borderRadius:999,background:"#EFF9F1"}} />
                </div>
              </section>
            ) : guidance?.freshAction ? (
              <motion.section
                initial={{ opacity: 0, y: 12 }}
                animate={{ opacity: 1, y: 0 }}
                transition={{ duration: 0.34, delay: 0.12, ease: [0.22, 1, 0.36, 1] }}
                style={resultCard}
              >
                <div style={{display:"flex",flexWrap:"wrap",alignItems:"center",justifyContent:"space-between",gap:10}}>
                  <p style={{margin:0,display:"inline-flex",alignItems:"center",gap:7,fontSize:13,fontWeight:800,color:"#254F36"}}>
                    <Sparkles
                      size={14}
                      strokeWidth={2.2}
                      style={{ color: "var(--phase-accent-text)" }}
                      aria-hidden="true"
                    />
                    <span>{l("Ação de energia e presença", "Energy and presence action")}</span>
                  </p>
                  <span style={{fontSize:13,fontWeight:700,color:"#57423D",whiteSpace:"nowrap"}}>
                    {focusTagLabel(guidance.freshAction.focusTag, l)} · ~{guidance.freshAction.estimatedMinutes} min
                  </span>
                </div>

                <div className="cr-step-body">
                  <h2 style={{margin:"8px 0 0",fontSize:24,lineHeight:1.25,fontWeight:800,color:"#1D1B1A",overflowWrap:"anywhere"}}>{humanizeInternalCodes(guidance.freshAction.title)}</h2>
                  <p style={{margin:"10px 0 0",fontSize:15,lineHeight:1.55,color:"#57423D"}}>{humanizeInternalCodes(guidance.freshAction.why)}</p>

                  <div style={{display:"flex",flexWrap:"wrap",gap:10,marginTop:18}}>
                    {freshDone ? (
                      <span style={pillSoft}>
                        <Check size={14} strokeWidth={2.5} aria-hidden="true" />
                        <span>{l("Feito agora", "Done now")}</span>
                      </span>
                    ) : (
                      <button
                        type="button"
                        onClick={handleStartFreshAction}
                        style={pillSoft}
                      >
                        <Play size={13} fill="currentColor" strokeWidth={2} aria-hidden="true" />
                        <span>{l("Começar", "Start")}</span>
                      </button>
                    )}

                    {guidance.freshAction.canSaveAsObjective && (
                      freshSavedGoalId ? (
                        <button
                          type="button"
                          onClick={() => {
                            tapHaptic();
                            navigate("/goals", {
                              state: freshSavedGoalId !== "saved" ? { openGoalId: freshSavedGoalId } : undefined,
                            });
                          }}
                          style={pillSoft}
                        >
                          <Check size={13} strokeWidth={2.4} aria-hidden="true" />
                          <span>{l("Salvo · Abrir", "Saved · Open")}</span>
                        </button>
                      ) : (
                        <button
                          type="button"
                          disabled={savingFresh}
                          onClick={() => void handleSaveFreshAsObjective()}
                          style={pillOutline}
                        >
                          <Plus size={13} strokeWidth={2.2} aria-hidden="true" />
                          <span>
                            {savingFresh
                              ? l("Salvando…", "Saving…")
                              : l("Salvar nos Objetivos", "Save to Objectives")}
                          </span>
                        </button>
                      )
                    )}
                  </div>
                </div>
              </motion.section>
            ) : null}
          </div>
        )}

        {/* Extra: registrar no diário continua a um toque, abaixo de tudo. */}
        <motion.div
          initial={{ opacity: 0, y: 8 }}
          animate={{ opacity: 1, y: 0 }}
          transition={{ duration: 0.3, delay: 0.16 }}
          style={{marginTop:16}}
        >
          <button
            type="button"
            onClick={() => {
              tapHaptic();
              prepareJournalFromMood();
              navigate("/journal", { state: { contextLabel: "check-in" } });
            }}
            style={{...pillOutline,width:"100%",minHeight:56}}
          >
            <BookOpen size={14} strokeWidth={2.1} aria-hidden="true" />
            <span>{l("Registrar no Diário", "Write in Journal")}</span>
          </button>
        </motion.div>
      </div>

      <TaskFlowRunModal
        task={activeModal?.task ?? null}
        onClose={() => setActiveModal(null)}
        onComplete={() => handleCompleteModal()}
      />
    </div>
  );
}
