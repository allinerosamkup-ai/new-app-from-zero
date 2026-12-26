// Objetivo rápido a partir do botão central: a pessoa fala ou escreve do
// jeito dela, a IA monta (preview-breakdown) e ela confirma em 1 toque.
// Helpers puros — o componente só orquestra voz, rede e navegação.
import { energyCost, type EnergyCost } from "./state-report.helpers";

export type QuickObjectivePreview = {
  suggestedTitle?: string | null;
  resultDefinition?: string | null;
  currentReality?: string | null;
  question?: string | null;
  tasks?: Array<{
    id: string;
    title: string;
    doneWhen?: string;
    level?: number;
    milestoneId?: string | null;
    parentId?: string | null;
    effortSize?: "small" | "medium" | "large";
    estimatedMinutes?: number;
    basedOn?: "stated" | "inferred";
    stepKind?: "action" | "choice";
    options?: string[];
    chosenOption?: string | null;
  }>;
  suggestedSubgoals?: Array<Record<string, unknown> & { title?: string; doneWhen?: string }>;
};

export function buildPreviewRequest(text: string, locale: string) {
  const clean = text.trim();
  return {
    // Contrato existente: title ≤ 300, note ≤ 4000. Fala livre vai inteira
    // na nota; o título é só a semente para a IA montar o objetivo.
    title: clean.slice(0, 300),
    note: clean.slice(0, 4000),
    locale,
  };
}

export type PreviewStep = { title: string; doneWhen: string; cost: EnergyCost };

export function previewSteps(
  preview: QuickObjectivePreview | null | undefined,
): PreviewStep[] {
  if (!preview) return [];
  const taskByTitle = new Map(
    (preview.tasks ?? []).map((task) => [task.title?.trim().toLowerCase(), task]),
  );
  const fromSubgoals = (preview.suggestedSubgoals ?? [])
    .filter((item) => typeof item?.title === "string" && item.title.trim().length > 0)
    .map((item) => {
      const task = taskByTitle.get(String(item.title).trim().toLowerCase());
      return {
        title: String(item.title).trim(),
        doneWhen: typeof item.doneWhen === "string" && item.doneWhen.trim() ? item.doneWhen.trim() : String(item.title).trim(),
        cost: energyCost(
          (item.effortSize as string | undefined) ?? task?.effortSize,
          (item.estimatedMinutes as number | undefined) ?? task?.estimatedMinutes,
        ),
      };
    });
  if (fromSubgoals.length > 0) return fromSubgoals;
  return (preview.tasks ?? [])
    .filter((task) => task.level !== 1 && task.title?.trim())
    .map((task) => ({
      title: task.title.trim(),
      doneWhen: task.doneWhen?.trim() || task.title.trim(),
      cost: energyCost(task.effortSize, task.estimatedMinutes),
    }));
}

export function previewEnergyTotal(steps: PreviewStep[]): EnergyCost {
  const minutes = steps.reduce((sum, step) => sum + step.cost.minutes, 0);
  return { minutes, level: minutes >= 150 ? "pesado" : minutes >= 60 ? "medio" : "leve" };
}

function writeSubgoals(preview: QuickObjectivePreview) {
  const suggested = (preview.suggestedSubgoals ?? []).filter(
    (item) => typeof item?.title === "string" && item.title.trim().length > 0,
  );
  if (suggested.length > 0) {
    return suggested.map((item, index) => {
      const { order: _order, ...rest } = item as Record<string, unknown> & { order?: unknown };
      return {
        id: typeof rest.id === "string" ? rest.id : `quick-${index}`,
        title: String(rest.title).trim(),
        done: false,
        milestoneId: (rest.milestoneId as string | null | undefined) ?? null,
        parentId: (rest.parentId as string | null | undefined) ?? null,
        doneWhen: typeof rest.doneWhen === "string" && rest.doneWhen.trim() ? rest.doneWhen : String(rest.title).trim(),
        effortSize: (rest.effortSize as string | undefined) ?? "small",
        aiGenerated: true,
        basedOn: (rest.basedOn as string | undefined) ?? "inferred",
        ...(rest.stepKind === "choice"
          ? { stepKind: "choice", options: rest.options, chosenOption: rest.chosenOption ?? null }
          : { stepKind: "action" }),
      };
    });
  }
  return (preview.tasks ?? [])
    .filter((task) => task.level !== 1 && task.title?.trim())
    .map((task, index) => ({
      id: task.id || `quick-${index}`,
      title: task.title.trim(),
      done: false,
      milestoneId: task.milestoneId ?? null,
      parentId: task.level === 3 ? task.parentId ?? null : null,
      doneWhen: task.doneWhen?.trim() || task.title.trim(),
      effortSize: task.effortSize ?? "small",
      aiGenerated: true,
      basedOn: task.basedOn ?? "inferred",
      ...(task.stepKind === "choice"
        ? { stepKind: "choice", options: task.options, chosenOption: task.chosenOption ?? null }
        : { stepKind: "action" }),
    }));
}

export function buildCreateObjectivePayload(
  text: string,
  preview: QuickObjectivePreview | null,
  locale: string,
  now: Date = new Date(),
) {
  const clean = text.trim();
  const title = (preview?.suggestedTitle?.trim() || clean).slice(0, 300);
  return {
    title,
    locale,
    ...(preview?.resultDefinition ? { resultDefinition: preview.resultDefinition } : {}),
    ...(preview?.currentReality ? { currentReality: preview.currentReality } : {}),
    subgoals: preview ? writeSubgoals(preview) : [],
    notes: clean
      ? [{ id: `quick-origin-${now.getTime()}`, content: clean.slice(0, 2000), createdAt: now.toISOString(), source: "origin" }]
      : [],
  };
}
