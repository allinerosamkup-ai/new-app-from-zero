import { describe, expect, it } from "vitest";
import { combinationOf, frequencyOf, migrateToMemory, readState } from "./state-engine";

describe("motor de estado — Fase 1", () => {
  it("frequência é a média de humor e energia", () => {
    expect(frequencyOf(7, 9)).toBe(8);
    expect(frequencyOf(4, 8)).toBe(6);
  });
  it("combinações apontam para o equilíbrio positivo", () => {
    expect(combinationOf(8, 8)).toBe("frequencia_alta");
    expect(combinationOf(3, 8)).toBe("agitacao");
    expect(combinationOf(8, 3)).toBe("calma_cansada");
    expect(combinationOf(3, 3)).toBe("letargia");
  });
  it("padrão inicial nasce do onboarding, nunca vazio", () => {
    const r = readState({ events: [], onboarding: { mood: 7, energy: 9, objective: "manifestar" } });
    expect(r.frequency).toBe(8);
    expect(r.initialPattern).toBe(true);
    expect(r.label).toContain("ainda te conhecendo");
  });
  it("tendência e fatores vêm dos registros dela", () => {
    const memory = migrateToMemory({ checkins: [
      { id: "1", created_at: "2026-12-24T10:00:00Z", mood: 5, energy: 5, factors: ["trabalho"] },
      { id: "2", created_at: "2026-12-25T10:00:00Z", mood: 6, energy: 6, factors: ["sono"] },
      { id: "3", created_at: "2026-12-26T10:00:00Z", mood: 8, energy: 9, factors: ["sono", "conversa boa"] },
    ]});
    const r = readState(memory);
    expect(r.trend?.frequency).toBeGreaterThan(0);
    expect(r.factorsUp).toContain("sono");
    expect(r.initialPattern).toBe(false);
  });
  it("migração junta check-in, objetivo e diário numa memória só", () => {
    const m = migrateToMemory({
      checkins: [{ mood: 7, energy: 7 }],
      objectives: [{ title: "Correr" }],
      journal: [{ summary: "dia bom" }],
    });
    expect(m.events.map((e) => e.kind).sort()).toEqual(["checkin", "journal", "objective"]);
  });
});
