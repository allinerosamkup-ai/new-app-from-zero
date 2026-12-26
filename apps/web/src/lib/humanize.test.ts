import fs from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";
import { humanizeCode, humanizeInternalCodes, INTERNAL_LABELS } from "./humanize";

describe("humanização completa — nenhum código em inglês na tela", () => {
  it("códigos pedidos viram português", () => {
    expect(humanizeCode("slept_well")).toBe("Dormi bem");
    expect(humanizeCode("good_talk")).toBe("Conversa boa");
    expect(humanizeCode("healthy_meal")).toBe("Refeição saudável");
    expect(humanizeCode("rest")).toBe("Descanso");
  });
  it("varredura: todo fator do formulário tem rótulo em português", () => {
    const model = fs.readFileSync(path.join(import.meta.dirname, "../routes/checkin-form-model.ts"), "utf8");
    const ids = [...model.matchAll(/"([a-z]+(?:_[a-z]+)+)"/g)].map((m) => m[1]);
    for (const id of new Set(ids)) expect(INTERNAL_LABELS[id], id).toBeTruthy();
  });
  it("texto com códigos sai sem underscore", () => {
    expect(humanizeInternalCodes("slept_well e good_talk e healthy_meal")).not.toMatch(/_/);
  });
  it("presença e marcos são botões com ação", () => {
    const card = fs.readFileSync(path.join(import.meta.dirname, "../components/PresenceCard.tsx"), "utf8");
    // Aviso pequeno de constância: um botão só, ação real (Padrões ou check-in).
    expect(card).toContain('window.location.assign(retention.checkedToday ? "/insights" : "/checkin")');
    expect(card).toContain('type="button"');
    expect(card).toContain("dias constantes");
    expect(card).not.toContain("<span key={m}");
  });
});
