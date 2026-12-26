import {
  inspectGoalForLegacyMetaTasks,
  isMetaTaskTitle,
  type LegacyBreakdownSummary,
} from "../../../../backend/src/lib/meta-task-guard";
import type { Goal, GoalNote, SubGoal } from "../../features/aura/types";

export { isMetaTaskTitle, type LegacyBreakdownSummary };

export type ComposerMode = "ai-goal" | "note" | "reschedule" | "manual" | null;

export type TreeNode = {
  id: string;
  title: string;
  level: 1 | 2 | 3;
  done: boolean;
  estimatedMinutes: number;
  scheduledFor?: string | null;
  doneWhen?: string | null;
  conflict: boolean;
  actionId?: string;
  stepKind?: "action" | "choice";
  options?: string[];
  chosenOption?: string | null;
  children: TreeNode[];
};

export type PreviewTask = {
  id: string;
  title: string;
  doneWhen: string;
  estimatedMinutes: number;
  effortSize: "small" | "medium" | "large";
  level: 1 | 2 | 3;
  milestoneId?: string;
  parentId?: string | null;
  basedOn: "stated" | "inferred";
  stepKind?: "action" | "choice";
  options?: string[];
  chosenOption?: string | null;
};

const EFFORT_MINUTES = { small: 25, medium: 60, large: 120 } as const;

export function effortToMinutes(effort?: SubGoal["effortSize"]): number {
  return EFFORT_MINUTES[effort ?? "small"];
}

export function isChoiceAction(
  item: { stepKind?: "action" | "choice"; options?: string[] } | null | undefined,
): boolean {
  if (!item) return false;
  return Array.isArray(item.options) && item.options.length >= 2;
}

export function inspectLegacyGoal(
  goal: Pick<Goal, "title" | "subtasks">,
): LegacyBreakdownSummary {
  return inspectGoalForLegacyMetaTasks(goal.title, goal.subtasks ?? []);
}

export function readWideLayout(query?: { matches: boolean } | null): boolean {
  return Boolean(query?.matches);
}

export function pickActiveGoal<T extends { id: string | number }>(
  active: T[],
  selectedId?: string | number | null,
  focusedId?: string | number | null,
): T | null {
  const wanted = selectedId ?? focusedId ?? null;
  if (wanted != null) {
    const match = active.find((goal) => String(goal.id) === String(wanted));
    if (match) return match;
  }
  return active[0] ?? null;
}

export function isAiBrokenDown(goal: Pick<Goal, "pathStatus" | "subtasks">): boolean {
  return goal.pathStatus === "ready" && (goal.subtasks ?? []).some((action) => action.aiGenerated);
}

export function readComposerMode(state: unknown): { mode: ComposerMode; noteDraft: string; openGoalId: string | number | null } {
  if (!state || typeof state !== "object") return { mode: null, noteDraft: "", openGoalId: null };
  const value = state as {
    composer?: unknown;
    noteDraft?: unknown;
    openGoalId?: unknown;
    objectiveId?: unknown;
  };
  const mode = value.composer === "ai-goal" || value.composer === "note" || value.composer === "reschedule" || value.composer === "manual"
    ? value.composer
    : null;
  const openGoalId = typeof value.openGoalId === "string" || typeof value.openGoalId === "number"
    ? value.openGoalId
    : typeof value.objectiveId === "string" || typeof value.objectiveId === "number"
      ? value.objectiveId
      : null;
  return {
    mode,
    noteDraft: typeof value.noteDraft === "string" ? value.noteDraft : "",
    openGoalId,
  };
}

export function resolveNotes(goal: Goal): GoalNote[] {
  if (Array.isArray(goal.notes) && goal.notes.length > 0) return goal.notes;
  const text = (goal.description ?? "").trim();
  if (!text) return [];
  return [{ id: `desc-${goal.id}`, content: text, createdAt: new Date(0).toISOString(), source: "manual" }];
}

export function dayLoadConflicts(actions: SubGoal[]): Set<string> {
  const byDay = new Map<string, SubGoal[]>();
  for (const action of actions) {
    if (action.done || !action.scheduledFor) continue;
    const list = byDay.get(action.scheduledFor) ?? [];
    list.push(action);
    byDay.set(action.scheduledFor, list);
  }
  const flagged = new Set<string>();
  for (const list of byDay.values()) {
    const heavy = list.filter((action) => action.effortSize === "medium" || action.effortSize === "large");
    if (heavy.length >= 2) heavy.forEach((action) => flagged.add(String(action.id)));
  }
  return flagged;
}

