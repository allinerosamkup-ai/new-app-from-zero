import { describe, expect, it } from "vitest";
import type { CheckinEntry, Goal } from "../features/aura/types";
import {
  POSITIVE_ZONE_TARGET,
  computePositiveZoneStatus,
  getDayPeriod,
  getDayPeriodLabel,
  getLatestCheckin,
  isDuplicateObjectiveTitle,
  normalizeTitleForDedup,
  rankGoalsForEnergy,
} from "./airia-interlink";

function makeCheckin(partial: Partial<CheckinEntry> & { date: string }): CheckinEntry {
  return {
    humor: 6,
    energia: 6,
    ...partial,
  };
}

function makeGoal(partial: Partial<Goal> & { id: string; title: string }): Goal {
  return {
    progress: "0/1",
    completedPct: 0,
    subtasks: [],
    ...partial,
  };
}

describe("getLatestCheckin", () => {
  it("returns null for empty or missing histories", () => {
    expect(getLatestCheckin([])).toBeNull();
    expect(getLatestCheckin(null)).toBeNull();
    expect(getLatestCheckin(undefined)).toBeNull();
  });

  it("picks the newest check-in regardless of sort order", () => {
    const oldest = makeCheckin({ date: "2026-12-05", recordedAt: "2026-12-05T09:00:00Z", humor: 4, energia: 4 });
    const middle = makeCheckin({ date: "2026-12-06", recordedAt: "2026-12-06T14:30:00Z", humor: 6, energia: 5 });
    const newest = makeCheckin({ date: "2026-12-07", recordedAt: "2026-12-07T08:15:00Z", humor: 8, energia: 7 });

    expect(getLatestCheckin([oldest, middle, newest])).toBe(newest);
    expect(getLatestCheckin([newest, middle, oldest])).toBe(newest);
    expect(getLatestCheckin([middle, newest, oldest])).toBe(newest);
  });

  it("supports date-only entries without recordedAt", () => {
    const older = makeCheckin({ date: "2026-11-30", humor: 5, energia: 5 });
    const newer = makeCheckin({ date: "2026-12-02", humor: 7, energia: 8 });
    expect(getLatestCheckin([older, newer])).toBe(newer);
  });
});

describe("getDayPeriod & getDayPeriodLabel", () => {
  it("splits morning, afternoon, and evening by hour", () => {
    expect(getDayPeriod(6)).toBe("morning");
    expect(getDayPeriod(12)).toBe("morning");
    expect(getDayPeriod(13)).toBe("afternoon");
    expect(getDayPeriod(17)).toBe("afternoon");
    expect(getDayPeriod(18)).toBe("evening");
    expect(getDayPeriod(23)).toBe("evening");
  });

  it("respects explicit check-in slot overrides", () => {
    expect(getDayPeriod(20, "morning")).toBe("morning");
    expect(getDayPeriod(9, "evening")).toBe("evening");
    expect(getDayPeriod(21, "tarde")).toBe("afternoon");
    expect(getDayPeriod(10, "noite")).toBe("evening");
    expect(getDayPeriod(16, "manhã")).toBe("morning");
  });

  it("returns localized period labels", () => {
    expect(getDayPeriodLabel("morning")).toBe("Começo do dia");
    expect(getDayPeriodLabel("afternoon")).toBe("Virada da tarde");
    expect(getDayPeriodLabel("evening")).toBe("Fechamento do dia");
    expect(getDayPeriodLabel("morning", true)).toBe("Start of day");
    expect(getDayPeriodLabel("evening", true)).toBe("End of day");
  });
});

