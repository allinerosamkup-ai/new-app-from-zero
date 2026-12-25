import { useEffect, useMemo, useRef, useState } from "react";
import { useLocation } from "react-router-dom";
import { AnimatePresence, motion } from "framer-motion";
import {
  CalendarClock,
  Check,
  CheckCircle2,
  ChevronDown,
  ChevronRight,
  Compass,
  Feather,
  GitBranchPlus,
  MoreHorizontal,
  PauseCircle,
  Pencil,
  Play,
  PlayCircle,
  Plus,
  Sparkles,
  StickyNote,
  Target,
  Trash2,
  Wand2,
  X,
  Zap,
} from "lucide-react";

import { useToast } from "../../components/Toast";
import { AiriaMascot } from "../../components/airia/AiriaMascot";
import { resolveLiveVisualPhase } from "../../utils/mood-phase-theme";
import { TaskFlowRunModal, type ActiveFocusTask } from "../../components/airia/TaskFlowRunModal";
import { useAuraStore } from "../../features/aura/store";
import type { Goal, SubGoal } from "../../features/aura/types";
import { useLocalizedCopy } from "../../i18n";
import { api } from "../../lib/api";
import {
  computePositiveZoneStatus,
  getLatestCheckin,
  rankGoalsForEnergy,
} from "../../lib/airia-interlink";
import { trackProductEvent } from "../../lib/track";
import { successHaptic, tapHaptic } from "../../utils/haptics";
import { GoalRecoveryNotice, recoverGoalActionsOnce } from "./goal-recovery";
import {
  buildTaskTree,
  computeRemainingMinutes,
  countGoalProgress,
  effortToMinutes,
  formatDurationShort,
  inspectLegacyGoal,
  isAiBrokenDown,
  isChoiceAction,
  isGoalCompleted,
  partitionGoalsByStatus,
  pickActiveGoal,
  pickEnergyMatchedAction,
  previewToSubgoals,
  previewToWriteSubgoals,
  readComposerMode,
  readWideLayout,
  resolveNotes,
  splitTreeByCompletion,
  type ComposerMode,
  type GoalStatusFilter,
  type MappedPreviewSubgoal,
  type PreviewTask,
  type TreeNode,
} from "./helpers";
import { ObjectivesModal } from "./objectives-modal";
import "./objectives-workspace.css";

export function GoalsPage() {
  return <ObjectivesWorkspacePage />;
}

type BreakdownResponse = {
  suggestedTitle: string;
  resultDefinition: string | null;
  currentReality: string | null;
  question: string | null;
  milestones: Array<{ id: string; title: string; order: number; doneWhen: string }>;
  tasks: PreviewTask[];
  suggestedSubgoals: MappedPreviewSubgoal[];
  conflicts?: Array<{ task: string; reason: string }>;
};

type BreakdownContext = {
  title: string;
  note?: string;
  objectiveId?: string;
  parentGoalTitle?: string;
  mode: "create" | "replace" | "expand";
  completedActions?: string[];
};

type ResolvedChoicePreview = {
  id: string;
  title: string;
  doneWhen: string;
  options: string[];
  chosenOption: string;
};

type RescheduleResponse = {
  moves: Array<{ actionId: string; title: string; from: string | null; to: string; objectiveId: string | null }>;
  conflicts: Array<{ actionId: string; reason: string }>;
};

const RING_RADIUS = 23;
const RING_CIRCUMFERENCE = 2 * Math.PI * RING_RADIUS;

function formatShortDate(raw?: string | null): string | null {
  if (!raw) return null;
  const iso = raw.slice(0, 10);
  const parts = iso.split("-");
  if (parts.length !== 3) return raw;
  const date = new Date(Number(parts[0]), Number(parts[1]) - 1, Number(parts[2]));
  if (Number.isNaN(date.getTime())) return raw;
  return date.toLocaleDateString("pt-BR", { day: "2-digit", month: "short" }).replace(".", "");
}

// Chip Stitch de fração: unidade pelo sentido do objetivo (dormir -> noites,
// semana -> semanas, resto -> dias), contando passos feitos/total.
function goalFractionUnit(goal: Goal, l: ReturnType<typeof useLocalizedCopy>): string {
  const text = `${goal.title} ${goal.description ?? ""} ${goal.resultDefinition ?? ""}`.toLowerCase();
  if (/(dormir|sono|noite|sleep|night)/.test(text)) return l("noites", "nights");
  if (/(semana|week)/.test(text)) return l("semanas", "weeks");
  return l("dias", "days");
}

function formatCompactEffort(minutes: number): string {
  if (minutes >= 60) {
    const h = Math.floor(minutes / 60);
    const m = minutes % 60;
    return m === 0 ? `${h}h` : `${h}h${m}`;
  }
  return `${minutes}m`;
}

function ProgressRing({ pct }: { pct: number }) {
  const clamped = Math.max(0, Math.min(100, Math.round(pct)));
  const offset = RING_CIRCUMFERENCE * (1 - clamped / 100);
  return (
    <div className="ow-ring" aria-label={`${clamped}%`}>
      <svg viewBox="0 0 56 56" role="img" aria-hidden="true">
        <circle className="ow-ring__track" cx="28" cy="28" r={RING_RADIUS} />
        <circle
          className="ow-ring__fill"
          cx="28"
          cy="28"
          r={RING_RADIUS}
          strokeDasharray={RING_CIRCUMFERENCE}
          strokeDashoffset={offset}
        />
      </svg>
      <span className="ow-ring__label">{clamped}%</span>
    </div>
  );
}