export function buildTaskTree(goal: Goal): TreeNode[] {
  const actions = [...(goal.subtasks ?? [])].sort((left, right) => (left.order ?? 0) - (right.order ?? 0));
  const conflicts = dayLoadConflicts(actions);
  const milestones = [...(goal.milestones ?? [])].sort((left, right) => left.order - right.order);
  const byParent = new Map<string, SubGoal[]>();
  for (const action of actions) {
    if (!action.parentId) continue;
    const list = byParent.get(String(action.parentId)) ?? [];
    list.push(action);
    byParent.set(String(action.parentId), list);
  }

  const toActionNode = (action: SubGoal, level: 2 | 3): TreeNode => ({
    id: String(action.id),
    title: action.title,
    level,
    done: action.done,
    estimatedMinutes: effortToMinutes(action.effortSize),
    scheduledFor: action.scheduledFor,
    doneWhen: action.doneWhen,
    conflict: conflicts.has(String(action.id)),
    actionId: String(action.id),
    ...(isChoiceAction(action)
      ? {
          stepKind: "choice" as const,
          options: action.options,
          chosenOption: action.chosenOption ?? null,
        }
      : action.stepKind
        ? { stepKind: action.stepKind }
        : {}),
    children: (byParent.get(String(action.id)) ?? []).map((child) => toActionNode(child, 3)),
  });

  if (milestones.length === 0) {
    return actions
      .filter((action) => !action.parentId)
      .map((action) => toActionNode(action, 2));
  }

  const milestoneIds = new Set(milestones.map((milestone) => milestone.id));
  const milestoneNodes: TreeNode[] = milestones.map((milestone) => ({
    id: milestone.id,
    title: milestone.title,
    level: 1 as const,
    done: false,
    estimatedMinutes: 60,
    doneWhen: milestone.doneWhen,
    conflict: false,
    children: actions
      .filter((action) => action.milestoneId === milestone.id && !action.parentId)
      .map((action) => toActionNode(action, 2)),
  }));

  const unlinkedActions = actions
    .filter((action) => !action.parentId && (!action.milestoneId || !milestoneIds.has(action.milestoneId)))
    .map((action) => toActionNode(action, 2));

  return [...milestoneNodes, ...unlinkedActions];
}

export function countGoalProgress(goal: Pick<Goal, "subtasks" | "completedPct">): {
  done: number;
  total: number;
  pct: number;
} {
  const subtasks = goal.subtasks ?? [];
  const total = subtasks.length;
  if (total === 0) {
    return { done: 0, total: 0, pct: Math.max(0, Math.min(100, Math.round(goal.completedPct ?? 0))) };
  }
  const done = subtasks.filter((item) => item.done).length;
  return { done, total, pct: Math.round((done / total) * 100) };
}

export function pickNextAction(goal: Pick<Goal, "subtasks">): SubGoal | null {
  const actions = [...(goal.subtasks ?? [])].sort((left, right) => (left.order ?? 0) - (right.order ?? 0));
  const pending = actions.filter((action) => !action.done);
  if (pending.length === 0) return null;

  const parentsWithOpenChildren = new Set(
    pending.filter((action) => action.parentId).map((action) => String(action.parentId)),
  );
  const leaves = pending.filter((action) => !parentsWithOpenChildren.has(String(action.id)));
  const candidates = leaves.length > 0 ? leaves : pending;

  const scheduled = candidates
    .filter((action) => typeof action.scheduledFor === "string" && action.scheduledFor.length >= 10)
    .sort((left, right) => (left.scheduledFor ?? "").localeCompare(right.scheduledFor ?? ""));

  return scheduled[0] ?? candidates[0] ?? null;
}

export type MappedPreviewSubgoal = {
  id: string;
  title: string;
  done: boolean;
  milestoneId: string | null;
  parentId: string | null;
  doneWhen: string;
  effortSize: "small" | "medium" | "large";
  aiGenerated: boolean;
  basedOn: "stated" | "inferred";
  stepKind?: "action" | "choice";
  options?: string[];
  chosenOption?: string | null;
  order: number;
};

