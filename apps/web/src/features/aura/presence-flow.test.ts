import { describe, expect, it } from "vitest";
import {
  computeFlowInsights,
  computePresenceFlowReading,
  computeSmartCyclePrompt,
  type FlowSessionRecord,
} from "./presence-flow";
import type { CheckinEntry } from "./types";

describe("computeSmartCyclePrompt", () => {
  it("hides cycle completely for male users", () => {
    const result = computeSmartCyclePrompt({
      biologicalSex: "male",
      cycleStart: "2026-08-01",
      cycleLength: 28,
      todayIso: "2026-08-28",
    });
    expect(result.mode).toBe("hidden_male");
    expect(result.showDirectly).toBe(false);
    expect(result.cycleDay).toBeNull();
  });

  it("returns unconfigured without forcing direct prompt when female user skipped cycle date", () => {
    const result = computeSmartCyclePrompt({
      biologicalSex: "female",
      cycleStart: null,
      cycleLength: 28,
      checkinHistory: [],
      todayIso: "2026-08-20",
    });
    expect(result.mode).toBe("unconfigured");
    expect(result.showDirectly).toBe(false);
  });

  it("shows active_flow prompt during days 1-7 from profile cycleStart", () => {
    const result = computeSmartCyclePrompt({
      biologicalSex: "female",
      cycleStart: "2026-08-18",
      cycleLength: 28,
      todayIso: "2026-08-20",
    });
    expect(result.mode).toBe("active_flow");
    expect(result.showDirectly).toBe(true);
    expect(result.cycleDay).toBe(3);
    expect(result.phaseKey).toBe("menstrual");
  });

  it("hides cycle question mid-cycle (e.g. day 14 of 28) while computing phase", () => {
    const result = computeSmartCyclePrompt({
      biologicalSex: "female",
      cycleStart: "2026-08-07",
      cycleLength: 28,
      todayIso: "2026-08-20",
    });
    expect(result.mode).toBe("mid_cycle_hidden");
    expect(result.showDirectly).toBe(false);
    expect(result.cycleDay).toBe(14);
    expect(result.phaseKey).toBe("ovulatoria");
  });

  it("shows expected_window prompt 3 days before expected next period", () => {
    const result = computeSmartCyclePrompt({
      biologicalSex: "female",
      cycleStart: "2026-07-26",
      cycleLength: 28,
      todayIso: "2026-08-20",
    });
    expect(result.mode).toBe("expected_window");
    expect(result.showDirectly).toBe(true);
    expect(result.cycleDay).toBe(26);
    expect(result.phaseKey).toBe("lutea");
  });
});

describe("computePresenceFlowReading", () => {
  it("classifies high mood + energy + present as in_flow", () => {
    const reading = computePresenceFlowReading({ humor: 8, energia: 7, presenceState: "present" });
    expect(reading?.quadrant).toBe("in_flow");
    expect(reading?.labelPt).toBe("Em flow");
  });

  it("classifies high energy + future mind as scattered", () => {
    const reading = computePresenceFlowReading({ humor: 7, energia: 8, presenceState: "future" });
    expect(reading?.quadrant).toBe("scattered");
    expect(reading?.suggestedAction).toBe("ground");
  });

  it("classifies low energy + low mood as recovery", () => {
    const reading = computePresenceFlowReading({ humor: 4, energia: 3, presenceState: "present" });
    expect(reading?.quadrant).toBe("recovery");
  });

  it("classifies low energy + high mood as serene presence", () => {
    const reading = computePresenceFlowReading({ humor: 8, energia: 3, presenceState: "present" });
    expect(reading?.quadrant).toBe("serene");
  });
});

describe("computeFlowInsights", () => {
  it("aggregates flow sessions and presence percentages from real records", () => {
    const sessions: FlowSessionRecord[] = [
      { id: "1", title: "Escrever", date: "2026-08-19", durationSec: 900, rating: "yes", humor: 8, energia: 8, cyclePhase: "folicular" },
      { id: "2", title: "Caminhar", date: "2026-08-20", durationSec: 600, rating: "yes", humor: 9, energia: 7, cyclePhase: "folicular" },
      { id: "3", title: "Organizar", date: "2026-08-20", durationSec: 300, rating: "partial", humor: 6, energia: 5, cyclePhase: "lutea" },
    ];
    const history: CheckinEntry[] = [
      { date: "2026-08-19", humor: 8, energia: 8, signalMetadata: { presenceState: "present" } },
      { date: "2026-08-20", humor: 7, energia: 6, signalMetadata: { presenceState: "future" } },
    ];
    const summary = computeFlowInsights(sessions, history);
    expect(summary.totalSessions).toBe(3);
    expect(summary.inFlowCount).toBe(2);
    expect(summary.presentPct).toBe(50);
    expect(summary.avgEnergyInFlow).toBe(7.5);
    expect(summary.bestCyclePhase).toBe("folicular");
    expect(summary.totalFocusMinutes).toBe(30);
  });
});
