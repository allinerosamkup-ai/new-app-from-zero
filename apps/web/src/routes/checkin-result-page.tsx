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
} from "lucide-react";
import { useAuraStore } from "../features/aura/store";
import { computeMoodCycle } from "../utils/mood-cycle-engine";
import { useLocalizedCopy } from "../i18n";
import { AiriaMascot } from "../components/airia/AiriaMascot";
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

  const requestKey = `${getLocalDateKey()}|${currentSlot ?? ""}|${moodScore ?? ""}|${energyScore ?? ""}|${retryNonce}`;

  const loadGuidance = useCallback(async (signal?: AbortSignal) => {
    setGuidanceLoading(true);
    setGuidanceError(null);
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

      const data = (await Promise.race([api.post("/checkin/guidance", payload), new Promise((_, reject) => setTimeout(() => reject(new Error("guidance timeout")), 12000))])) as CheckinGuidanceResponse;
      if (signal?.aborted) return;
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
      const inZone = ((moodScore ?? 5) + (energyScore ?? 5)) / 2 >= 7; setGuidance({ period: computedPeriod, periodLabel: getDayPeriodLabel(computedPeriod, isEnglish), headline: inZone ? "Você está na zona positiva" : "Seu estado pede um passo gentil", diagnosis: inZone ? "Humor " + (moodScore ?? 5) + "/10 e energia " + (energyScore ?? 5) + "/10: média na zona positiva. Aproveite esse estado para avançar no que importa, sem se sobrecarregar." : "Humor " + (moodScore ?? 5) + "/10 e energia " + (energyScore ?? 5) + "/10: abaixo da zona positiva (7). Um passo pequeno e concreto agora vale mais que esperar o momento perfeito.", positiveZone: { target: 7, inZone, moodScore: moodScore ?? 5, energyScore: energyScore ?? 5, note: inZone ? "Média na zona positiva." : "Média abaixo da zona positiva (7)." }, objectiveStep: null, freshAction: null, alternatives: [] } as CheckinGuidanceResponse); setGuidanceError(null);
    } finally {
      if (!signal?.aborted) setGuidanceLoading(false);
    }
  }, [computedPeriod, currentNote, currentSlot, cyclePhase, energyScore, isEnglish, l, moodScore]);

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
          ? l("Bom momento para aproveitar o ritmo", "Good moment to ride this pace")
          : l("Check-in registrado", "Check-in recorded"));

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
        {/* Top period cue + compact mascot + dynamic diagnosis */}
        <motion.section
          initial={{ opacity: 0, y: 12 }}
          animate={{ opacity: 1, y: 0 }}
          transition={{ duration: 0.32, ease: [0.22, 1, 0.36, 1] }}
          className="cr-card cr-card--hero"
        >
          <div className="cr-hero-head">
            <div className="cr-mascot-tile">
              <AiriaMascot phase={moodPhase} motion="understand" size={48} decorative />
            </div>

            <div className="cr-hero-copy">
              <p className="cr-period-cue">
                <PeriodIcon period={displayPeriod} />
                <span>{displayPeriodLabel}</span>
              </p>
              <h1 className="cr-headline">{headline}</h1>
            </div>
          </div>

          {/* Unboxed telemetry row with middle-dot separators */}
          <div className="cr-metrics-row">
            {moodScore !== null && (
              <span>
                {l("Humor", "Mood")} <strong>{moodScore}/10</strong>
              </span>
            )}
            {moodScore !== null && energyScore !== null && (
              <span aria-hidden="true" className="cr-metrics-dot">·</span>
            )}
            {energyScore !== null && (
              <span>
                {l("Energia", "Energy")} <strong>{energyScore}/10</strong>
              </span>
            )}
            {(moodScore !== null || energyScore !== null) && (
              <span aria-hidden="true" className="cr-metrics-dot">·</span>
            )}
            <span
              className={
                positiveZone.inPositiveZone
                  ? "cr-zone-label cr-zone-label--positive"
                  : "cr-zone-label"
              }
            >
              {isEnglish ? positiveZone.labelEn : positiveZone.labelPt}
            </span>
          </div>

          {/* Subtle progress bar with 7+ positive-zone target marker */}
          {avgMeterScore !== null && (
            <div className="cr-meter">
              <div className="cr-meter-track">
                <motion.div
                  initial={{ width: 0 }}
                  animate={{ width: `${meterPercent}%` }}
                  transition={{ duration: 0.45, ease: [0.22, 1, 0.36, 1] }}
                  className="cr-meter-fill"
                />
                <div
                  className="cr-meter-marker"
                  style={{ left: `${(POSITIVE_ZONE_TARGET / 10) * 100}%` }}
                  title={l("Referência zona positiva (7+)", "Positive zone target (7+)")}
                />
              </div>
              <div className="cr-meter-scale">
                <span>1</span>
                <span className="cr-meter-target-label">
                  {l("Zona 7+", "7+ zone")}
                </span>
                <span>10</span>
              </div>
            </div>
          )}

          {/* Diagnosis body / shimmer / honest error */}
          <div className="cr-diagnosis">
            {guidanceLoading ? (
              <div
                className="cr-shimmer-stack"
                aria-busy="true"
                aria-label={l("Carregando diagnóstico", "Loading diagnosis")}
              >
                <div className="cr-shimmer-line" style={{ width: "92%" }} />
                <div className="cr-shimmer-line" style={{ width: "78%" }} />
                <div className="cr-shimmer-line cr-shimmer-line--sm" style={{ width: "54%" }} />
              </div>
            ) : guidanceError ? (
              <div role="alert" className="cr-error-row">
                <p className="cr-error-copy">{guidanceError}</p>
                <button
                  type="button"
                  onClick={handleRetryGuidance}
                  className="cr-btn cr-btn--outline cr-btn--sm"
                >
                  <RotateCcw size={13} aria-hidden="true" />
                  <span>{l("Tentar de novo", "Try again")}</span>
                </button>
              </div>
            ) : (
              <div className="cr-diagnosis-text">
                {guidance?.diagnosis && (
                  <p className="cr-diagnosis-main">{guidance.diagnosis}</p>
                )}
                {guidance?.positiveZone?.note && (
                  <p className="cr-diagnosis-note">{guidance.positiveZone.note}</p>
                )}
              </div>
            )}
          </div>
        </motion.section>

        {/* Safety protocol takes absolute priority */}
        <SafetyProtocolCard riskSafety={effectiveRiskSafety} surface="checkin_result" />

        {/* Two complementary directional cards (hidden when safety protocol demands pause) */}
        {!safetySuppressed && (
          <div className="cr-cards-stack">
            {/* Card 1: 1 step from user's Objectives */}
            <motion.section
              initial={{ opacity: 0, y: 12 }}
              animate={{ opacity: 1, y: 0 }}
              transition={{ duration: 0.34, delay: 0.06, ease: [0.22, 1, 0.36, 1] }}
              className="cr-card cr-card--step"
            >
              <div className="cr-card-header">
                <p className="cr-kicker">
                  <Compass size={14} strokeWidth={2.2} aria-hidden="true" />
                  <span>{l("Passo dos seus objetivos", "Step from your objectives")}</span>
                </p>
                {hasAlternatives && (
                  <button
                    type="button"
                    onClick={handleCycleStep}
                    className="cr-swap-btn"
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
                    <p className="cr-step-meta">
                      {currentStep.objectiveTitle} · ~{currentStep.estimatedMinutes} min
                    </p>
                    <h2 className="cr-step-title">{currentStep.title}</h2>
                    {currentStep.reason && (
                      <p className="cr-step-reason">{currentStep.reason}</p>
                    )}

                    <div className="cr-actions-row">
                      <button
                        type="button"
                        onClick={() => handleStartObjectiveStep(currentStep)}
                        className="cr-btn cr-btn--primary"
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
                        className="cr-btn cr-btn--outline"
                      >
                        <span>{l("Abrir", "Open")}</span>
                        <ArrowRight size={13} strokeWidth={2.2} aria-hidden="true" />
                      </button>
                    </div>
                  </motion.div>
                ) : guidanceLoading ? (
                  <div className="cr-step-body cr-shimmer-stack">
                    <div className="cr-shimmer-line cr-shimmer-line--sm" style={{ width: "38%" }} />
                    <div className="cr-shimmer-line cr-shimmer-line--lg" style={{ width: "76%" }} />
                  </div>
                ) : (
                  <div className="cr-empty-row">
                    <p className="cr-empty-copy">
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
                      className="cr-btn cr-btn--soft cr-btn--sm"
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
              <section className="cr-card cr-card--fresh" aria-busy="true">
                <div className="cr-shimmer-stack">
                  <div className="cr-shimmer-line cr-shimmer-line--sm" style={{ width: "44%" }} />
                  <div className="cr-shimmer-line cr-shimmer-line--lg" style={{ width: "68%" }} />
                  <div className="cr-shimmer-line" style={{ width: "84%" }} />
                </div>
              </section>
            ) : guidance?.freshAction ? (
              <motion.section
                initial={{ opacity: 0, y: 12 }}
                animate={{ opacity: 1, y: 0 }}
                transition={{ duration: 0.34, delay: 0.12, ease: [0.22, 1, 0.36, 1] }}
                className="cr-card cr-card--fresh"
              >
                <div className="cr-card-header">
                  <p className="cr-kicker cr-kicker--muted">
                    <Sparkles
                      size={14}
                      strokeWidth={2.2}
                      style={{ color: "var(--phase-accent-text)" }}
                      aria-hidden="true"
                    />
                    <span>{l("Ação de energia e presença", "Energy and presence action")}</span>
                  </p>
                  <span className="cr-kicker-meta">
                    {focusTagLabel(guidance.freshAction.focusTag, l)} · ~{guidance.freshAction.estimatedMinutes} min
                  </span>
                </div>

                <div className="cr-step-body">
                  <h2 className="cr-step-title">{guidance.freshAction.title}</h2>
                  <p className="cr-step-reason">{guidance.freshAction.why}</p>

                  <div className="cr-actions-row">
                    {freshDone ? (
                      <span className="cr-done-tag">
                        <Check size={14} strokeWidth={2.5} aria-hidden="true" />
                        <span>{l("Feito agora", "Done now")}</span>
                      </span>
                    ) : (
                      <button
                        type="button"
                        onClick={handleStartFreshAction}
                        className="cr-btn cr-btn--soft"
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
                          className="cr-btn cr-btn--soft"
                        >
                          <Check size={13} strokeWidth={2.4} aria-hidden="true" />
                          <span>{l("Salvo · Abrir", "Saved · Open")}</span>
                        </button>
                      ) : (
                        <button
                          type="button"
                          disabled={savingFresh}
                          onClick={() => void handleSaveFreshAsObjective()}
                          className="cr-btn cr-btn--outline"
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

        {/* Compact footer row */}
        <motion.div
          initial={{ opacity: 0, y: 8 }}
          animate={{ opacity: 1, y: 0 }}
          transition={{ duration: 0.3, delay: 0.16 }}
          className="cr-footer"
        >
          <button
            type="button"
            onClick={() => {
              tapHaptic();
              prepareJournalFromMood();
              navigate("/journal", { state: { contextLabel: "check-in" } });
            }}
            className="cr-btn cr-btn--outline cr-btn--lg"
          >
            <BookOpen size={14} strokeWidth={2.1} aria-hidden="true" />
            <span>{l("Registrar no Diário", "Write in Journal")}</span>
          </button>

          <button
            type="button"
            onClick={() => {
              tapHaptic();
              navigate("/home", { replace: true });
            }}
            className="cr-btn cr-btn--primary cr-btn--lg"
          >
            <span>{l("Ir para o início", "Go to home")}</span>
            <ArrowRight size={14} strokeWidth={2.2} aria-hidden="true" />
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