export function previewToSubgoals(
  tasks: PreviewTask[],
  selectedChoices?: Record<string, string>,
): MappedPreviewSubgoal[] {
  return tasks
    .filter((task) => task.level !== 1)
    .map((task, index) => {
      const picked = selectedChoices?.[task.id]?.trim() || task.chosenOption?.trim() || null;
      const choice = isChoiceAction(task);
      return {
        id: task.id,
        title: task.title,
        done: Boolean(choice && picked),
        milestoneId: task.milestoneId ?? null,
        parentId: task.level === 3 ? task.parentId ?? null : null,
        doneWhen: task.doneWhen || task.title,
        effortSize: task.effortSize,
        aiGenerated: true,
        basedOn: task.basedOn,
        ...(choice
          ? {
              stepKind: "choice" as const,
              options: task.options,
              chosenOption: picked,
            }
          : { stepKind: "action" as const }),
        order: index,
      };
    });
}

// The strict write contract uses array position for order; preview order is
// read metadata. Keep its sequence without sending the read-only field.
export function previewToWriteSubgoals<T extends { order: number }>(subgoals: T[]) {
  return [...subgoals]
    .sort((left, right) => left.order - right.order)
    .map(({ order: _order, ...action }) => action);
}

export type GoalStatusFilter = "active" | "paused" | "completed";

export function isGoalCompleted(goal: Pick<Goal, "completedPct" | "subtasks">): boolean {
  const subtasks = goal.subtasks ?? [];
  if (subtasks.length > 0) {
    return subtasks.every((item) => item.done);
  }
  return (goal.completedPct ?? 0) >= 100;
}

export function partitionGoalsByStatus<T extends Pick<Goal, "completedPct" | "subtasks" | "pausedAt">>(
  goals: readonly T[],
): { active: T[]; paused: T[]; completed: T[] } {
  const active: T[] = [];
  const paused: T[] = [];
  const completed: T[] = [];
  for (const item of goals) {
    if (isGoalCompleted(item)) {
      completed.push(item);
    } else if (item.pausedAt) {
      paused.push(item);
    } else {
      active.push(item);
    }
  }
  return { active, paused, completed };
}

export function computeRemainingMinutes(goal: Pick<Goal, "subtasks">): number {
  const pending = (goal.subtasks ?? []).filter((action) => !action.done);
  if (pending.length === 0) return 0;
  const parentsWithOpenChildren = new Set(
    pending.filter((action) => action.parentId).map((action) => String(action.parentId)),
  );
  const leaves = pending.filter((action) => !parentsWithOpenChildren.has(String(action.id)));
  return (leaves.length > 0 ? leaves : pending).reduce(
    (sum, action) => sum + effortToMinutes(action.effortSize),
    0,
  );
}

export function formatDurationShort(totalMinutes: number): string {
  const clean = Math.max(0, Math.round(totalMinutes));
  if (clean === 0) return "0 min";
  if (clean < 60) return `${clean} min`;
  const hours = Math.floor(clean / 60);
  const mins = clean % 60;
  return mins === 0 ? `${hours}h` : `${hours}h ${mins}min`;
}

export type EnergyMatchedAction = {
  action: SubGoal;
  matchKind: "light" | "choice" | "balanced" | "deep" | "next";
  reasonPt: string;
  reasonEn: string;
};

