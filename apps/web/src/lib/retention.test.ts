import { describe, expect, it } from "vitest";
import { milestoneCopy, readRetention } from "./retention";
import type { CheckinEntry } from "../features/aura/types";

const entry = (date: string, humor = 7, energia = 7, factors?: string[]): CheckinEntry =>
  ({ date, humor, energia, factors }) as CheckinEntry;
const today = new Date("2026-12-26T12:00:00");

describe("Fase 6 retenção sem culpa", () => {
  it("presença conta dias únicos e nunca zera por falta", () => {
    const r = readRetention(
      [entry("2026-12-20"), entry("2026-12-20"), entry("2026-12-22")],
      { today },
    );
    expect(r.presenceDays).toBe(2);
    expect(r.checkedToday).toBe(false);
    expect(r.gentleReminder).toContain("não apaga nada");
    expect(r.gentleReminder.toLowerCase()).not.toMatch(/perdeu|quebrou|culpa|atrasad/);
  });

  it("marcos 3/7/12: alcançado hoje, próximo e progresso", () => {
    const three = readRetention(
      [entry("2026-12-24"), entry("2026-12-25"), entry("2026-12-26")],
      { today },
    );
    expect(three.reachedMilestone).toBe(3);
    expect(three.nextMilestone).toBe(7);
    expect(three.daysToNextMilestone).toBe(4);
    expect(milestoneCopy(3)).toContain("primeiro padrão");

    const twelve = readRetention(
      Array.from({ length: 12 }, (_, i) => entry(`2026-12-${String(15 + i).padStart(2, "0")}`)),
      { today },
    );
    expect(twelve.reachedMilestone).toBe(12);
    expect(twelve.nextMilestone).toBeNull();
    expect(twelve.milestoneProgress).toBe(1);
  });

  it("microdescoberta sai do histórico real, com fator e números", () => {
    const r = readRetention(
      [
        entry("2026-12-24", 8, 8, ["Dormi bem"]),
        entry("2026-12-25", 8, 7, ["Dormi bem"]),
        entry("2026-12-26", 6, 6),
      ],
      { today },
    );
    expect(r.microDiscovery).toContain("Dormi bem");
    expect(r.microDiscovery).toContain("2");
  });

  it("sem histórico suficiente, nenhuma descoberta inventada", () => {
    const r = readRetention([entry("2026-12-26")], { today });
    expect(r.microDiscovery).toBeNull();
    expect(r.nextMilestone).toBe(3);
  });
});
