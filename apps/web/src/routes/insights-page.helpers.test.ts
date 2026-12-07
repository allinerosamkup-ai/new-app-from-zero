import assert from "node:assert/strict";
import { describe, it } from "vitest";

import {
  buildTemporalRhythmSignal,
  buildInsightActionDecision,
  buildWeekdayChartData,
  formatEstimatedMenstrualPhase,
  resolveMoodDayHighlights,
} from "./insights-page.helpers.ts";

describe("insights page helpers", () => {
  it("blocks next actions when insight evidence is too thin", () => {
    const decision = buildInsightActionDecision({
      checkins: 2,
      action: "Reduzir a carga de hoje",
      actionTitle: "Reduzir carga",
      category: "rotina",
      source: "local_fallback",
    });

    assert.equal(decision.canSaveToPlanner, false);
    assert.equal(decision.reason, "Ainda faltam alguns check-ins para transformar isso em um próximo passo.");
  });

  it("allows planner actions when the insight has enough check-ins", () => {
    const decision = buildInsightActionDecision({
      checkins: 7,
      action: "Separar 30 minutos para revisar prioridades",
      actionTitle: "Revisar prioridades",
      category: "rotina",
      source: "weekly_endpoint",
    });

    assert.equal(decision.canSaveToPlanner, true);
    assert.equal(decision.evidence, "Usei 7 check-ins para compor esta leitura da semana.");
  });

  it("keeps best and worst day highlights distinct without duplicating a weekday", () => {
    assert.deepEqual(
      resolveMoodDayHighlights(
        { day: "Seg", mood: 8.2 },
        { day: "Qua", mood: 3.4 },
      ),
      {
        bestDay: { day: "Seg", mood: 8.2 },
        worstDay: { day: "Qua", mood: 3.4 },
      },
    );

    assert.deepEqual(
      resolveMoodDayHighlights(
        { day: "Seg", mood: 6 },
        { day: "Seg", mood: 6 },
      ),
      {
        bestDay: { day: "Seg", mood: 6 },
        worstDay: null,
      },
    );
  });

  it("does not infer a temporal signal from fewer than seven observed days", () => {
    const signal = buildTemporalRhythmSignal([
      { date: "2026-08-01", humor: 7, energia: 7 },
      { date: "2026-08-02", humor: 5, energia: 5 },
      { date: "2026-08-03", humor: 8, energia: 8 },
    ]);

    assert.equal(signal.confidence, "insufficient");
    assert.equal(signal.moodChange, null);
    assert.equal(signal.lowerRhythmStreak, 0);
  });

  it("describes a recent change from ordered personal records without using calendar days", () => {
    const signal = buildTemporalRhythmSignal([
      { date: "2026-08-01", humor: 8, energia: 8 },
      { date: "2026-08-03", humor: 8, energia: 7 },
      { date: "2026-08-05", humor: 7, energia: 7 },
      { date: "2026-08-06", humor: 5, energia: 5 },
      { date: "2026-08-08", humor: 4, energia: 4 },
      { date: "2026-08-09", humor: 4, energia: 3 },
      { date: "2026-08-10", humor: 4, energia: 3 },
    ]);

    assert.equal(signal.confidence, "early");
    assert.equal(signal.moodChange, -0.5);
    assert.equal(signal.energyChange, -1.5);
    assert.equal(signal.lowerRhythmStreak, 4);
  });

  it("labels menstrual phase and cycle day as estimates", () => {
    assert.equal(formatEstimatedMenstrualPhase("Ovulação", 14), "Estimativa: Ovulação · D14");
    assert.equal(formatEstimatedMenstrualPhase("TPM", 24), "Estimativa: TPM · D24");
    assert.equal(formatEstimatedMenstrualPhase("TPM", null), "Estimativa: TPM");
  });

  it("averages weekday bars across distinct days instead of picking only the first record", () => {
    // 2026-08-03 and 2026-08-10 are both Mondays (day index 1)
    const chart = buildWeekdayChartData([
      { date: "2026-08-03", humor: 2, energia: 4 },
      { date: "2026-08-03", humor: 6, energia: 4 }, // daily avg: humor 4, energy 4
      { date: "2026-08-10", humor: 8, energia: 6 }, // weekday avg across 2 Mondays: humor 6, energy 5
    ]);

    assert.equal(chart[1]?.hasData, true);
    assert.equal(chart[1]?.sampleCount, 2);
    assert.equal(chart[1]?.avgHumor, 6);
    assert.equal(chart[1]?.avgEnergy, 5);
    assert.equal(chart[1]?.humor, 60);
    assert.equal(chart[1]?.energia, 50);
    assert.equal(chart[2]?.hasData, false);
  });

  it("requires at least 2 distinct days even when 3 check-ins happen on one day", () => {
    const decision = buildInsightActionDecision({
      checkins: 3,
      distinctDays: 1,
      action: "Reduzir a carga de hoje",
      actionTitle: "Reduzir carga",
      category: "rotina",
      source: "gemini_endpoint",
    });

    assert.equal(decision.canSaveToPlanner, false);
  });
});