export function ObjectivesWorkspacePage() {
  const l = useLocalizedCopy();
  const location = useLocation();
  const { showError, showSuccess } = useToast();
  const {
    state,
    refreshObjectives,
    toggleSubGoal,
    updateSubGoalTitle,
    updateGoal,
    removeGoal,
    recoverGoalActions,
  } = useAuraStore();

  const opened = useMemo(() => readComposerMode(location.state), [location.state]);
  const goals = state.goals;

  const partitioned = useMemo(() => partitionGoalsByStatus(goals), [goals]);
  const [statusFilter, setStatusFilter] = useState<GoalStatusFilter>("active");
  const visibleGoals = partitioned[statusFilter];

  const [selectedId, setSelectedId] = useState<string | number | null>(opened.openGoalId);
  const [wide, setWide] = useState(() =>
    typeof window === "undefined" ? false : readWideLayout(window.matchMedia("(min-width: 900px)")),
  );
  const [mobileTab, setMobileTab] = useState<"steps" | "notes">("steps");
  const [mobileDetailOpen, setMobileDetailOpen] = useState(false);

  const [menuOpen, setMenuOpen] = useState(false);
  const [confirmDeleteGoal, setConfirmDeleteGoal] = useState(false);
  const [confirmDeleteActionId, setConfirmDeleteActionId] = useState<string | null>(null);
  const menuRef = useRef<HTMLDivElement>(null);

  const [editingGoalTitle, setEditingGoalTitle] = useState(false);
  const [goalTitleDraft, setGoalTitleDraft] = useState("");

  const [editingActionId, setEditingActionId] = useState<string | null>(null);
  const [actionTitleDraft, setActionTitleDraft] = useState("");

  const [completedOpen, setCompletedOpen] = useState(false);

  const [quickDump, setQuickDump] = useState("");
  const [composer, setComposer] = useState<ComposerMode>(opened.mode);
  const [draft, setDraft] = useState(opened.noteDraft);
  const [manualStepDraft, setManualStepDraft] = useState("");
  const [manualDoneWhenDraft, setManualDoneWhenDraft] = useState("");
  const [deadline, setDeadline] = useState("");

  const [preview, setPreview] = useState<BreakdownResponse | null>(null);
  const [previewContext, setPreviewContext] = useState<BreakdownContext | null>(null);
  const [clarificationDraft, setClarificationDraft] = useState("");
  const [previewChoices, setPreviewChoices] = useState<Record<string, string>>({});
  const [resolvedChoice, setResolvedChoice] = useState<ResolvedChoicePreview | null>(null);
  const [customChoiceTarget, setCustomChoiceTarget] = useState<string | null>(null);
  const [customChoiceDraft, setCustomChoiceDraft] = useState("");
  const [dismissedLegacyIds, setDismissedLegacyIds] = useState<Set<string>>(() => new Set());
  const [excludedTaskIds, setExcludedTaskIds] = useState<Set<string>>(() => new Set());
  const [reschedule, setReschedule] = useState<RescheduleResponse | null>(null);

  const [busy, setBusy] = useState<string | null>(null);
  const [selectedActionId, setSelectedActionId] = useState<string | null>(null);
  const [noteDraft, setNoteDraft] = useState("");
  const [newStepTitle, setNewStepTitle] = useState("");
  const [newSubStepTitle, setNewSubStepTitle] = useState("");
  const [previewIntent, setPreviewIntent] = useState<"create" | "replace" | "expand">("create");
  const [previewError, setPreviewError] = useState<string | null>(null);
  const [recoveryError, setRecoveryError] = useState<string | null>(null);
  const [activeFocusTask, setActiveFocusTask] = useState<(ActiveFocusTask & { goalId: string | number }) | null>(null);

  const recoveryGuard = useRef<{ status: "idle" | "inFlight" | "completed" }>({ status: "idle" });
  const openedRef = useRef(false);
  const autoBreakdownRef = useRef<string | null>(null);

  // If navigated with a specific openGoalId in paused/completed bucket, sync tab once.
  useEffect(() => {
    if (opened.openGoalId == null) return;
    const target = goals.find((g) => String(g.id) === String(opened.openGoalId));
    if (!target) return;
    if (isGoalCompleted(target)) setStatusFilter("completed");
    else if (target.pausedAt) setStatusFilter("paused");
    else setStatusFilter("active");
    setSelectedId(target.id);
  }, [opened.openGoalId, goals]);

  const selected = useMemo(
    () => pickActiveGoal(visibleGoals, selectedId, opened.openGoalId),
    [visibleGoals, selectedId, opened.openGoalId],
  );

  const tree = useMemo(() => (selected ? buildTaskTree(selected) : []), [selected]);
  const splitTree = useMemo(() => splitTreeByCompletion(tree), [tree]);
  const notes = useMemo(() => (selected ? resolveNotes(selected) : []), [selected]);
  const progress = useMemo(() => (selected ? countGoalProgress(selected) : null), [selected]);
  const remainingMinutes = useMemo(() => (selected ? computeRemainingMinutes(selected) : 0), [selected]);
  const selectedLegacy = useMemo(() => (selected ? inspectLegacyGoal(selected) : null), [selected]);

  const latestCheckin = useMemo(() => getLatestCheckin(state.checkinHistory), [state.checkinHistory]);
  const currentPhase = latestCheckin?.stateLabel ?? state.mood ?? null;
  const currentEnergy = typeof latestCheckin?.energia === "number" ? latestCheckin.energia : state.energia;
  const currentMood = typeof latestCheckin?.humor === "number" ? latestCheckin.humor : null;
  const positiveZone = useMemo(
    () => computePositiveZoneStatus(currentMood, typeof currentEnergy === "number" ? currentEnergy : null),
    [currentMood, currentEnergy],
  );
  const rankedGoals = useMemo(
    () =>
      rankGoalsForEnergy(
        partitioned.active,
        typeof currentEnergy === "number" ? currentEnergy : null,
        currentMood,
      ),
    [partitioned.active, currentEnergy, currentMood],
  );
  const fitByGoalId = useMemo(
    () => new Map(rankedGoals.map((entry) => [String(entry.goal.id), entry])),
    [rankedGoals],
  );
  const topRankedGoal = rankedGoals[0] ?? null;
  const waitGoalsCount = useMemo(
    () => rankedGoals.filter((entry) => entry.fit === "wait").length,
    [rankedGoals],
  );

  // Trigger instant AI breakdown when navigated from Journal or Aura 1-tap cards
  useEffect(() => {
    const navState = location.state as {
      autoBreakdownTitle?: unknown;
      autoBreakdownNote?: unknown;
      actionId?: unknown;
    } | null;
    if (typeof navState?.actionId === "string" && navState.actionId) {
      setSelectedActionId(navState.actionId);
    }
    const incomingTitle =
      typeof navState?.autoBreakdownTitle === "string" ? navState.autoBreakdownTitle.trim() : "";
    if (incomingTitle.length < 2) return;
    const key = `${location.key}:${incomingTitle}`;
    if (autoBreakdownRef.current === key) return;
    autoBreakdownRef.current = key;
    const incomingNote =
      typeof navState?.autoBreakdownNote === "string" ? navState.autoBreakdownNote.trim() : undefined;
    setDraft(incomingTitle);
    setQuickDump("");
    void runBreakdown(incomingTitle, { note: incomingNote, intent: "create" });
  }, [location.key, location.state]); // eslint-disable-line react-hooks/exhaustive-deps

  async function handleQuickSaveOnly(rawTitle: string) {
    const title = rawTitle.trim();
    if (title.length < 2) return;
    setBusy("quick-save");
    try {
      const created = (await api.post("/objectives", {
        title,
        locale: navigator.language || "pt-BR",
        subgoals: [],
      })) as { id: string | number };
      await refreshObjectives();
      setStatusFilter("active");
      setSelectedId(created.id);
      setQuickDump("");
      tapHaptic();
      trackProductEvent("goal.created.v1", "goals", {
        goalId: String(created.id),
        creationMode: "quick_dump",
        hasDeadline: false,
      });
      showSuccess(l("Salvo em Objetivos.", "Saved to Goals."));
    } catch (error) {
      showError(
        error instanceof Error
          ? error.message
          : l("Não foi possível salvar agora.", "Could not save right now."),
      );
    } finally {
      setBusy(null);
    }
  }

  const energyMatch = useMemo(() => {
    if (!selected || selected.pausedAt || isGoalCompleted(selected)) return null;
    return pickEnergyMatchedAction(selected, currentEnergy);
  }, [selected, currentEnergy]);

  const selectedAction = useMemo(
    () => selected?.subtasks.find((action) => String(action.id) === selectedActionId) ?? null,
    [selected, selectedActionId],
  );

  useEffect(() => {
    const media = window.matchMedia("(min-width: 900px)");
    const sync = () => setWide(readWideLayout(media));
    sync();
    media.addEventListener("change", sync);
    return () => media.removeEventListener("change", sync);
  }, []);

  useEffect(() => {
    if (openedRef.current) return;
    openedRef.current = true;
    trackProductEvent("goals.opened.v1", "goals", { activeGoalsCount: partitioned.active.length });
  }, [partitioned.active.length]);

  useEffect(() => {
    if (selected) {
      setSelectedId(selected.id);
    }
  }, [selected]);

  // Reset transient inline editors when switching goals
  useEffect(() => {
    setEditingGoalTitle(false);
    setEditingActionId(null);
    setConfirmDeleteActionId(null);
    setConfirmDeleteGoal(false);
    setSelectedActionId(null);
    setMobileDetailOpen(false);
    setCompletedOpen(Boolean(selected && isGoalCompleted(selected)));
  }, [selected?.id]); // eslint-disable-line react-hooks/exhaustive-deps

  // Close overflow menu on outside click or Escape
  useEffect(() => {
    if (!menuOpen) return;
    const onPointerDown = (event: PointerEvent) => {
      if (menuRef.current && event.target instanceof Node && !menuRef.current.contains(event.target)) {
        setMenuOpen(false);
        setConfirmDeleteGoal(false);
      }
    };
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape") {
        setMenuOpen(false);
        setConfirmDeleteGoal(false);
      }
    };
    document.addEventListener("pointerdown", onPointerDown);
    document.addEventListener("keydown", onKeyDown);
    return () => {
      document.removeEventListener("pointerdown", onPointerDown);
      document.removeEventListener("keydown", onKeyDown);
    };
  }, [menuOpen]);

  useEffect(() => {
    const timer = window.setTimeout(() => {
      void recoverGoalActionsOnce(recoveryGuard.current, async () => {
        try {
          await recoverGoalActions();
        } catch (error) {
          setRecoveryError(
            error instanceof Error
              ? error.message
              : l("Não deu para atualizar os passos agora.", "Could not update the steps right now."),
          );
          throw error;
        }
      }).catch(() => {});
    }, 800);
    return () => window.clearTimeout(timer);
  }, [l, recoverGoalActions]);

  function openComposer(mode: ComposerMode, initialDraft = "") {
    setMenuOpen(false);
    setConfirmDeleteGoal(false);
    setComposer(mode);
    setDraft(initialDraft);
    setManualStepDraft("");
    setManualDoneWhenDraft("");
    setDeadline("");
    setPreviewError(null);
  }

  function closePreview() {
    setPreview(null);
    setPreviewContext(null);
    setClarificationDraft("");
    setPreviewChoices({});
    setResolvedChoice(null);
    setCustomChoiceTarget(null);
    setCustomChoiceDraft("");
    setExcludedTaskIds(new Set());
    setPreviewError(null);
  }

  function getCombinedGoalNote(goal: Goal): string | undefined {
    const goalNotes = resolveNotes(goal)
      .map((entry) => entry.content.trim())
      .filter(Boolean);
    if (goalNotes.length === 0) return undefined;
    return goalNotes.slice(0, 4).join("\n").slice(0, 2000);
  }

  function getSelectedPreviewSubgoals(source: BreakdownResponse): MappedPreviewSubgoal[] {
    const base = previewToSubgoals(source.tasks, previewChoices);
    const filtered = base.filter((item) => !excludedTaskIds.has(item.id));
    const alreadySavedDone =
      previewIntent === "replace" &&
      Boolean(resolvedChoice) &&
      Boolean(selected?.subtasks.some((item) => item.done && String(item.id) === resolvedChoice!.id));
    if (resolvedChoice && (previewIntent === "create" || (previewIntent === "replace" && !alreadySavedDone))) {
      const choiceItem: MappedPreviewSubgoal = {
        id: resolvedChoice.id,
        title: resolvedChoice.title,
        done: true,
        milestoneId: source.milestones[0]?.id ?? null,
        parentId: null,
        doneWhen: resolvedChoice.doneWhen || resolvedChoice.title,
        effortSize: "small",
        aiGenerated: true,
        basedOn: "stated",
        stepKind: "choice",
        options: resolvedChoice.options,
        chosenOption: resolvedChoice.chosenOption,
        order: 0,
      };
      return [choiceItem, ...filtered.map((item, idx) => ({ ...item, order: idx + 1 }))];
    }
    return filtered;
  }

  async function handleToggleStep(goal: Goal, actionId: string, currentlyDone: boolean) {
    if (!currentlyDone) {
      const openLeft = goal.subtasks.filter((s) => !s.done && String(s.id) !== actionId).length;
      if (openLeft === 0 && goal.subtasks.length > 0) {
        successHaptic();
      } else {
        tapHaptic();
      }
    } else {
      tapHaptic();
    }

    try {
      await toggleSubGoal(goal.id, actionId);
      if (!currentlyDone) {
        const remaining = goal.subtasks.filter((s) => !s.done && String(s.id) !== actionId).length;
        if (remaining === 0 && goal.subtasks.length > 0) {
          showSuccess(l("Objetivo concluído!", "Goal completed!"));
        }
      }
    } catch (error) {
      showError(
        error instanceof Error
          ? error.message
          : l("Não foi possível atualizar o passo.", "Could not update the step."),
      );
    }
  }

  function startEditingAction(actionId: string, currentTitle: string) {
    setEditingActionId(actionId);
    setActionTitleDraft(currentTitle);
  }

  async function commitActionTitle(goal: Goal, actionId: string, originalTitle: string) {
    const clean = actionTitleDraft.trim();
    setEditingActionId(null);
    if (!clean || clean === originalTitle) return;
    try {
      await updateSubGoalTitle(goal.id, actionId, clean);
    } catch (error) {
      showError(
        error instanceof Error
          ? error.message
          : l("Não foi possível renomear o passo.", "Could not rename the step."),
      );
    }
  }

  function startEditingGoalTitle(goal: Goal) {
    setMenuOpen(false);
    setGoalTitleDraft(goal.title);
    setEditingGoalTitle(true);
  }

  async function commitGoalTitle(goal: Goal) {
    const clean = goalTitleDraft.trim();
    setEditingGoalTitle(false);
    if (!clean || clean === goal.title) return;
    try {
      await updateGoal(goal.id, { title: clean });
      showSuccess(l("Título atualizado.", "Title updated."));
    } catch (error) {
      showError(
        error instanceof Error
          ? error.message
          : l("Não foi possível renomear o objetivo.", "Could not rename the goal."),
      );
    }
  }

  async function handleTogglePause(goal: Goal) {
    setMenuOpen(false);
    const pausing = !goal.pausedAt;
    setBusy("pause");
    try {
      await api.patch(`/objectives/${goal.id}`, {
        pausedAt: pausing ? new Date().toISOString() : null,
      });
      await refreshObjectives();
      setStatusFilter(pausing ? "paused" : "active");
      setSelectedId(goal.id);
      showSuccess(
        pausing
          ? l("Objetivo pausado.", "Goal paused.")
          : l("Objetivo retomado.", "Goal resumed."),
      );
    } catch (error) {
      showError(
        error instanceof Error
          ? error.message
          : l("Não foi possível atualizar o status.", "Could not update status."),
      );
    } finally {
      setBusy(null);
    }
  }

  async function handleDeleteGoal(goal: Goal) {
    setMenuOpen(false);
    setConfirmDeleteGoal(false);
    setBusy("delete-goal");
    try {
      await removeGoal(goal.id);
      setSelectedActionId(null);
      setMobileDetailOpen(false);
      showSuccess(l("Objetivo excluído.", "Goal deleted."));
    } catch (error) {
      showError(
        error instanceof Error
          ? error.message
          : l("Não foi possível excluir o objetivo.", "Could not delete the goal."),
      );
    } finally {
      setBusy(null);
    }
  }

  async function handleUpdateEffort(goal: Goal, action: SubGoal, effortSize: "small" | "medium" | "large") {
    if ((action.effortSize ?? "small") === effortSize) return;
    tapHaptic();
    setBusy(`effort-${action.id}`);
    try {
      await api.patch(`/objectives/${goal.id}/actions/${action.id}`, {
        expectedVersion: goal.pathVersion ?? 1,
        effortSize,
      });
      await refreshObjectives();
    } catch (error) {
      showError(
        error instanceof Error
          ? error.message
          : l("Não foi possível mudar a duração.", "Could not update duration."),
      );
    } finally {
      setBusy(null);
    }
  }

  async function handleDeleteAction(goal: Goal, actionId: string) {
    setBusy(`delete-action-${actionId}`);
    try {
      await api.delete(`/objectives/${goal.id}/actions/${actionId}`);
      await refreshObjectives();
      if (selectedActionId === actionId) {
        setSelectedActionId(null);
        setMobileDetailOpen(false);
      }
      setConfirmDeleteActionId(null);
      showSuccess(l("Passo removido.", "Step removed."));
    } catch (error) {
      showError(
        error instanceof Error
          ? error.message
          : l("Não foi possível remover o passo.", "Could not remove the step."),
      );
    } finally {
      setBusy(null);
    }
  }

  async function handleOptimizeGoal(goal: Goal) {
    setMenuOpen(false);
    setBusy("optimize");
    try {
      await api.post(`/objectives/${goal.id}/path/propose-revision`, {
        reason: l(
          "Otimizar duplicatas e priorizar o próximo passo concreto.",
          "Deduplicate and prioritize the next concrete step.",
        ),
        locale: navigator.language || "pt-BR",
      });
      await refreshObjectives();
      showSuccess(l("Caminho otimizado.", "Path optimized."));
    } catch (error) {
      showError(
        error instanceof Error
          ? error.message
          : l("Não foi possível otimizar agora.", "Could not optimize right now."),
      );
    } finally {
      setBusy(null);
    }
  }

  async function runBreakdown(
    title: string,
    extra?: {
      note?: string;
      objectiveId?: string;
      parentGoalTitle?: string;
      intent?: "create" | "replace" | "expand";
      clarificationAnswer?: string;
      selectedChoice?: { stepTitle: string; option: string };
      keepResolvedChoice?: ResolvedChoicePreview | null;
      completedActions?: string[];
    },
  ) {
    const mode = extra?.intent ?? "create";
    setMenuOpen(false);
    setPreviewError(null);
    setPreviewIntent(mode);
    setBusy(extra?.clarificationAnswer || extra?.selectedChoice ? "refine" : "preview");
    try {
      const targetGoal =
        extra?.objectiveId && selected && String(selected.id) === extra.objectiveId
          ? selected
          : undefined;
      const completedActions =
        extra?.completedActions ??
        (targetGoal ? targetGoal.subtasks.filter((a) => a.done).map((a) => a.title) : undefined);
      const existingActions =
        targetGoal && mode !== "replace"
          ? targetGoal.subtasks.map((action) => action.title)
          : undefined;
      const noteValue = extra?.note?.trim() || undefined;
      const response = (await api.post("/objectives/preview-breakdown", {
        title: title.trim(),
        note: noteValue,
        objectiveId: extra?.objectiveId,
        parentGoalTitle: extra?.parentGoalTitle,
        mode,
        phase: currentPhase,
        energy: typeof currentEnergy === "number" ? currentEnergy : undefined,
        existingActions,
        completedActions: completedActions && completedActions.length > 0 ? completedActions : undefined,
        clarificationAnswer: extra?.clarificationAnswer?.trim() || undefined,
        selectedChoice: extra?.selectedChoice,
        locale: navigator.language || "pt-BR",
      })) as BreakdownResponse;
      setPreviewContext({
        title: title.trim(),
        note: noteValue,
        objectiveId: extra?.objectiveId,
        parentGoalTitle: extra?.parentGoalTitle,
        mode,
        completedActions,
      });
      setExcludedTaskIds(new Set());
      setPreviewChoices({});
      setClarificationDraft("");
      setCustomChoiceTarget(null);
      setCustomChoiceDraft("");
      setResolvedChoice(extra?.keepResolvedChoice ?? null);
      setPreview(response);
    } catch (error) {
      const message =
        error instanceof Error
          ? error.message
          : l("A IA não respondeu. Dá para criar na mão.", "AI did not answer. You can create it by hand.");
      if (preview) {
        setPreviewError(message);
      }
      showError(message);
      if (mode === "create" && !preview) {
        setComposer("manual");
      }
    } finally {
      setBusy(null);
    }
  }

  async function saveActionChoice(goal: Goal, action: SubGoal, option: string) {
    const clean = option.trim().slice(0, 80);
    if (!clean) return;
    tapHaptic();
    const isSame = action.chosenOption?.toLowerCase() === clean.toLowerCase();
    const nextChosen = isSame ? null : clean;
    setBusy(`choice-${action.id}`);
    try {
      await api.patch(`/objectives/${goal.id}/actions/${action.id}`, {
        expectedVersion: goal.pathVersion ?? 1,
        chosenOption: nextChosen,
        done: Boolean(nextChosen),
      });
      await refreshObjectives();
      setCustomChoiceTarget(null);
      setCustomChoiceDraft("");
      trackProductEvent("goal.action_changed.v1", "goals", {
        goalId: String(goal.id),
        actionId: String(action.id),
        changeType: nextChosen ? "choice_selected" : "choice_cleared",
      });
      if (nextChosen) {
        showSuccess(l(`Escolha salva: ${nextChosen}.`, `Choice saved: ${nextChosen}.`));
      }
    } catch (error) {
      showError(
        error instanceof Error
          ? error.message
          : l("Não foi possível salvar sua escolha.", "Could not save your choice."),
      );
    } finally {
      setBusy(null);
    }
  }

  function adaptGoalForChoice(goal: Goal, action: SubGoal, chosen: string) {
    const completed = goal.subtasks
      .filter((item) => item.done || String(item.id) === String(action.id))
      .map((item) =>
        String(item.id) === String(action.id) ? `${item.title} (${chosen})` : item.title,
      );
    void runBreakdown(goal.title, {
      objectiveId: String(goal.id),
      note: getCombinedGoalNote(goal),
      intent: "replace",
      completedActions: completed,
      selectedChoice: { stepTitle: action.title, option: chosen },
      keepResolvedChoice: {
        id: String(action.id),
        title: action.title,
        doneWhen: action.doneWhen || action.title,
        options: action.options ?? [chosen],
        chosenOption: chosen,
      },
    });
  }

  async function createManualGoal() {
    const title = draft.trim();
    if (title.length < 2) return;
    setPreviewError(null);
    setBusy("save");
    try {
      const firstStep = manualStepDraft.trim();
      const subgoals = firstStep
        ? [
            {
              id: `manual-${Date.now()}`,
              title: firstStep,
              done: false,
              milestoneId: null,
              parentId: null,
              doneWhen: manualDoneWhenDraft.trim() || firstStep,
              effortSize: "small" as const,
              aiGenerated: false,
              basedOn: "stated" as const,
            },
          ]
        : [];
      const created = (await api.post("/objectives", {
        title,
        deadline: deadline || null,
        locale: navigator.language || "pt-BR",
        subgoals,
      })) as { id: string | number };
      await refreshObjectives();
      setStatusFilter("active");
      setSelectedId(created.id);
      setSelectedActionId(null);
      setComposer(null);
      setDraft("");
      setManualStepDraft("");
      setManualDoneWhenDraft("");
      setDeadline("");
      trackProductEvent("goal.created.v1", "goals", {
        goalId: String(created.id),
        creationMode: "manual",
        hasDeadline: Boolean(deadline),
      });
      showSuccess(l("Objetivo criado.", "Goal created."));
    } catch (error) {
      const message =
        error instanceof Error
          ? error.message
          : l("Não foi possível criar o objetivo.", "Could not create the goal.");
      setPreviewError(message);
      showError(message);
    } finally {
      setBusy(null);
    }
  }

  async function confirmCreate() {
    if (!preview) return;
    const chosen = getSelectedPreviewSubgoals(preview);
    setPreviewError(null);
    setBusy("save");
    try {
      const created = (await api.post("/objectives", {
        title: preview.suggestedTitle || draft.trim(),
        deadline: deadline || null,
        locale: navigator.language || "pt-BR",
        resultDefinition: preview.resultDefinition,
        currentReality: preview.currentReality,
        subgoals: previewToWriteSubgoals(chosen),
        notes:
          composer === "note" && draft.trim()
            ? [{ id: `origin-${Date.now()}`, content: draft.trim(), createdAt: new Date().toISOString(), source: "origin" }]
            : undefined,
      })) as { id: string | number };
      await refreshObjectives();
      setStatusFilter("active");
      setSelectedId(created.id);
      setSelectedActionId(null);
      closePreview();
      setComposer(null);
      setDraft("");
      setDeadline("");
      trackProductEvent("goal.created.v1", "goals", {
        goalId: String(created.id),
        creationMode: "ai",
        hasDeadline: Boolean(deadline),
      });
      showSuccess(l("Objetivo criado.", "Goal created."));
    } catch (error) {
      const message =
        error instanceof Error
          ? error.message
          : l("Não foi possível criar o objetivo.", "Could not create the goal.");
      setPreviewError(message);
      showError(message);
    } finally {
      setBusy(null);
    }
  }

  async function confirmBreakdownOnSelected() {
    if (!preview || !selected) return;
    const chosen = getSelectedPreviewSubgoals(preview);
    setPreviewError(null);
    setBusy("save");
    try {
      await api.post(`/objectives/${selected.id}/path/apply-preview`, {
        expectedVersion: selected.pathVersion ?? 1,
        resultDefinition: preview.resultDefinition,
        currentReality: preview.currentReality,
        milestones: preview.milestones,
        subgoals: previewToWriteSubgoals(chosen),
      });
      await refreshObjectives();
      closePreview();
      showSuccess(l("Passos atualizados.", "Steps updated."));
    } catch (error) {
      const message =
        error instanceof Error
          ? error.message
          : l("Não foi possível aplicar o desdobramento.", "Could not apply the breakdown.");
      setPreviewError(message);
      showError(message);
    } finally {
      setBusy(null);
    }
  }

  async function confirmExpand() {
    if (!preview || !selected || !selectedActionId) return;
    const steps = getSelectedPreviewSubgoals(preview).slice(0, 5);
    if (steps.length === 0) {
      showError(l("Marque pelo menos um passo.", "Check at least one step."));
      return;
    }
    setBusy("save");
    try {
      let version = selected.pathVersion ?? 1;
      for (const step of steps) {
        await api.post(`/objectives/${selected.id}/actions`, {
          expectedVersion: version,
          title: step.title,
          doneWhen: step.doneWhen,
          effortSize: step.effortSize,
          aiGenerated: true,
          ...(step.stepKind === "choice" && step.options
            ? { stepKind: "choice", options: step.options, chosenOption: step.chosenOption ?? null }
            : {}),
          parentId: selectedActionId,
        });
        version += 1;
      }
      await refreshObjectives();
      closePreview();
      showSuccess(l("Subpassos adicionados.", "Sub-steps added."));
    } catch (error) {
      showError(
        error instanceof Error
          ? error.message
          : l("Não deu para expandir agora.", "Could not expand right now."),
      );
    } finally {
      setBusy(null);
    }
  }

  async function addManualStep(title: string, parentId?: string) {
    if (!selected) return;
    const clean = title.trim();
    if (clean.length < 2) return;
    setBusy(parentId ? "substep" : "step");
    try {
      await api.post(`/objectives/${selected.id}/actions`, {
        expectedVersion: selected.pathVersion ?? 1,
        title: clean,
        doneWhen: clean,
        ...(parentId ? { parentId } : {}),
      });
      await refreshObjectives();
      if (parentId) setNewSubStepTitle("");
      else setNewStepTitle("");
      tapHaptic();
    } catch (error) {
      showError(
        error instanceof Error
          ? error.message
          : l("Não foi possível adicionar o passo.", "Could not add the step."),
      );
    } finally {
      setBusy(null);
    }
  }

  async function runReschedulePreview(naturalLanguage: string) {
    setBusy("preview");
    try {
      const actions = partitioned.active.flatMap((goal) =>
        (goal.subtasks ?? []).map((action) => ({
          actionId: String(action.id),
          objectiveId: String(goal.id),
          title: action.title,
          scheduledFor: action.scheduledFor ?? null,
          done: action.done,
        })),
      );
      const response = (await api.post("/objectives/preview-reschedule", {
        naturalLanguage: naturalLanguage.trim(),
        actions,
      })) as RescheduleResponse;
      setReschedule(response);
    } catch (error) {
      showError(
        error instanceof Error
          ? error.message
          : l("Não foi possível ler o pedido.", "Could not read the request."),
      );
    } finally {
      setBusy(null);
    }
  }

  async function confirmReschedule() {
    if (!reschedule) return;
    setBusy("save");
    try {
      for (const move of reschedule.moves) {
        if (!move.objectiveId) continue;
        const goal = goals.find((item) => String(item.id) === String(move.objectiveId));
        await api.patch(`/objectives/${move.objectiveId}/actions/${move.actionId}`, {
          expectedVersion: goal?.pathVersion ?? 1,
          scheduledFor: move.to,
        });
      }
      await refreshObjectives();
      setReschedule(null);
      setComposer(null);
      setDraft("");
      showSuccess(l("Datas atualizadas.", "Dates updated."));
    } catch (error) {
      showError(
        error instanceof Error
          ? error.message
          : l("Não foi possível reagendar.", "Could not reschedule."),
      );
    } finally {
      setBusy(null);
    }
  }

  async function saveNote(contentOverride?: string, closeModalAfter = false) {
    if (!selected) {
      showError(l("Selecione um objetivo primeiro.", "Select a goal first."));
      return;
    }
    const content = (contentOverride ?? noteDraft).trim();
    if (!content) return;
    setBusy("note");
    const next = [
      ...notes,
      { id: `note-${Date.now()}`, content, createdAt: new Date().toISOString(), source: "manual" as const },
    ];
    try {
      await api.patch(`/objectives/${selected.id}`, { notes: next });
      await refreshObjectives();
      if (contentOverride !== undefined) setDraft("");
      else setNoteDraft("");
      if (closeModalAfter) setComposer(null);
      showSuccess(l("Nota salva.", "Note saved."));
    } catch (error) {
      showError(
        error instanceof Error
          ? error.message
          : l("Não foi possível salvar a nota.", "Could not save the note."),
      );
    } finally {
      setBusy(null);
    }
  }

  async function removeNote(noteId: string) {
    if (!selected) return;
    setBusy("note");
    const next = notes.filter((item) => item.id !== noteId);
    try {
      await api.patch(`/objectives/${selected.id}`, { notes: next });
      await refreshObjectives();
    } catch (error) {
      showError(
        error instanceof Error
          ? error.message
          : l("Não foi possível remover a nota.", "Could not remove the note."),
      );
    } finally {
      setBusy(null);
    }
  }

  function startFocusTask(goal: Goal, actionId: string, title: string) {
    tapHaptic();
    setActiveFocusTask({
      id: actionId,
      goalId: goal.id,
      title,
      goalTitle: goal.title,
      humor: typeof latestCheckin?.humor === "number" ? latestCheckin.humor : null,
      energia: typeof currentEnergy === "number" ? currentEnergy : null,
      cyclePhase: latestCheckin?.cyclePhase ?? null,
    });
  }

  function openActionDetail(actionId: string) {
    setSelectedActionId(actionId);
    setConfirmDeleteActionId(null);
    if (!wide) {
      setMobileDetailOpen(true);
    }
  }

  function renderChoiceBar(goal: Goal, action: SubGoal, flush = false) {
    if (!isChoiceAction(action)) return null;
    const options = action.options ?? [];
    const targetKey = `action-${action.id}`;
    const isCustomOpen = customChoiceTarget === targetKey;
    const isCustomPicked =
      Boolean(action.chosenOption) &&
      !options.some((opt) => opt.toLowerCase() === action.chosenOption!.toLowerCase());

    return (
      <div className={flush ? "ow-choices ow-choices--flush" : "ow-choices"}>
        {options.map((option) => {
          const picked = action.chosenOption?.toLowerCase() === option.toLowerCase();
          return (
            <button
              key={option}
              type="button"
              className="ow-choice-btn"
              aria-pressed={picked}
              disabled={busy !== null}
              onClick={() => void saveActionChoice(goal, action, option)}
            >
              {picked ? <Check size={12} strokeWidth={2.5} /> : null}
              <span>{option}</span>
            </button>
          );
        })}
        {isCustomPicked && action.chosenOption ? (
          <button
            type="button"
            className="ow-choice-btn"
            aria-pressed="true"
            disabled={busy !== null}
            onClick={() => void saveActionChoice(goal, action, action.chosenOption!)}
          >
            <Check size={12} strokeWidth={2.5} />
            <span>{action.chosenOption}</span>
          </button>
        ) : null}
        <button
          type="button"
          className="ow-choice-btn ow-choice-btn--dashed"
          disabled={busy !== null}
          onClick={() => {
            setCustomChoiceTarget(isCustomOpen ? null : targetKey);
            setCustomChoiceDraft("");
          }}
        >
          {l("Outra", "Other")}
        </button>
        {action.chosenOption ? (
          <button
            type="button"
            className="ow-link-btn"
            disabled={busy !== null}
            onClick={() => adaptGoalForChoice(goal, action, action.chosenOption!)}
          >
            {l("Adaptar passos", "Adapt steps")}
          </button>
        ) : null}
        {isCustomOpen ? (
          <form
            className="ow-choice-custom"
            onSubmit={(event) => {
              event.preventDefault();
              void saveActionChoice(goal, action, customChoiceDraft);
            }}
          >
            <input
              type="text"
              className="ow-input ow-input--sm"
              value={customChoiceDraft}
              onChange={(event) => setCustomChoiceDraft(event.target.value)}
              placeholder={l("Digite sua escolha...", "Type your choice...")}
              maxLength={80}
              autoFocus
            />
            <button
              type="submit"
              className="ow-btn ow-btn--sm ow-btn--primary"
              disabled={busy !== null || !customChoiceDraft.trim()}
            >
              {l("Salvar", "Save")}
            </button>
          </form>
        ) : null}
      </div>
    );
  }

  function renderStepNode(node: TreeNode, goal: Goal) {
    if (node.level === 1) {
      return (
        <div key={node.id}>
          <p className="ow-milestone-label">{node.title}</p>
          <div className="ow-step-list">
            {node.children.map((child) => renderStepNode(child, goal))}
          </div>
        </div>
      );
    }

    const actionId = node.actionId ?? node.id;
    const rawAction = goal.subtasks.find((s) => String(s.id) === actionId) ?? null;
    const isEditing = editingActionId === actionId;
    const isSelected = wide && selectedActionId === actionId;
    const shortDate = formatShortDate(node.scheduledFor);

    return (
      <div key={node.id}>
        <div
          className={`ow-step-row${isSelected ? " ow-step-row--selected" : ""}${node.done ? " ow-step-row--done" : ""}`}
        >
          <div className="ow-step-row__main">
            <button
              type="button"
              role="checkbox"
              aria-checked={node.done}
              aria-label={
                node.done
                  ? l(`Reabrir passo: ${node.title}`, `Reopen step: ${node.title}`)
                  : l(`Concluir passo: ${node.title}`, `Complete step: ${node.title}`)
              }
              className="ow-check"
              onClick={() => void handleToggleStep(goal, actionId, node.done)}
            >
              {node.done ? <Check size={12.5} strokeWidth={3} /> : null}
            </button>

            <div className="ow-step__body">
              {isEditing ? (
                <input
                  type="text"
                  className="ow-inline-edit"
                  value={actionTitleDraft}
                  onChange={(event) => setActionTitleDraft(event.target.value)}
                  onBlur={() => void commitActionTitle(goal, actionId, node.title)}
                  onKeyDown={(event) => {
                    if (event.key === "Enter") {
                      event.preventDefault();
                      void commitActionTitle(goal, actionId, node.title);
                    } else if (event.key === "Escape") {
                      event.preventDefault();
                      setEditingActionId(null);
                    }
                  }}
                  aria-label={l("Editar título do passo", "Edit step title")}
                  autoFocus
                />
              ) : (
                <p
                  className={`ow-step__title${node.done ? " ow-step__title--done" : ""}`}
                  onClick={() => {
                    if (wide) openActionDetail(actionId);
                  }}
                  onDoubleClick={() => startEditingAction(actionId, node.title)}
                  title={l("Clique duas vezes para editar", "Double-click to edit")}
                >
                  {node.title}
                </p>
              )}

              {!isEditing && (node.chosenOption || shortDate) ? (
                <div className="ow-step__submeta">
                  {node.chosenOption ? (
                    <span className="ow-step__chosen">{node.chosenOption}</span>
                  ) : null}
                  {node.chosenOption && shortDate ? <span className="ow-hero__dot">·</span> : null}
                  {shortDate ? <span>{shortDate}</span> : null}
                </div>
              ) : null}
            </div>

            {!isEditing ? (
              <div className="ow-step__right">
                <span className="ow-step__dur">{formatCompactEffort(node.estimatedMinutes)}</span>
                <div className="ow-step__hover-actions">
                  <button
                    type="button"
                    className="ow-btn ow-btn--ghost ow-btn--icon-sm"
                    aria-label={l("Editar título", "Edit title")}
                    onClick={() => startEditingAction(actionId, node.title)}
                  >
                    <Pencil size={13} />
                  </button>
                  {!node.done ? (
                    <button
                      type="button"
                      className="ow-btn ow-btn--ghost ow-btn--icon-sm"
                      aria-label={l("Começar foco", "Start focus")}
                      onClick={() => startFocusTask(goal, actionId, node.title)}
                    >
                      <Play size={13} />
                    </button>
                  ) : null}
                  <button
                    type="button"
                    className="ow-btn ow-btn--ghost ow-btn--icon-sm"
                    aria-label={l("Detalhes do passo", "Step details")}
                    onClick={() => openActionDetail(actionId)}
                  >
                    <ChevronRight size={14} />
                  </button>
                </div>
              </div>
            ) : null}
          </div>

          {rawAction && !node.done ? renderChoiceBar(goal, rawAction) : null}
        </div>

        {node.children.length > 0 ? (
          <div className="ow-substeps">
            {node.children.map((child) => renderStepNode(child, goal))}
          </div>
        ) : null}
      </div>
    );
  }

  function renderActionDetailContent(goal: Goal, action: SubGoal) {
    const actionId = String(action.id);
    const effort = action.effortSize ?? "small";
    const substeps = goal.subtasks.filter((s) => String(s.parentId ?? "") === actionId);
    const isConfirming = confirmDeleteActionId === actionId;

    return (
      <div className="ow-detail">
        <p className="ow-detail__title">{action.title}</p>
        {action.doneWhen && action.doneWhen.trim() !== action.title.trim() ? (
          <p className="ow-detail__copy">
            <strong>{l("Pronto quando:", "Done when:")}</strong> {action.doneWhen}
          </p>
        ) : null}

        <div className="ow-field">
          <span className="ow-field__label">{l("Duração estimada", "Estimated duration")}</span>
          <div className="ow-effort-group" role="group" aria-label={l("Duração", "Duration")}>
            {(
              [
                { value: "small", label: "25m" },
                { value: "medium", label: "1h" },
                { value: "large", label: "2h" },
              ] as const
            ).map((opt) => (
              <button
                key={opt.value}
                type="button"
                className="ow-effort-btn"
                aria-pressed={effort === opt.value}
                disabled={busy !== null}
                onClick={() => void handleUpdateEffort(goal, action, opt.value)}
              >
                {opt.label}
              </button>
            ))}
          </div>
        </div>

        {isChoiceAction(action) ? (
          <div className="ow-field">
            <span className="ow-field__label">{l("Opções rápidas", "Quick options")}</span>
            {renderChoiceBar(goal, action, true)}
          </div>
        ) : null}

        <div className="ow-focus-card__actions">
          {!action.done ? (
            <button
              type="button"
              className="ow-btn ow-btn--sm ow-btn--primary"
              onClick={() => {
                setMobileDetailOpen(false);
                startFocusTask(goal, actionId, action.title);
              }}
            >
              <Play size={12.5} fill="currentColor" />
              {l("Começar", "Start")}
            </button>
          ) : null}
          <button
            type="button"
            className="ow-btn ow-btn--sm"
            disabled={busy !== null}
            onClick={() => {
              setMobileDetailOpen(false);
              void runBreakdown(action.title, {
                objectiveId: String(goal.id),
                parentGoalTitle: goal.title,
                intent: "expand",
              });
            }}
          >
            <GitBranchPlus size={12.5} />
            {busy === "preview" && previewIntent === "expand"
              ? l("Gerando...", "Generating...")
              : l("Expandir com IA", "Expand with AI")}
          </button>
        </div>

        <div className="ow-field">
          <span className="ow-field__label">
            {l("Subpassos", "Sub-steps")} ({substeps.length})
          </span>
          <form
            className="ow-quick-add"
            style={{ marginTop: 2 }}
            onSubmit={(event) => {
              event.preventDefault();
              void addManualStep(newSubStepTitle, actionId);
            }}
          >
            <Plus size={14} className="ow-quick-add__icon" />
            <input
              type="text"
              className="ow-quick-add__input"
              value={newSubStepTitle}
              onChange={(event) => setNewSubStepTitle(event.target.value)}
              placeholder={l("Adicionar subpasso...", "Add sub-step...")}
            />
            {newSubStepTitle.trim().length >= 2 ? (
              <button
                type="submit"
                className="ow-btn ow-btn--sm ow-btn--soft"
                disabled={busy !== null}
              >
                {l("Salvar", "Save")}
              </button>
            ) : null}
          </form>
        </div>

        <div style={{ paddingTop: 4, borderTop: "1px solid var(--ow-hairline)" }}>
          {isConfirming ? (
            <div className="ow-menu__confirm">
              <p className="ow-menu__confirm-text">
                {l("Remover este passo do objetivo?", "Remove this step from the goal?")}
              </p>
              <div className="ow-menu__confirm-actions">
                <button
                  type="button"
                  className="ow-btn ow-btn--sm ow-btn--ghost"
                  onClick={() => setConfirmDeleteActionId(null)}
                >
                  {l("Cancelar", "Cancel")}
                </button>
                <button
                  type="button"
                  className="ow-btn ow-btn--sm ow-btn--danger-solid"
                  disabled={busy !== null}
                  onClick={() => void handleDeleteAction(goal, actionId)}
                >
                  {l("Remover", "Remove")}
                </button>
              </div>
            </div>
          ) : (
            <button
              type="button"
              className="ow-btn ow-btn--sm ow-btn--ghost"
              style={{ color: "var(--ow-danger)", paddingLeft: 4 }}
              onClick={() => setConfirmDeleteActionId(actionId)}
            >
              <Trash2 size={13} />
              {l("Excluir passo", "Delete step")}
            </button>
          )}
        </div>
      </div>
    );
  }

  function renderNotesBody() {
    return (
      <>
        <form
          onSubmit={(event) => {
            event.preventDefault();
            void saveNote();
          }}
          style={{ display: "flex", flexDirection: "column", gap: 8 }}
        >
          <textarea
            className="ow-textarea"
            rows={2}
            value={noteDraft}
            onChange={(event) => setNoteDraft(event.target.value)}
            placeholder={l("Anotar ideia, link ou contexto...", "Jot down an idea, link, or context...")}
          />
          {noteDraft.trim() ? (
            <div style={{ display: "flex", justifyContent: "flex-end" }}>
              <button
                type="submit"
                className="ow-btn ow-btn--sm ow-btn--primary"
                disabled={busy !== null}
              >
                {busy === "note" ? l("Salvando...", "Saving...") : l("Salvar nota", "Save note")}
              </button>
            </div>
          ) : null}
        </form>

        {notes.length === 0 ? (
          <p className="ow-muted-note">
            {l("Sem notas ainda.", "No notes yet.")}
          </p>
        ) : (
          <div className="ow-note-list">
            {notes.map((entry) => (
              <div key={entry.id} className="ow-note-row">
                <p className="ow-note-row__text">{entry.content}</p>
                <div className="ow-note-row__foot">
                  <span>{formatShortDate(entry.createdAt) ?? ""}</span>
                  <div className="ow-note-row__actions">
                    <button
                      type="button"
                      className="ow-link-btn"
                      disabled={busy !== null}
                      onClick={() => {
                        setDraft(entry.content);
                        void runBreakdown(entry.content.slice(0, 120), {
                          note: entry.content,
                          intent: "create",
                        });
                      }}
                    >
                      {l("Virar objetivo", "Turn into goal")}
                    </button>
                    <button
                      type="button"
                      className="ow-link-btn ow-link-btn--danger"
                      disabled={busy !== null}
                      onClick={() => void removeNote(entry.id)}
                    >
                      {l("Remover", "Remove")}
                    </button>
                  </div>
                </div>
              </div>
            ))}
          </div>
        )}
      </>
    );
  }

  const statusTabs: Array<{ id: GoalStatusFilter; label: string; count: number }> = [
    { id: "active", label: l("Ativos", "Active"), count: partitioned.active.length },
    { id: "paused", label: l("Pausados", "Paused"), count: partitioned.paused.length },
    { id: "completed", label: l("Concluídos", "Done"), count: partitioned.completed.length },
  ];

  const previewSelectableTasks = preview ? preview.tasks.filter((task) => task.level !== 1) : [];
  const showLegacyNotice = Boolean(
    selected &&
      selectedLegacy?.hasLegacyMetaTasks &&
      !selected.pausedAt &&
      !isGoalCompleted(selected) &&
      !dismissedLegacyIds.has(String(selected.id)),
  );
  const selectedIsCompleted = Boolean(selected && isGoalCompleted(selected));
  const selectedIsPaused = Boolean(selected && selected.pausedAt && !selectedIsCompleted);
  const formattedDeadline = selected ? formatShortDate(selected.deadline) : null;

  const energyIcon =
    energyMatch?.matchKind === "light" ? (
      <Feather size={13} />
    ) : energyMatch?.matchKind === "choice" ? (
      <Compass size={13} />
    ) : energyMatch?.matchKind === "deep" ? (
      <Zap size={13} />
    ) : (
      <Sparkles size={13} />
    );

  return (
    <div className="ow-root">
      {recoveryError ? (
        <GoalRecoveryNotice
          message={recoveryError}
          retryLabel={l("Tentar de novo", "Try again")}
          retrying={false}
          onRetry={() => {
            setRecoveryError(null);
            recoveryGuard.current.status = "idle";
          }}
        />
      ) : null}

      {/* Sleek single-row header */}
      <header className="ow-header">
        <div className="ow-header__left">
          <div><p className="ow-eyebrow">{l("Intenções em andamento", "Intentions in progress")}</p><h1 className="ow-page-title">{l("Objetivos", "Goals")}</h1></div>

        </div>

        <div className="ow-header__actions" ref={menuRef}>
          <AiriaMascot phase={resolveLiveVisualPhase(state.checkinHistory)} motion="action" size={64} decorative />
          <button
            type="button"
            className="ow-btn ow-btn--icon"
            aria-label={l("Mais ações", "More actions")}
            aria-expanded={menuOpen}
            aria-haspopup="menu"
            onClick={() => {
              setMenuOpen((prev) => !prev);
              setConfirmDeleteGoal(false);
            }}
          >
            <MoreHorizontal size={17} />
          </button>

          <AnimatePresence>
            {menuOpen ? (
              <motion.div
                className="ow-menu"
                role="menu"
                initial={{ opacity: 0, y: -6, scale: 0.97 }}
                animate={{ opacity: 1, y: 0, scale: 1 }}
                exit={{ opacity: 0, y: -6, scale: 0.97 }}
                transition={{ duration: 0.14, ease: "easeOut" }}
              >
                {selected ? (
                  <>
                    <button
                      type="button"
                      role="menuitem"
                      className="ow-menu__item"
                      disabled={busy !== null}
                      onClick={() =>
                        void runBreakdown(selected.title, {
                          objectiveId: String(selected.id),
                          note: getCombinedGoalNote(selected),
                          intent: "replace",
                        })
                      }
                    >
                      <Sparkles size={15} className="ow-menu__icon" />
                      <span>
                        {isAiBrokenDown(selected) || selectedLegacy?.hasLegacyMetaTasks
                          ? l("Refazer passos com IA", "Rebuild steps with AI")
                          : l("Desdobrar com IA", "Break down with AI")}
                      </span>
                    </button>

                    <button
                      type="button"
                      role="menuitem"
                      className="ow-menu__item"
                      disabled={busy !== null || selected.subtasks.length === 0}
                      onClick={() => void handleOptimizeGoal(selected)}
                    >
                      <Wand2 size={15} className="ow-menu__icon" />
                      <span>{l("Otimizar caminho", "Optimize path")}</span>
                    </button>

                    {partitioned.active.length > 0 ? (
                      <button
                        type="button"
                        role="menuitem"
                        className="ow-menu__item"
                        disabled={busy !== null}
                        onClick={() => openComposer("reschedule")}
                      >
                        <CalendarClock size={15} className="ow-menu__icon" />
                        <span>{l("Reagendar com IA", "Reschedule with AI")}</span>
                      </button>
                    ) : null}

                    <button
                      type="button"
                      role="menuitem"
                      className="ow-menu__item"
                      disabled={busy !== null}
                      onClick={() => openComposer("note")}
                    >
                      <StickyNote size={15} className="ow-menu__icon" />
                      <span>{l("Nova nota", "New note")}</span>
                    </button>

                    <div className="ow-menu__divider" />

                    <button
                      type="button"
                      role="menuitem"
                      className="ow-menu__item"
                      disabled={busy !== null}
                      onClick={() => startEditingGoalTitle(selected)}
                    >
                      <Pencil size={15} className="ow-menu__icon" />
                      <span>{l("Renomear objetivo", "Rename goal")}</span>
                    </button>

                    {!selectedIsCompleted ? (
                      <button
                        type="button"
                        role="menuitem"
                        className="ow-menu__item"
                        disabled={busy !== null}
                        onClick={() => void handleTogglePause(selected)}
                      >
                        {selectedIsPaused ? (
                          <PlayCircle size={15} className="ow-menu__icon" />
                        ) : (
                          <PauseCircle size={15} className="ow-menu__icon" />
                        )}
                        <span>
                          {selectedIsPaused
                            ? l("Retomar objetivo", "Resume goal")
                            : l("Pausar objetivo", "Pause goal")}
                        </span>
                      </button>
                    ) : null}

                    <div className="ow-menu__divider" />

                    {confirmDeleteGoal ? (
                      <div className="ow-menu__confirm">
                        <p className="ow-menu__confirm-text">
                          {l("Excluir este objetivo e seus passos?", "Delete this goal and its steps?")}
                        </p>
                        <div className="ow-menu__confirm-actions">
                          <button
                            type="button"
                            className="ow-btn ow-btn--sm ow-btn--ghost"
                            onClick={() => setConfirmDeleteGoal(false)}
                          >
                            {l("Cancelar", "Cancel")}
                          </button>
                          <button
                            type="button"
                            className="ow-btn ow-btn--sm ow-btn--danger-solid"
                            disabled={busy !== null}
                            onClick={() => void handleDeleteGoal(selected)}
                          >
                            {l("Excluir", "Delete")}
                          </button>
                        </div>
                      </div>
                    ) : (
                      <button
                        type="button"
                        role="menuitem"
                        className="ow-menu__item ow-menu__item--danger"
                        disabled={busy !== null}
                        onClick={() => setConfirmDeleteGoal(true)}
                      >
                        <Trash2 size={15} className="ow-menu__icon" />
                        <span>{l("Excluir objetivo", "Delete goal")}</span>
                      </button>
                    )}
                  </>
                ) : (
                  <>
                    <button
                      type="button"
                      role="menuitem"
                      className="ow-menu__item"
                      onClick={() => openComposer("manual")}
                    >
                      <Plus size={15} className="ow-menu__icon" />
                      <span>{l("Criar na mão", "Create manually")}</span>
                    </button>
                    {partitioned.active.length > 0 ? (
                      <button
                        type="button"
                        role="menuitem"
                        className="ow-menu__item"
                        onClick={() => openComposer("reschedule")}
                      >
                        <CalendarClock size={15} className="ow-menu__icon" />
                        <span>{l("Reagendar com IA", "Reschedule with AI")}</span>
                      </button>
                    ) : null}
                  </>
                )}
              </motion.div>
            ) : null}
          </AnimatePresence>
        </div>
      </header>

      {/* Top quick brain-dump bar for instant unblocking */}
      <form
        className="ow-dump"
        onSubmit={(event) => {
          event.preventDefault();
          const clean = quickDump.trim();
          if (clean.length < 2 || busy !== null) return;
          setDraft(clean);
          void runBreakdown(clean, { intent: "create" }).then(() => {
            setQuickDump("");
          });
        }}
      >
        <Sparkles size={15} className="ow-dump__icon" aria-hidden="true" />
        <input
          type="text"
          className="ow-dump__input"
          value={quickDump}
          onChange={(event) => setQuickDump(event.target.value)}
          placeholder={l(
            "Despeje o que está travando (ex.: ir ao mercado, e-mails, voltar a treinar)…",
            "Dump anything on your mind (e.g., grocery run, emails, start moving)…",
          )}
          aria-label={l("Despejo rápido para destravar", "Quick dump to unblock")}
          maxLength={220}
        />
        <div className="ow-dump__actions">
          {quickDump.trim().length >= 2 ? (
            <button
              type="button"
              className="ow-btn ow-btn--sm ow-btn--ghost"
              disabled={busy !== null}
              onClick={() => void handleQuickSaveOnly(quickDump)}
            >
              {busy === "quick-save" ? l("Salvando…", "Saving…") : l("Só salvar", "Just save")}
            </button>
          ) : null}
          <button
            type="submit"
            className="ow-btn ow-btn--sm ow-btn--soft"
            disabled={busy !== null || quickDump.trim().length < 2}
          >
            {busy === "preview" && !preview
              ? l("Quebrando…", "Breaking down…")
              : l("Destravar", "Unblock")}
          </button>
        </div>
      </form>

      {/* Cross-goal mood/energy availability reading */}
      {statusFilter === "active" && topRankedGoal && (latestCheckin || rankedGoals.length > 1) ? (
        <div className="ow-fit-bar" role="region" aria-label={l("Leitura de energia agora", "Current energy fit")}>
          <div className="ow-fit-bar__body">
            <div className="ow-fit-bar__meta">
              {currentMood !== null ? <span>{l(`Humor ${currentMood}/10`, `Mood ${currentMood}/10`)}</span> : null}
              {currentMood !== null && typeof currentEnergy === "number" ? <span aria-hidden="true">·</span> : null}
              {typeof currentEnergy === "number" ? (
                <span>{l(`Energia ${currentEnergy}/10`, `Energy ${currentEnergy}/10`)}</span>
              ) : null}
              {positiveZone.tier !== "unknown" ? (
                <>
                  <span aria-hidden="true">·</span>
                  <span>{l(positiveZone.labelPt, positiveZone.labelEn)}</span>
                </>
              ) : null}
            </div>
            <p className="ow-fit-bar__line">
              {l("Melhor ponto de partida:", "Best place to start:")}{" "}
              <strong>{topRankedGoal.goal.title}</strong>
              {" — "}
              {topRankedGoal.action.title}
              {waitGoalsCount > 0 ? (
                <span className="ow-fit-bar__muted">
                  {" · "}
                  {l(
                    waitGoalsCount === 1
                      ? "1 item mais pesado pode esperar"
                      : `${waitGoalsCount} itens mais pesados podem esperar`,
                    waitGoalsCount === 1
                      ? "1 heavier item can wait"
                      : `${waitGoalsCount} heavier items can wait`,
                  )}
                </span>
              ) : null}
            </p>
          </div>
          <div className="ow-fit-bar__actions">
            {selected && String(selected.id) !== String(topRankedGoal.goal.id) ? (
              <button
                type="button"
                className="ow-btn ow-btn--sm"
                onClick={() => {
                  tapHaptic();
                  setSelectedId(topRankedGoal.goal.id);
                }}
              >
                {l("Ir para este", "Open this")}
              </button>
            ) : null}
            <button
              type="button"
              className="ow-btn ow-btn--sm ow-btn--primary"
              onClick={() =>
                startFocusTask(
                  topRankedGoal.goal,
                  String(topRankedGoal.action.id),
                  topRankedGoal.action.title,
                )
              }
            >
              <Play size={12} fill="currentColor" />
              {l("Começar", "Start")}
            </button>
          </div>
        </div>
      ) : null}

      {/* Compact horizontal goal selector strip */}
      {visibleGoals.length > 0 ? (
        <div className="ow-goal-strip-wrap">
          <nav className="ow-goal-strip" aria-label={l("Seus objetivos", "Your goals")}>
            {visibleGoals.map((goal) => {
              const active = selected != null && String(goal.id) === String(selected.id);
              const stats = countGoalProgress(goal);
              const rem = computeRemainingMinutes(goal);
              const legacy = inspectLegacyGoal(goal);
              const warn = legacy.hasLegacyMetaTasks && !goal.pausedAt && !isGoalCompleted(goal);
              const rankedEntry =
                statusFilter === "active" && partitioned.active.length > 1
                  ? fitByGoalId.get(String(goal.id))
                  : undefined;

              return (
                <button
                  key={String(goal.id)}
                  type="button"
                  className="ow-goal-chip"
                  aria-current={active ? "true" : undefined}
                  onClick={() => {
                    tapHaptic();
                    setSelectedId(goal.id);
                  }}
                >
                  <span className="ow-goal-chip__top">
                    <span className="ow-goal-chip__title">{goal.title}</span>
                    <span
                      className="ow-goal-chip__pct"
                      style={stats.pct < 50 && stats.total > 0 ? { background: "#ffd9de", color: "#7d444f" } : undefined}
                    >
                      {stats.done}/{stats.total} {goalFractionUnit(goal, l)}
                    </span>
                  </span>
                  <span
                    className={`ow-goal-chip__meta ow-tabular${warn ? " ow-goal-chip__meta--warn" : rankedEntry?.fit === "ideal" ? " ow-goal-chip__meta--fit" : ""}`}
                  >
                    {goal.description || goal.resultDefinition || goal.subtasks.find((step) => !step.done)?.title || (stats.total === 0 ? l("Sem passos ainda", "No steps yet") : l("Concluído", "Done"))}
                    {warn
                      ? ` · ${l("ajustar", "refine")}`
                      : rankedEntry && stats.total > 0 && rem > 0
                        ? ` · ${rankedEntry.fit === "ideal" ? l("cabe agora", "fits now") : rankedEntry.fit === "wait" ? l("depois", "later") : formatDurationShort(rem)}`
                        : ""}
                  </span>
                  <span className="ow-goal-chip__track" aria-hidden="true">
                    <span className="ow-goal-chip__fill" style={{ width: `${stats.pct}%` }} />
                  </span>
                </button>
              );
            })}
          </nav>
        </div>
      ) : null}

      {/* CTA Stitch: largura total, abaixo dos cards */}
      <button
        type="button"
        disabled={busy !== null}
        onClick={() => openComposer("ai-goal")}
        style={{
          order: 2, width: "100%", minHeight: 56, border: 0, borderRadius: 999,
          cursor: busy !== null ? "default" : "pointer", opacity: busy !== null ? 0.6 : 1,
          background: "#3d674d", color: "#ffffff", fontSize: 16, fontWeight: 800,
          fontFamily: "'Plus Jakarta Sans', sans-serif",
          display: "flex", alignItems: "center", justifyContent: "center", gap: 8,
          boxShadow: "0 10px 24px rgba(61,103,77,.22)",
        }}
      >
        <Plus size={18} strokeWidth={2.6} aria-hidden="true" />
        <span>{l("Criar objetivo", "Create goal")}</span>
      </button>

      {/* Filtro de status: extra, abaixo do CTA */}
      <div style={{ order: 2 }}>
          <div className="ow-segmented" role="tablist" aria-label={l("Filtrar objetivos", "Filter goals")}>
            {statusTabs.map((tab) => {
              const active = statusFilter === tab.id;
              return (
                <button
                  key={tab.id}
                  type="button"
                  role="tab"
                  aria-selected={active}
                  className="ow-segmented__btn"
                  onClick={() => {
                    tapHaptic();
                    setStatusFilter(tab.id);
                  }}
                >
                  {active ? (
                    <motion.span
                      layoutId="ow-status-tab"
                      className="ow-segmented__indicator"
                      transition={{ type: "spring", stiffness: 460, damping: 36 }}
                    />
                  ) : null}
                  <span className="ow-segmented__label">
                    {tab.label}
                    {tab.count > 0 ? <span className="ow-segmented__count">{tab.count}</span> : null}
                  </span>
                </button>
              );
            })}
          </div>
      </div>

      {/* Main focused stage */}
      {selected && progress ? (
        <div className={wide ? "ow-stage ow-stage--wide" : "ow-stage"}>
          <motion.section
            key={String(selected.id)}
            className="ow-card"
            aria-label={selected.title}
            initial={{ opacity: 0, y: 6 }}
            animate={{ opacity: 1, y: 0 }}
            transition={{ duration: 0.18, ease: "easeOut" }}
          >
            {/* Goal Hero */}
            <div className="ow-hero">
              <div className="ow-hero__info">
                {editingGoalTitle ? (
                  <input
                    type="text"
                    className="ow-hero__title-input"
                    value={goalTitleDraft}
                    onChange={(event) => setGoalTitleDraft(event.target.value)}
                    onBlur={() => void commitGoalTitle(selected)}
                    onKeyDown={(event) => {
                      if (event.key === "Enter") {
                        event.preventDefault();
                        void commitGoalTitle(selected);
                      } else if (event.key === "Escape") {
                        event.preventDefault();
                        setEditingGoalTitle(false);
                      }
                    }}
                    aria-label={l("Editar título do objetivo", "Edit goal title")}
                    autoFocus
                  />
                ) : (
                  <div className="ow-hero__title-row">
                    <h2
                      className="ow-hero__title"
                      onDoubleClick={() => startEditingGoalTitle(selected)}
                      title={l("Clique duas vezes para renomear", "Double-click to rename")}
                    >
                      {selected.title}
                    </h2>
                    <button
                      type="button"
                      className="ow-btn ow-btn--ghost ow-btn--icon-sm"
                      aria-label={l("Renomear objetivo", "Rename goal")}
                      onClick={() => startEditingGoalTitle(selected)}
                    >
                      <Pencil size={13} />
                    </button>
                  </div>
                )}

                <div className="ow-hero__meta">
                  {selectedIsPaused ? (
                    <>
                      <span className="ow-hero__status--paused">{l("Pausado", "Paused")}</span>
                      <span className="ow-hero__dot">·</span>
                    </>
                  ) : selectedIsCompleted ? (
                    <>
                      <span className="ow-hero__status">{l("Concluído", "Completed")}</span>
                      <span className="ow-hero__dot">·</span>
                    </>
                  ) : null}

                  <span>
                    {progress.total === 0
                      ? l("Sem passos ainda", "No steps yet")
                      : l(
                          `${progress.done} de ${progress.total} passos`,
                          `${progress.done} of ${progress.total} steps`,
                        )}
                  </span>

                  {remainingMinutes > 0 && !selectedIsCompleted ? (
                    <>
                      <span className="ow-hero__dot">·</span>
                      <span>
                        {l(
                          `~${formatDurationShort(remainingMinutes)} restantes`,
                          `~${formatDurationShort(remainingMinutes)} left`,
                        )}
                      </span>
                    </>
                  ) : null}

                  {formattedDeadline ? (
                    <>
                      <span className="ow-hero__dot">·</span>
                      <span>{l(`prazo ${formattedDeadline}`, `due ${formattedDeadline}`)}</span>
                    </>
                  ) : null}
                </div>
              </div>

              <div className="ow-hero__right">
                {selectedIsPaused ? (
                  <button
                    type="button"
                    className="ow-btn ow-btn--sm ow-btn--soft"
                    disabled={busy !== null}
                    onClick={() => void handleTogglePause(selected)}
                  >
                    <PlayCircle size={13.5} />
                    {l("Retomar", "Resume")}
                  </button>
                ) : null}
                <ProgressRing pct={progress.pct} />
              </div>
            </div>

            {/* Compact legacy meta-task notice */}
            {showLegacyNotice && selectedLegacy ? (
              <div className="ow-notice" role="status">
                <span>
                  {l(
                    `${selectedLegacy.legacyCount} ${selectedLegacy.legacyCount === 1 ? "passo genérico" : "passos genéricos"} neste objetivo.`,
                    `${selectedLegacy.legacyCount} generic ${selectedLegacy.legacyCount === 1 ? "step" : "steps"} in this goal.`,
                  )}
                </span>
                <div className="ow-notice__actions">
                  <button
                    type="button"
                    className="ow-btn ow-btn--sm ow-btn--primary"
                    disabled={busy !== null}
                    onClick={() =>
                      void runBreakdown(selected.title, {
                        objectiveId: String(selected.id),
                        note: getCombinedGoalNote(selected),
                        intent: "replace",
                      })
                    }
                  >
                    {busy === "preview" ? l("Gerando...", "Building...") : l("Refazer", "Rebuild")}
                  </button>
                  <button
                    type="button"
                    className="ow-btn ow-btn--sm ow-btn--ghost"
                    onClick={() =>
                      setDismissedLegacyIds((prev) => {
                        const next = new Set(prev);
                        next.add(String(selected.id));
                        return next;
                      })
                    }
                  >
                    {l("Depois", "Later")}
                  </button>
                </div>
              </div>
            ) : null}

            {/* Energy-matched spotlight card */}
            {energyMatch ? (
              <div className="ow-focus-card">
                <div className="ow-focus-card__eyebrow">
                  <span className="ow-focus-card__eyebrow-left">
                    {energyIcon}
                    <span>
                      {l("Ideal para agora", "Best for now")} ·{" "}
                      {l(energyMatch.reasonPt, energyMatch.reasonEn)}
                    </span>
                  </span>
                  <span className="ow-focus-card__dur">
                    ~{formatDurationShort(effortToMinutes(energyMatch.action.effortSize))}
                  </span>
                </div>

                <p className="ow-focus-card__title">{energyMatch.action.title}</p>

                {energyMatch.action.doneWhen &&
                energyMatch.action.doneWhen.trim() !== energyMatch.action.title.trim() ? (
                  <p className="ow-focus-card__hint">{energyMatch.action.doneWhen}</p>
                ) : null}

                {renderChoiceBar(selected, energyMatch.action, true)}

                <div className="ow-focus-card__actions">
                  <button
                    type="button"
                    className="ow-btn ow-btn--sm ow-btn--primary"
                    onClick={() =>
                      startFocusTask(selected, String(energyMatch.action.id), energyMatch.action.title)
                    }
                  >
                    <Play size={12.5} fill="currentColor" />
                    {l("Começar", "Start")}
                  </button>
                  <button
                    type="button"
                    className="ow-btn ow-btn--sm"
                    onClick={() =>
                      void handleToggleStep(
                        selected,
                        String(energyMatch.action.id),
                        energyMatch.action.done,
                      )
                    }
                  >
                    <Check size={13} />
                    {l("Concluir", "Complete")}
                  </button>
                  <button
                    type="button"
                    className="ow-btn ow-btn--sm ow-btn--ghost"
                    disabled={busy !== null}
                    onClick={() => {
                      setSelectedActionId(String(energyMatch.action.id));
                      void runBreakdown(energyMatch.action.title, {
                        objectiveId: String(selected.id),
                        parentGoalTitle: selected.title,
                        intent: "expand",
                      });
                    }}
                  >
                    <GitBranchPlus size={12.5} />
                    {busy === "preview" && previewIntent === "expand"
                      ? l("Gerando...", "Building...")
                      : l("Expandir", "Expand")}
                  </button>
                </div>
              </div>
            ) : null}

            {/* Completed goal banner */}
            {selectedIsCompleted ? (
              <div className="ow-complete-banner">
                <CheckCircle2 size={18} className="ow-complete-banner__icon" />
                <span>
                  {l(
                    "Todos os passos concluídos. Desmarque um item abaixo se quiser reabrir.",
                    "All steps completed. Uncheck an item below if you want to reopen.",
                  )}
                </span>
              </div>
            ) : null}

            {/* Mobile Passos | Notas switch */}
            {!wide ? (
              <div className="ow-subtabs-wrap">
                <div className="ow-segmented ow-segmented--full" role="tablist">
                  {(
                    [
                      { id: "steps", label: l("Passos", "Steps"), count: progress.total },
                      { id: "notes", label: l("Notas", "Notes"), count: notes.length },
                    ] as const
                  ).map((tab) => {
                    const active = mobileTab === tab.id;
                    return (
                      <button
                        key={tab.id}
                        type="button"
                        role="tab"
                        aria-selected={active}
                        className="ow-segmented__btn"
                        onClick={() => {
                          tapHaptic();
                          setMobileTab(tab.id);
                        }}
                      >
                        {active ? (
                          <motion.span
                            layoutId="ow-mobile-tab"
                            className="ow-segmented__indicator"
                            transition={{ type: "spring", stiffness: 460, damping: 36 }}
                          />
                        ) : null}
                        <span className="ow-segmented__label">
                          {tab.label}
                          {tab.count > 0 ? <span className="ow-segmented__count">{tab.count}</span> : null}
                        </span>
                      </button>
                    );
                  })}
                </div>
              </div>
            ) : null}

            {/* Steps section */}
            {wide || mobileTab === "steps" ? (
              <div className="ow-section">
                {splitTree.pendingNodes.length > 0 ? (
                  <div className="ow-step-list">
                    {splitTree.pendingNodes.map((node) => renderStepNode(node, selected))}
                  </div>
                ) : progress.total === 0 ? (
                  <div className="ow-empty" style={{ padding: "26px 12px" }}>
                    <p className="ow-empty__sub">
                      {l("Nenhum passo neste objetivo ainda.", "No steps in this goal yet.")}
                    </p>
                    <button
                      type="button"
                      className="ow-btn ow-btn--sm ow-btn--soft"
                      disabled={busy !== null}
                      onClick={() =>
                        void runBreakdown(selected.title, {
                          objectiveId: String(selected.id),
                          note: getCombinedGoalNote(selected),
                          intent: "replace",
                        })
                      }
                    >
                      <Sparkles size={13.5} />
                      {busy === "preview"
                        ? l("Gerando passos...", "Building steps...")
                        : l("Gerar passos com IA", "Generate steps with AI")}
                    </button>
                  </div>
                ) : null}

                {/* Collapsible Concluídos accordion */}
                {splitTree.completedCount > 0 ? (
                  <div className="ow-completed-wrap">
                    <button
                      type="button"
                      className="ow-completed-toggle"
                      aria-expanded={completedOpen}
                      onClick={() => {
                        tapHaptic();
                        setCompletedOpen((prev) => !prev);
                      }}
                    >
                      <span className="ow-completed-toggle__left">
                        {completedOpen ? <ChevronDown size={14} /> : <ChevronRight size={14} />}
                        <span>
                          {l("Concluídos", "Completed")} ({splitTree.completedCount})
                        </span>
                      </span>
                    </button>
                    <AnimatePresence initial={false}>
                      {completedOpen ? (
                        <motion.div
                          initial={{ opacity: 0, height: 0 }}
                          animate={{ opacity: 1, height: "auto" }}
                          exit={{ opacity: 0, height: 0 }}
                          transition={{ duration: 0.2, ease: [0.22, 1, 0.36, 1] }}
                          style={{ overflow: "hidden" }}
                        >
                          <div className="ow-step-list">
                            {splitTree.completedItems.map((node) => renderStepNode(node, selected))}
                          </div>
                        </motion.div>
                      ) : null}
                    </AnimatePresence>
                  </div>
                ) : null}

                {/* Quick-add step form */}
                <form
                  className="ow-quick-add"
                  onSubmit={(event) => {
                    event.preventDefault();
                    void addManualStep(newStepTitle);
                  }}
                >
                  <Plus size={15} className="ow-quick-add__icon" />
                  <input
                    type="text"
                    className="ow-quick-add__input"
                    value={newStepTitle}
                    onChange={(event) => setNewStepTitle(event.target.value)}
                    placeholder={l("Adicionar passo...", "Add a step...")}
                    aria-label={l("Novo passo", "New step")}
                  />
                  {newStepTitle.trim().length >= 2 ? (
                    <button
                      type="submit"
                      className="ow-btn ow-btn--sm ow-btn--primary"
                      disabled={busy !== null}
                    >
                      {busy === "step" ? l("Salvando...", "Saving...") : l("Adicionar", "Add")}
                    </button>
                  ) : null}
                </form>
              </div>
            ) : (
              <div className="ow-section">{renderNotesBody()}</div>
            )}
          </motion.section>

          {/* Desktop sticky side column */}
          {wide ? (
            <aside className="ow-side-col" aria-label={l("Detalhes e notas", "Details and notes")}>
              <AnimatePresence initial={false}>
                {selectedAction ? (
                  <motion.div
                    key={String(selectedAction.id)}
                    className="ow-side-card"
                    initial={{ opacity: 0, y: 6 }}
                    animate={{ opacity: 1, y: 0 }}
                    exit={{ opacity: 0, y: -4 }}
                    transition={{ duration: 0.16 }}
                  >
                    <div className="ow-side-card__head">
                      <h3 className="ow-side-card__title">{l("Passo selecionado", "Selected step")}</h3>
                      <button
                        type="button"
                        className="ow-btn ow-btn--ghost ow-btn--icon-sm"
                        aria-label={l("Fechar detalhes", "Close details")}
                        onClick={() => setSelectedActionId(null)}
                      >
                        <X size={14} />
                      </button>
                    </div>
                    {renderActionDetailContent(selected, selectedAction)}
                  </motion.div>
                ) : null}
              </AnimatePresence>

              <div className="ow-side-card">
                <div className="ow-side-card__head">
                  <h3 className="ow-side-card__title">
                    <StickyNote size={14} />
                    <span>{l("Notas", "Notes")}</span>
                    {notes.length > 0 ? (
                      <span className="ow-segmented__count">{notes.length}</span>
                    ) : null}
                  </h3>
                </div>
                {renderNotesBody()}
              </div>
            </aside>
          ) : null}
        </div>
      ) : (
        <section className="ow-card">
          <div className="ow-empty">
            <div className="ow-empty__icon">
              {statusFilter === "completed" ? (
                <CheckCircle2 size={21} />
              ) : statusFilter === "paused" ? (
                <PauseCircle size={21} />
              ) : (
                <Target size={21} />
              )}
            </div>
            <h2 className="ow-empty__title">
              {statusFilter === "completed"
                ? l("Nenhum objetivo concluído ainda", "No completed goals yet")
                : statusFilter === "paused"
                  ? l("Nenhum objetivo pausado", "No paused goals")
                  : l("Comece seu primeiro objetivo", "Start your first goal")}
            </h2>
            <p className="ow-empty__sub">
              {statusFilter === "completed"
                ? l(
                    "Seus objetivos finalizados aparecem aqui.",
                    "Your finished goals will appear here.",
                  )
                : statusFilter === "paused"
                  ? l(
                      "Pausar um objetivo guarda seus passos sem perder progresso.",
                      "Pausing keeps your steps safe without losing progress.",
                    )
                  : l(
                      "Crie com IA para quebrar em passos reais ou monte na mão.",
                      "Create with AI to break into concrete steps or add manually.",
                    )}
            </p>
            <div className="ow-empty__actions">
              {statusFilter === "active" ? (
                <>
                  <button
                    type="button"
                    className="ow-btn ow-btn--primary"
                    onClick={() => openComposer("ai-goal")}
                  >
                    <Sparkles size={14} />
                    {l("Novo com IA", "New with AI")}
                  </button>
                  <button
                    type="button"
                    className="ow-btn"
                    onClick={() => openComposer("manual")}
                  >
                    <Plus size={14} />
                    {l("Criar na mão", "Create manually")}
                  </button>
                </>
              ) : (
                <button
                  type="button"
                  className="ow-btn ow-btn--soft"
                  onClick={() => setStatusFilter("active")}
                >
                  {l("Ver ativos", "View active")}
                </button>
              )}
            </div>
          </div>
        </section>
      )}

      {/* Mobile Action Detail Modal */}
      {!wide && mobileDetailOpen && selected && selectedAction ? (
        <ObjectivesModal
          label={l("Detalhes do passo", "Step details")}
          onClose={() => setMobileDetailOpen(false)}
        >
          <div className="ow-modal__head">
            <h2 className="ow-modal__title">{l("Detalhes do passo", "Step details")}</h2>
            <button
              type="button"
              className="ow-btn ow-btn--ghost ow-btn--icon-sm"
              aria-label={l("Fechar", "Close")}
              onClick={() => setMobileDetailOpen(false)}
            >
              <X size={16} />
            </button>
          </div>
          {renderActionDetailContent(selected, selectedAction)}
        </ObjectivesModal>
      ) : null}

      {/* Unified Creator / Note / Reschedule Modal */}
      {composer && !preview ? (
        <ObjectivesModal
          label={
            composer === "reschedule"
              ? l("Reagendar com IA", "Reschedule with AI")
              : composer === "note"
                ? l("Nova nota", "New note")
                : l("Novo objetivo", "New goal")
          }
          onClose={() => {
            setComposer(null);
            setReschedule(null);
            setPreviewError(null);
          }}
        >
          <div className="ow-modal__head">
            <h2 className="ow-modal__title">
              {composer === "reschedule"
                ? l("Reagendar com IA", "Reschedule with AI")
                : composer === "note"
                  ? l("Nova nota", "New note")
                  : l("Novo objetivo", "New goal")}
            </h2>
            <button
              type="button"
              className="ow-btn ow-btn--ghost ow-btn--icon-sm"
              aria-label={l("Fechar", "Close")}
              onClick={() => {
                setComposer(null);
                setReschedule(null);
                setPreviewError(null);
              }}
            >
              <X size={16} />
            </button>
          </div>

          {composer === "ai-goal" || composer === "manual" ? (
            <>
              <div className="ow-segmented ow-segmented--full" role="tablist">
                {(
                  [
                    { id: "ai-goal", label: l("Com IA", "With AI") },
                    { id: "manual", label: l("Manual", "Manual") },
                  ] as const
                ).map((mode) => {
                  const active = composer === mode.id;
                  return (
                    <button
                      key={mode.id}
                      type="button"
                      role="tab"
                      aria-selected={active}
                      className="ow-segmented__btn"
                      onClick={() => {
                        setComposer(mode.id);
                        setPreviewError(null);
                      }}
                    >
                      {active ? (
                        <motion.span
                          layoutId="ow-creator-tab"
                          className="ow-segmented__indicator"
                          transition={{ type: "spring", stiffness: 460, damping: 36 }}
                        />
                      ) : null}
                      <span className="ow-segmented__label">{mode.label}</span>
                    </button>
                  );
                })}
              </div>

              <div className="ow-field">
                <label className="ow-field__label" htmlFor="ow-goal-title">
                  {l("O que você quer realizar?", "What do you want to achieve?")}
                </label>
                <input
                  id="ow-goal-title"
                  type="text"
                  className="ow-input"
                  value={draft}
                  onChange={(event) => setDraft(event.target.value)}
                  placeholder={l("Ex.: Voltar a se mexer, organizar finanças...", "E.g. Get moving again, organize finances...")}
                  onKeyDown={(event) => {
                    if (event.key === "Enter" && composer === "ai-goal" && draft.trim().length >= 2) {
                      event.preventDefault();
                      void runBreakdown(draft, { intent: "create" });
                    }
                  }}
                />
              </div>

              {composer === "manual" ? (
                <>
                  <div className="ow-field">
                    <label className="ow-field__label" htmlFor="ow-first-step">
                      {l("Primeiro passo (opcional)", "First step (optional)")}
                    </label>
                    <input
                      id="ow-first-step"
                      type="text"
                      className="ow-input"
                      value={manualStepDraft}
                      onChange={(event) => setManualStepDraft(event.target.value)}
                      placeholder={l("Ex.: Separar tênis e garrafa de água", "E.g. Set out sneakers and water bottle")}
                    />
                  </div>
                  {manualStepDraft.trim() ? (
                    <div className="ow-field">
                      <label className="ow-field__label" htmlFor="ow-done-when">
                        {l("Pronto quando (opcional)", "Done when (optional)")}
                      </label>
                      <input
                        id="ow-done-when"
                        type="text"
                        className="ow-input"
                        value={manualDoneWhenDraft}
                        onChange={(event) => setManualDoneWhenDraft(event.target.value)}
                        placeholder={l("Critério simples de conclusão", "Simple completion criterion")}
                      />
                    </div>
                  ) : null}
                </>
              ) : null}

              <div className="ow-field">
                <label className="ow-field__label" htmlFor="ow-goal-deadline">
                  {l("Prazo (opcional)", "Deadline (optional)")}
                </label>
                <input
                  id="ow-goal-deadline"
                  type="date"
                  className="ow-input"
                  value={deadline}
                  onChange={(event) => setDeadline(event.target.value)}
                />
              </div>

              {previewError ? <div className="ow-preview-error">{previewError}</div> : null}

              <div className="ow-modal__foot">
                <button
                  type="button"
                  className="ow-btn ow-btn--ghost"
                  onClick={() => setComposer(null)}
                >
                  {l("Cancelar", "Cancel")}
                </button>
                {composer === "ai-goal" ? (
                  <button
                    type="button"
                    className="ow-btn ow-btn--primary"
                    disabled={busy !== null || draft.trim().length < 2}
                    onClick={() => void runBreakdown(draft, { intent: "create" })}
                  >
                    <Sparkles size={14} />
                    {busy === "preview" ? l("Gerando passos...", "Building steps...") : l("Gerar passos", "Generate steps")}
                  </button>
                ) : (
                  <button
                    type="button"
                    className="ow-btn ow-btn--primary"
                    disabled={busy !== null || draft.trim().length < 2}
                    onClick={() => void createManualGoal()}
                  >
                    {busy === "save" ? l("Criando...", "Creating...") : l("Criar objetivo", "Create goal")}
                  </button>
                )}
              </div>
            </>
          ) : composer === "note" ? (
            <>
              <div className="ow-field">
                <label className="ow-field__label" htmlFor="ow-note-modal">
                  {selected
                    ? l(`Nota em "${selected.title}"`, `Note in "${selected.title}"`)
                    : l("Escreva sua nota", "Write your note")}
                </label>
                <textarea
                  id="ow-note-modal"
                  className="ow-textarea"
                  rows={4}
                  value={draft}
                  onChange={(event) => setDraft(event.target.value)}
                  placeholder={l("Ideia, lembrete ou rascunho...", "Idea, reminder, or draft...")}
                />
              </div>
              <div className="ow-modal__foot">
                <button
                  type="button"
                  className="ow-btn ow-btn--ghost"
                  onClick={() => setComposer(null)}
                >
                  {l("Cancelar", "Cancel")}
                </button>
                <button
                  type="button"
                  className="ow-btn"
                  disabled={busy !== null || draft.trim().length < 2}
                  onClick={() => void runBreakdown(draft.trim().slice(0, 120), { note: draft, intent: "create" })}
                >
                  <Sparkles size={13.5} />
                  {busy === "preview" ? l("Gerando...", "Building...") : l("Virar objetivo", "Turn into goal")}
                </button>
                <button
                  type="button"
                  className="ow-btn ow-btn--primary"
                  disabled={busy !== null || !draft.trim() || !selected}
                  onClick={() => void saveNote(draft, true)}
                >
                  {busy === "note" ? l("Salvando...", "Saving...") : l("Salvar nota", "Save note")}
                </button>
              </div>
            </>
          ) : (
            <>
              <div className="ow-field">
                <label className="ow-field__label" htmlFor="ow-resched-input">
                  {l("Como prefere reorganizar as datas?", "How would you like to shift dates?")}
                </label>
                <textarea
                  id="ow-resched-input"
                  className="ow-textarea"
                  rows={3}
                  value={draft}
                  onChange={(event) => setDraft(event.target.value)}
                  placeholder={l("Ex.: Empurrar passos desta semana para segunda", "E.g. Push this week's steps to Monday")}
                />
              </div>

              {reschedule ? (
                <div className="ow-preview-list">
                  {reschedule.moves.length === 0 ? (
                    <p className="ow-muted-note">
                      {l("Nenhuma data precisou mudar.", "No dates needed to change.")}
                    </p>
                  ) : (
                    reschedule.moves.map((move) => (
                      <div key={move.actionId} className="ow-preview-item">
                        <div className="ow-preview-item__top">
                          <span className="ow-preview-item__title">{move.title}</span>
                          <span className="ow-preview-item__meta">
                            {formatShortDate(move.from) ?? "—"} → {formatShortDate(move.to) ?? move.to}
                          </span>
                        </div>
                      </div>
                    ))
                  )}
                </div>
              ) : null}

              <div className="ow-modal__foot">
                <button
                  type="button"
                  className="ow-btn ow-btn--ghost"
                  onClick={() => {
                    setComposer(null);
                    setReschedule(null);
                  }}
                >
                  {l("Cancelar", "Cancel")}
                </button>
                {reschedule && reschedule.moves.length > 0 ? (
                  <button
                    type="button"
                    className="ow-btn ow-btn--primary"
                    disabled={busy !== null}
                    onClick={() => void confirmReschedule()}
                  >
                    {busy === "save" ? l("Aplicando...", "Applying...") : l("Confirmar datas", "Confirm dates")}
                  </button>
                ) : (
                  <button
                    type="button"
                    className="ow-btn ow-btn--primary"
                    disabled={busy !== null || draft.trim().length < 3}
                    onClick={() => void runReschedulePreview(draft)}
                  >
                    {busy === "preview" ? l("Analisando...", "Analyzing...") : l("Ver proposta", "Preview shifts")}
                  </button>
                )}
              </div>
            </>
          )}
        </ObjectivesModal>
      ) : null}

      {/* AI Breakdown Preview Modal */}
      {preview ? (
        <ObjectivesModal
          label={preview.suggestedTitle || l("Revisar passos", "Review steps")}
          onClose={closePreview}
        >
          <div className="ow-modal__head">
            <h2 className="ow-modal__title">
              {previewIntent === "expand"
                ? l("Subpassos sugeridos", "Suggested sub-steps")
                : preview.suggestedTitle || previewContext?.title || l("Revisar passos", "Review steps")}
            </h2>
            <button
              type="button"
              className="ow-btn ow-btn--ghost ow-btn--icon-sm"
              aria-label={l("Fechar", "Close")}
              onClick={closePreview}
            >
              <X size={16} />
            </button>
          </div>

          {resolvedChoice ? (
            <div className="ow-preview-box">
              <p className="ow-preview-box__label">
                <Check size={12} style={{ display: "inline", marginRight: 4 }} />
                {resolvedChoice.title}: {resolvedChoice.chosenOption}
              </p>
            </div>
          ) : null}

          {preview.question ? (
            <div className="ow-preview-box">
              <p className="ow-preview-box__label">{preview.question}</p>
              <form
                style={{ display: "flex", gap: 6, alignItems: "center" }}
                onSubmit={(event) => {
                  event.preventDefault();
                  if (!previewContext || !clarificationDraft.trim()) return;
                  void runBreakdown(previewContext.title, {
                    note: previewContext.note,
                    objectiveId: previewContext.objectiveId,
                    parentGoalTitle: previewContext.parentGoalTitle,
                    intent: previewContext.mode,
                    completedActions: previewContext.completedActions,
                    clarificationAnswer: clarificationDraft,
                    keepResolvedChoice: resolvedChoice,
                  });
                }}
              >
                <input
                  type="text"
                  className="ow-input ow-input--sm"
                  value={clarificationDraft}
                  onChange={(event) => setClarificationDraft(event.target.value)}
                  placeholder={l("Responder (opcional)...", "Answer (optional)...")}
                />
                <button
                  type="submit"
                  className="ow-btn ow-btn--sm ow-btn--soft"
                  disabled={busy !== null || !clarificationDraft.trim()}
                >
                  {busy === "refine" ? l("Ajustando...", "Refining...") : l("Refinar", "Refine")}
                </button>
              </form>
            </div>
          ) : null}

          <div className="ow-preview-list">
            {previewSelectableTasks.map((task) => {
              const included = !excludedTaskIds.has(task.id);
              const picked = previewChoices[task.id] ?? task.chosenOption ?? null;
              const customKey = `preview-${task.id}`;
              const customOpen = customChoiceTarget === customKey;

              return (
                <div key={task.id} className="ow-preview-item" style={{ opacity: included ? 1 : 0.45 }}>
                  <div className="ow-preview-item__top">
                    <input
                      type="checkbox"
                      checked={included}
                      onChange={(event) => {
                        setExcludedTaskIds((prev) => {
                          const next = new Set(prev);
                          if (event.target.checked) next.delete(task.id);
                          else next.add(task.id);
                          return next;
                        });
                      }}
                      style={{ marginTop: 3, accentColor: "var(--ow-sage)" }}
                      aria-label={task.title}
                    />
                    <span className="ow-preview-item__title">{task.title}</span>
                    <span className="ow-preview-item__meta">
                      {formatCompactEffort(task.estimatedMinutes)}
                    </span>
                  </div>

                  {isChoiceAction(task) && task.options ? (
                    <div className="ow-choices" style={{ paddingLeft: 22 }}>
                      {task.options.map((opt) => {
                        const isPicked = picked?.toLowerCase() === opt.toLowerCase();
                        return (
                          <button
                            key={opt}
                            type="button"
                            className="ow-choice-btn"
                            aria-pressed={isPicked}
                            onClick={() =>
                              setPreviewChoices((prev) => {
                                const next = { ...prev };
                                if (isPicked) delete next[task.id];
                                else next[task.id] = opt;
                                return next;
                              })
                            }
                          >
                            {isPicked ? <Check size={12} strokeWidth={2.5} /> : null}
                            <span>{opt}</span>
                          </button>
                        );
                      })}
                      <button
                        type="button"
                        className="ow-choice-btn ow-choice-btn--dashed"
                        onClick={() => {
                          setCustomChoiceTarget(customOpen ? null : customKey);
                          setCustomChoiceDraft("");
                        }}
                      >
                        {l("Outra", "Other")}
                      </button>
                      {picked && previewContext ? (
                        <button
                          type="button"
                          className="ow-link-btn"
                          disabled={busy !== null}
                          onClick={() =>
                            void runBreakdown(previewContext.title, {
                              note: previewContext.note,
                              objectiveId: previewContext.objectiveId,
                              parentGoalTitle: previewContext.parentGoalTitle,
                              intent: previewContext.mode,
                              completedActions: previewContext.completedActions,
                              selectedChoice: { stepTitle: task.title, option: picked },
                              keepResolvedChoice: {
                                id: task.id,
                                title: task.title,
                                doneWhen: task.doneWhen || task.title,
                                options: task.options ?? [picked],
                                chosenOption: picked,
                              },
                            })
                          }
                        >
                          {busy === "refine"
                            ? l("Adaptando...", "Adapting...")
                            : l("Adaptar próximos passos", "Adapt next steps")}
                        </button>
                      ) : null}
                      {customOpen ? (
                        <form
                          className="ow-choice-custom"
                          onSubmit={(event) => {
                            event.preventDefault();
                            const clean = customChoiceDraft.trim().slice(0, 80);
                            if (!clean) return;
                            setPreviewChoices((prev) => ({ ...prev, [task.id]: clean }));
                            setCustomChoiceTarget(null);
                            setCustomChoiceDraft("");
                          }}
                        >
                          <input
                            type="text"
                            className="ow-input ow-input--sm"
                            value={customChoiceDraft}
                            onChange={(event) => setCustomChoiceDraft(event.target.value)}
                            placeholder={l("Sua opção...", "Your option...")}
                            autoFocus
                          />
                          <button type="submit" className="ow-btn ow-btn--sm ow-btn--primary">
                            {l("Ok", "Ok")}
                          </button>
                        </form>
                      ) : null}
                    </div>
                  ) : null}
                </div>
              );
            })}
          </div>

          {previewError ? <div className="ow-preview-error">{previewError}</div> : null}

          <div className="ow-modal__foot">
            {previewIntent === "create" ? (
              <button
                type="button"
                className="ow-btn ow-btn--ghost"
                onClick={() => {
                  const titleFallback = preview.suggestedTitle || draft;
                  closePreview();
                  setDraft(titleFallback);
                  setComposer("manual");
                }}
              >
                {l("Criar na mão", "Create manually")}
              </button>
            ) : null}
            <button type="button" className="ow-btn" onClick={closePreview}>
              {l("Cancelar", "Cancel")}
            </button>
            <button
              type="button"
              className="ow-btn ow-btn--primary"
              disabled={busy !== null}
              onClick={() => {
                if (previewIntent === "expand") void confirmExpand();
                else if (previewIntent === "replace") void confirmBreakdownOnSelected();
                else void confirmCreate();
              }}
            >
              {busy === "save"
                ? l("Salvando...", "Saving...")
                : previewIntent === "expand"
                  ? l("Adicionar passos", "Add steps")
                  : previewIntent === "replace"
                    ? l("Aplicar passos", "Apply steps")
                    : l("Criar objetivo", "Create goal")}
            </button>
          </div>
        </ObjectivesModal>
      ) : null}

      {/* Animated Start / Flow Focus Modal */}
      <TaskFlowRunModal
        task={activeFocusTask}
        onClose={() => setActiveFocusTask(null)}
        onComplete={async (task) => {
          const targetGoalId = activeFocusTask?.goalId;
          setActiveFocusTask(null);
          if (targetGoalId == null) return;
          const goal = goals.find((item) => String(item.id) === String(targetGoalId));
          const sub = goal?.subtasks.find((item) => String(item.id) === String(task.id));
          if (goal && sub && !sub.done) {
            await handleToggleStep(goal, String(sub.id), false);
          }
        }}
      />
    </div>
  );
}