export function pickEnergyMatchedAction(
  goal: Pick<Goal, "subtasks">,
  energy?: number | null,
): EnergyMatchedAction | null {
  const actions = [...(goal.subtasks ?? [])].sort((left, right) => (left.order ?? 0) - (right.order ?? 0));
  const pending = actions.filter((action) => !action.done);
  if (pending.length === 0) return null;

  const parentsWithOpenChildren = new Set(
    pending.filter((action) => action.parentId).map((action) => String(action.parentId)),
  );
  const leaves = pending.filter((action) => !parentsWithOpenChildren.has(String(action.id)));
  const candidates = leaves.length > 0 ? leaves : pending;

  const hasEnergy = typeof energy === "number" && Number.isFinite(energy) && energy >= 1 && energy <= 10;
  // Evidência específica, nunca genérica: o motivo cita a energia registrada,
  // a duração estimada do passo escolhido e quantos passos seguem abertos.
  const openCount = candidates.length;
  const openPt = openCount === 1 ? "1 passo aberto" : `${openCount} passos abertos`;
  const openEn = openCount === 1 ? "1 open step" : `${openCount} open steps`;
  const dur = (item: SubGoal) => formatDurationShort(effortToMinutes(item.effortSize));

  if (!hasEnergy) {
    const fallback = pickNextAction(goal) ?? candidates[0];
    return {
      action: fallback,
      matchKind: "next",
      reasonPt: `Sem energia registrada hoje · próximo de ${openPt}, ~${dur(fallback)}`,
      reasonEn: `No energy logged today · next of ${openEn}, ~${dur(fallback)}`,
    };
  }

  if (energy <= 4) {
    const quickChoice = candidates.find((item) => isChoiceAction(item) && !item.chosenOption);
    if (quickChoice) {
      const hasLarger = candidates.some(
        (item) => effortToMinutes(item.effortSize) > effortToMinutes(quickChoice.effortSize),
      );
      return {
        action: quickChoice,
        matchKind: "choice",
        reasonPt: `Energia ${energy}/10 · decisão de ~${dur(quickChoice)}${hasLarger ? " antes dos passos maiores" : ""} (${openPt})`,
        reasonEn: `Energy ${energy}/10 · a ~${dur(quickChoice)} decision${hasLarger ? " before the bigger steps" : ""} (${openEn})`,
      };
    }
    const lightStep = candidates.find((item) => (item.effortSize ?? "small") === "small");
    if (lightStep) {
      const lightCount = candidates.filter((item) => (item.effortSize ?? "small") === "small").length;
      return {
        action: lightStep,
        matchKind: "light",
        reasonPt: `Energia ${energy}/10 · ${lightCount === 1 ? "o passo mais leve" : "um dos passos mais leves"} aberto, ~${dur(lightStep)} de ${openPt}`,
        reasonEn: `Energy ${energy}/10 · ${lightCount === 1 ? "the lightest open step" : "one of the lightest open steps"}, ~${dur(lightStep)} of ${openEn}`,
      };
    }
  }

  if (energy >= 7) {
    const deepStep = candidates.find((item) => item.effortSize === "large" || item.effortSize === "medium");
    if (deepStep) {
      return {
        action: deepStep,
        matchKind: "deep",
        reasonPt: `Energia ${energy}/10 · dá para encarar este passo de ~${dur(deepStep)} agora (${openPt})`,
        reasonEn: `Energy ${energy}/10 · you can take on this ~${dur(deepStep)} step now (${openEn})`,
      };
    }
    const first = pickNextAction(goal) ?? candidates[0];
    return {
      action: first,
      matchKind: "deep",
      reasonPt: `Energia ${energy}/10 · só restam passos de ~${dur(first)}; este é o próximo de ${openPt}`,
      reasonEn: `Energy ${energy}/10 · only ~${dur(first)} steps remain; this is next of ${openEn}`,
    };
  }

  const balancedChoice = candidates.find((item) => isChoiceAction(item) && !item.chosenOption);
  if (balancedChoice) {
    return {
      action: balancedChoice,
      matchKind: "choice",
      reasonPt: `Energia ${energy}/10 · decidir isto (~${dur(balancedChoice)}) destrava ${openCount > 1 ? `os outros ${openCount - 1} passos` : "o caminho"}`,
      reasonEn: `Energy ${energy}/10 · deciding this (~${dur(balancedChoice)}) unlocks ${openCount > 1 ? `the other ${openCount - 1} steps` : "the path"}`,
    };
  }
  const balanced = candidates.find((item) => item.effortSize !== "large") ?? pickNextAction(goal) ?? candidates[0];
  const isLarge = balanced.effortSize === "large";
  return {
    action: balanced,
    matchKind: "balanced",
    reasonPt: isLarge
      ? `Energia ${energy}/10 · mesmo sendo passo grande (~${dur(balanced)}), é o próximo de ${openPt}`
      : `Energia ${energy}/10 · passo de ~${dur(balanced)}, abaixo do esforço grande (${openPt})`,
    reasonEn: isLarge
      ? `Energy ${energy}/10 · even as a large step (~${dur(balanced)}), it is next of ${openEn}`
      : `Energy ${energy}/10 · a ~${dur(balanced)} step, below large effort (${openEn})`,
  };
}

export function splitTreeByCompletion(nodes: readonly TreeNode[]): {
  pendingNodes: TreeNode[];
  completedItems: TreeNode[];
  completedCount: number;
} {
  const completedItems: TreeNode[] = [];

  const filterPending = (list: readonly TreeNode[]): TreeNode[] => {
    const out: TreeNode[] = [];
    for (const node of list) {
      if (node.level === 1) {
        const openChildren = filterPending(node.children);
        if (openChildren.length > 0) {
          out.push({ ...node, children: openChildren });
        }
        continue;
      }

      const openChildren = filterPending(node.children);
      if (node.done && openChildren.length === 0) {
        completedItems.push({ ...node, children: [] });
        continue;
      }
      out.push({ ...node, children: openChildren });
    }
    return out;
  };

  const pendingNodes = filterPending(nodes);
  return {
    pendingNodes,
    completedItems,
    completedCount: completedItems.length,
  };
}