describe("computePositiveZoneStatus", () => {
  it("recognizes the 7+ positive flow zone", () => {
    expect(POSITIVE_ZONE_TARGET).toBe(7);
    const status = computePositiveZoneStatus(8, 7);
    expect(status.inPositiveZone).toBe(true);
    expect(status.tier).toBe("positive_flow");
    expect(status.moodGap).toBe(0);
    expect(status.energyGap).toBe(0);
  });

  it("classifies almost_there, building_up, care_first, and unknown", () => {
    expect(computePositiveZoneStatus(6, 6).tier).toBe("almost_there");
    expect(computePositiveZoneStatus(5, 5).tier).toBe("building_up");
    expect(computePositiveZoneStatus(3, 6).tier).toBe("care_first");
    expect(computePositiveZoneStatus(7, 2).tier).toBe("care_first");
    expect(computePositiveZoneStatus(null, null).tier).toBe("unknown");
  });
});

describe("objective title deduplication", () => {
  it("normalizes accents and common Portuguese stop words", () => {
    expect(normalizeTitleForDedup("Preciso ir ao mercado amanhã")).toBe("ao mercado amanha");
    expect(normalizeTitleForDedup("Quero fazer a revisão médica")).toBe("revisao medica");
  });

  it("detects duplicates across phrasing and accents", () => {
    const existing = ["Ir ao mercado", "Organizar finanças do mês"];
    expect(isDuplicateObjectiveTitle("preciso ir no mercado", existing)).toBe(true);
    expect(isDuplicateObjectiveTitle("Organizar financas do mes", existing)).toBe(true);
    expect(isDuplicateObjectiveTitle("Responder e-mails do cliente", existing)).toBe(false);
    expect(isDuplicateObjectiveTitle("a", existing)).toBe(true);
  });
});

describe("rankGoalsForEnergy", () => {
  const quickChoiceGoal = makeGoal({
    id: "g-choice",
    title: "Ir ao mercado",
    subtasks: [
      {
        id: "s-choice",
        title: "Escolher se vai a pé ou pedir entrega",
        done: false,
        stepKind: "choice",
        options: ["A pé", "Entrega"],
        effortSize: "small",
      },
    ],
  });

  const smallGoal = makeGoal({
    id: "g-small",
    title: "Responder mensagens",
    subtasks: [
      { id: "s-small", title: "Responder 3 mensagens pendentes", done: false, effortSize: "small" },
    ],
  });

  const heavyGoal = makeGoal({
    id: "g-heavy",
    title: "Lançar portfólio",
    subtasks: [
      { id: "s-heavy", title: "Escrever estudo de caso completo", done: false, effortSize: "large" },
    ],
  });

  const pausedGoal = makeGoal({
    id: "g-paused",
    title: "Aprender piano",
    pausedAt: "2026-12-01T10:00:00Z",
    subtasks: [{ id: "s-p", title: "Praticar escalas", done: false, effortSize: "small" }],
  });

  const doneGoal = makeGoal({
    id: "g-done",
    title: "Renovar CNH",
    completedPct: 100,
    subtasks: [{ id: "s-d", title: "Retirar documento", done: true, effortSize: "small" }],
  });

  it("prioritizes quick choices and light actions on low energy and marks heavy as wait", () => {
    const ranked = rankGoalsForEnergy(
      [heavyGoal, smallGoal, quickChoiceGoal, pausedGoal, doneGoal],
      3,
      4,
    );
    expect(ranked.map((r) => r.goal.id)).toEqual(["g-choice", "g-small", "g-heavy"]);
    expect(ranked[0].fit).toBe("ideal");
    expect(ranked[1].fit).toBe("ideal");
    expect(ranked[2].fit).toBe("wait");
  });

  it("prioritizes large deep work when energy and mood are high (7+)", () => {
    const ranked = rankGoalsForEnergy([smallGoal, heavyGoal], 8, 8);
    expect(ranked[0].goal.id).toBe("g-heavy");
    expect(ranked[0].fit).toBe("ideal");
  });

  it("applies a boost for primary objective and filters out paused/completed goals", () => {
    const primarySmall = { ...smallGoal, isPrimary: true };
    const ranked = rankGoalsForEnergy([quickChoiceGoal, primarySmall, pausedGoal, doneGoal], 6, 6);
    expect(ranked.some((r) => r.goal.id === "g-paused" || r.goal.id === "g-done")).toBe(false);
    expect(ranked[0].goal.id).toBe("g-small");
  });
});
