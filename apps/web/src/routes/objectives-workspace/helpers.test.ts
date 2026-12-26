import { describe, expect, it } from "vitest";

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
  isMetaTaskTitle,
  partitionGoalsByStatus,
  pickActiveGoal,
  pickEnergyMatchedAction,
  pickNextAction,
  previewToSubgoals,
  readComposerMode,
  readWideLayout,
  resolveNotes,
  splitTreeByCompletion,
} from "./helpers";
import type { Goal } from "../../features/aura/types";

const goal = (partial: Partial<Goal> = {}): Goal => ({
  id: "g1",
  title: "Lançar app",
  progress: "",
  completedPct: 0,
  subtasks: [],
  ...partial,
});

describe("objectives workspace helpers", () => {
  it("keeps desktop split only after matchMedia agrees", () => {
    expect(readWideLayout({ matches: true })).toBe(true);
    expect(readWideLayout({ matches: false })).toBe(false);
  });

  it("drops paused ids and follows the focused goal", () => {
    const active = [{ id: "walk" }, { id: "desk" }];
    expect(pickActiveGoal(active, "desk")?.id).toBe("desk");
    expect(pickActiveGoal(active, "paused")?.id).toBe("walk");
  });

  it("builds L1 milestones with L2 actions, L3 children, and quick-choice fields", () => {
    const tree = buildTaskTree(goal({
      milestones: [{ id: "m1", title: "Preparar", order: 0, doneWhen: "pronto" }],
      subtasks: [
        {
          id: "a1",
          title: "Escolher uma atividade física",
          done: false,
          milestoneId: "m1",
          effortSize: "small",
          doneWhen: "atividade escolhida",
          stepKind: "choice",
          options: ["Caminhada", "Academia", "Pilates ou yoga"],
          chosenOption: "Caminhada",
        },
        { id: "a2", title: "Anexar prints", done: false, parentId: "a1", effortSize: "medium", doneWhen: "prints na pasta" },
      ],
    }));
    expect(tree[0]?.level).toBe(1);
    expect(tree[0]?.children[0]?.level).toBe(2);
    expect(tree[0]?.children[0]?.stepKind).toBe("choice");
    expect(tree[0]?.children[0]?.options).toEqual(["Caminhada", "Academia", "Pilates ou yoga"]);
    expect(tree[0]?.children[0]?.chosenOption).toBe("Caminhada");
    expect(tree[0]?.children[0]?.children[0]?.level).toBe(3);
    expect(tree[0]?.children[0]?.children[0]?.estimatedMinutes).toBe(60);
    expect(effortToMinutes("large")).toBe(120);
  });

  it("marks AI-broken-down goals and maps preview tasks with quick choices", () => {
    expect(isAiBrokenDown(goal({ pathStatus: "ready", subtasks: [{ id: "a", title: "x", done: false, aiGenerated: true }] }))).toBe(true);
    const mapped = previewToSubgoals(
      [
        { id: "m1", title: "Etapa", doneWhen: "ok", estimatedMinutes: 60, effortSize: "medium", level: 1, basedOn: "inferred" },
        {
          id: "a1",
          title: "Escolher atividade",
          doneWhen: "atividade definida",
          estimatedMinutes: 10,
          effortSize: "small",
          level: 2,
          milestoneId: "m1",
          basedOn: "inferred",
          stepKind: "choice",
          options: ["Caminhada", "Pilates"],
        },
        { id: "a2", title: "Separar tênis", doneWhen: "tênis visível", estimatedMinutes: 10, effortSize: "small", level: 2, milestoneId: "m1", basedOn: "inferred" },
      ],
      { a1: "Caminhada" },
    );
    expect(mapped.map((item) => item.title)).toEqual(["Escolher atividade", "Separar tênis"]);
    expect(mapped[0]?.chosenOption).toBe("Caminhada");
    expect(mapped[0]?.done).toBe(true);
    expect(mapped[1]?.done).toBe(false);
    expect(isChoiceAction(mapped[0])).toBe(true);
    expect(isChoiceAction(mapped[1])).toBe(false);
  });

  it("reads composer deep-links and falls back description to a note", () => {
    expect(readComposerMode({ composer: "ai-goal", noteDraft: "curso" }).mode).toBe("ai-goal");
    expect(resolveNotes(goal({ description: "Ideia solta" }))[0]?.content).toBe("Ideia solta");
  });

  it("keeps unlinked manual actions visible alongside milestones", () => {
    const tree = buildTaskTree(goal({
      milestones: [{ id: "m1", title: "Etapa 1", order: 0, doneWhen: "pronto" }],
      subtasks: [
        { id: "a1", title: "Passo da etapa", done: false, milestoneId: "m1", effortSize: "small" },
        { id: "a2", title: "Passo manual solto", done: false, milestoneId: null, effortSize: "small" },
      ],
    }));
    expect(tree.map((node) => node.title)).toEqual(["Etapa 1", "Passo manual solto"]);
  });

  it("picks the earliest scheduled unfinished leaf as next action and counts progress", () => {
    const sample = goal({
      subtasks: [
        { id: "p1", title: "Pai", done: false, order: 0 },
        { id: "c1", title: "Filho concluído", done: true, parentId: "p1", order: 1 },
        { id: "c2", title: "Filho pendente", done: false, parentId: "p1", order: 2, scheduledFor: "2026-12-10" },
        { id: "c3", title: "Passo mais cedo", done: false, order: 3, scheduledFor: "2026-12-06" },
      ],
    });
    expect(pickNextAction(sample)?.id).toBe("c3");
    expect(countGoalProgress(sample)).toEqual({ done: 1, total: 4, pct: 25 });
  });

  it("rejects bureaucratic meta-tasks and flags legacy saved goals while ignoring completed ones", () => {
    const badSteps = [
      "Escreva o que você gostaria de voltar a se mexer",
      "Registre o que foi feito",
      "Escreva o que você está fazendo",
      "Escreva o que você vai fazer",
      "Escreva o resultado que fará ter uma manhã que caiba na sua energia",
      "Escreva o resultado esperado",
      "Identifique o que está disponível",
      "Registrar que completou a atividade",
      "Anote seus próximos passos",
    ];
    for (const bad of badSteps) {
      expect(isMetaTaskTitle(bad, "Voltar a se mexer")).toBe(true);
    }

    const goodSteps = [
      "Escolher um esporte ou atividade física",
      "Se inscrever em uma aula experimental",
      "Separar roupa confortável e tênis na véspera",
      "Listar os itens essenciais para comprar no mercado",
      "Abrir o app do banco e anotar o saldo atual",
    ];
    for (const good of goodSteps) {
      expect(isMetaTaskTitle(good, "Voltar a se mexer")).toBe(false);
    }

    expect(isMetaTaskTitle("Escrever a introdução com 3 parágrafos", "Escrever capítulo 1 do relatório")).toBe(false);
    expect(isMetaTaskTitle("Escreva o resultado esperado do relatório", "Escrever capítulo 1 do relatório")).toBe(true);

    const legacy = inspectLegacyGoal(
      goal({
        title: "Voltar a se mexer",
        subtasks: [
          { id: "d1", title: "Registre o que foi feito", done: true },
          { id: "o1", title: "Escreva o que você gostaria de voltar a se mexer", done: false },
          { id: "o2", title: "Identifique o que está disponível", done: false },
          { id: "o3", title: "Separar tênis", done: false },
        ],
      }),
    );
    expect(legacy.hasLegacyMetaTasks).toBe(true);
    expect(legacy.legacyCount).toBe(2);
    expect(legacy.openCount).toBe(3);
  });

  it("partitions goals into active, paused, and completed buckets", () => {
    const active = goal({
      id: "a",
      completedPct: 50,
      subtasks: [
        { id: "a1", title: "Feito", done: true },
        { id: "a2", title: "Aberto", done: false },
      ],
    });
    const paused = goal({
      id: "p",
      pausedAt: "2026-12-01T10:00:00.000Z",
      completedPct: 0,
      subtasks: [{ id: "p1", title: "Aberto", done: false }],
    });
    const doneBySteps = goal({
      id: "c1",
      pausedAt: "2026-12-01T10:00:00.000Z",
      completedPct: 90,
      subtasks: [{ id: "c1s", title: "Feito", done: true }],
    });
    const doneByPct = goal({ id: "c2", completedPct: 100, subtasks: [] });

    expect(isGoalCompleted(doneBySteps)).toBe(true);
    expect(isGoalCompleted(doneByPct)).toBe(true);
    expect(isGoalCompleted(active)).toBe(false);

    const groups = partitionGoalsByStatus([active, paused, doneBySteps, doneByPct]);
    expect(groups.active.map((g) => g.id)).toEqual(["a"]);
    expect(groups.paused.map((g) => g.id)).toEqual(["p"]);
    expect(groups.completed.map((g) => g.id)).toEqual(["c1", "c2"]);
  });

  it("computes remaining duration without double-counting parent wrappers and formats concisely", () => {
    const sample = goal({
      subtasks: [
        { id: "done", title: "Concluído", done: true, effortSize: "large" },
        { id: "parent", title: "Bloco", done: false, effortSize: "large" },
        { id: "child1", title: "Sub 1", done: false, parentId: "parent", effortSize: "small" },
        { id: "child2", title: "Sub 2", done: false, parentId: "parent", effortSize: "medium" },
      ],
    });
    expect(computeRemainingMinutes(sample)).toBe(85);
    expect(formatDurationShort(0)).toBe("0 min");
    expect(formatDurationShort(25)).toBe("25 min");
    expect(formatDurationShort(60)).toBe("1h");
    expect(formatDurationShort(85)).toBe("1h 25min");
  });

  it("picks the best pending action for the user's current energy level", () => {
    const sample = goal({
      subtasks: [
        { id: "big", title: "Escrever capítulo", done: false, order: 0, effortSize: "large" },
        { id: "light", title: "Separar tênis", done: false, order: 1, effortSize: "small" },
        {
          id: "pick",
          title: "Escolher treino",
          done: false,
          order: 2,
          effortSize: "small",
          stepKind: "choice",
          options: ["Caminhada", "Yoga"],
        },
      ],
    });

    expect(pickEnergyMatchedAction(sample, 3)?.action.id).toBe("pick");
    expect(pickEnergyMatchedAction(sample, 3)?.matchKind).toBe("choice");

    const withoutChoice = goal({
      subtasks: sample.subtasks.filter((s) => s.id !== "pick"),
    });
    expect(pickEnergyMatchedAction(withoutChoice, 2)?.action.id).toBe("light");
    expect(pickEnergyMatchedAction(withoutChoice, 2)?.matchKind).toBe("light");
    expect(pickEnergyMatchedAction(withoutChoice, 8)?.action.id).toBe("big");
    expect(pickEnergyMatchedAction(withoutChoice, 8)?.matchKind).toBe("deep");
    expect(pickEnergyMatchedAction(withoutChoice, 5)?.action.id).toBe("light");
    expect(pickEnergyMatchedAction(withoutChoice, null)?.matchKind).toBe("next");
    // Evidência específica: energia, duração do passo e passos abertos reais.
    expect(pickEnergyMatchedAction(sample, 3)?.reasonPt).toContain("Energia 3/10");
    expect(pickEnergyMatchedAction(sample, 3)?.reasonPt).toContain("~25 min");
    expect(pickEnergyMatchedAction(withoutChoice, 8)?.reasonPt).toContain("Energia 8/10");
    expect(pickEnergyMatchedAction(withoutChoice, 8)?.reasonPt).toContain("~2h");
    expect(pickEnergyMatchedAction(withoutChoice, null)?.reasonPt).toContain("2 passos abertos");
  });

  it("splits completed leaves out of the active tree and hides fully finished milestones", () => {
    const sample = goal({
      milestones: [
        { id: "m1", title: "Fase concluída", order: 0 },
        { id: "m2", title: "Fase ativa", order: 1 },
      ],
      subtasks: [
        { id: "s1", title: "Passo 1", done: true, milestoneId: "m1", order: 0 },
        { id: "s2", title: "Passo 2", done: true, milestoneId: "m2", order: 1 },
        { id: "s3", title: "Passo 3", done: false, milestoneId: "m2", order: 2 },
      ],
    });
    const tree = buildTaskTree(sample);
    const split = splitTreeByCompletion(tree);
    expect(split.pendingNodes).toHaveLength(1);
    expect(split.pendingNodes[0].id).toBe("m2");
    expect(split.pendingNodes[0].children.map((c) => c.id)).toEqual(["s3"]);
    expect(split.completedCount).toBe(2);
    expect(split.completedItems.map((c) => c.id)).toEqual(["s1", "s2"]);
  });
});
