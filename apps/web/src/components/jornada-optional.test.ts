import { describe, expect, it } from "vitest";
import { readFileSync } from "node:fs";
import { buildJornadaObjectivePayload } from "./jornada-optional.helpers";

const read = (p: string) => readFileSync(new URL(p, import.meta.url), "utf8");

describe("Jornada Consigo Mesmo opcional", () => {
  it("não fica na página inicial", () => {
    const home = read("../routes/home-page.tsx");
    expect(home).not.toContain("JornadaHomeCard");
    expect(home).not.toContain("JornadaOptionalCard");
  });
  it("mora no Diário e nos Objetivos", () => {
    expect(read("../routes/journal-page.tsx")).toContain("<JornadaOptionalCard />");
    expect(read("../routes/objectives-workspace/objectives-workspace-page.tsx")).toContain("JornadaOptionalCard onCreated={refreshObjectives}");
  });
  it("trilha gamificada libera um por um com cadeadinho", () => {
    const card = read("./JornadaOptionalCard.tsx");
    expect(card).toContain("Lock");
    expect(card).toContain("Bloqueado");
    expect(card).toContain("Aberto agora");
    expect(card).toContain("/complete");
  });
  it("apertar cria o objetivo do passo diretamente", () => {
    const card = read("./JornadaOptionalCard.tsx");
    expect(card).toContain('api.post("/objectives", payload)');
    expect(card).toContain("Criar objetivo deste passo");
    const payload = buildJornadaObjectivePayload(
      { n: 1, titulo: "Conexão consigo mesma", tema: "presença", exercicio: "10 minutos sem celular" },
      "pt-BR",
    );
    expect(payload.title).toContain("Conexão consigo mesma");
    expect(payload.subgoals[0].title).toBe("10 minutos sem celular");
  });
});

describe("presença aviso pequeno", () => {
  it("uma linha de constância, sem card enorme", () => {
    const card = read("./PresenceCard.tsx");
    expect(card).toContain("dias constantes");
    expect(card).toContain("minHeight: 48");
    expect(card).not.toContain("PRESENCE_MILESTONES.map");
    expect(card).not.toContain("microDiscovery");
    expect(card).not.toContain("gentleReminder");
  });
});

describe("desenho global sem repetição", () => {
  it("relatório cruzado só em Padrões; inicial só números, presença pequena, ritmo breve, ações na linha do tempo", () => {
    const home = read("../routes/home-page.tsx");
    expect(home).not.toContain("StateReportCard");
    expect(home).not.toContain("DailyPrioritiesCards");
    expect(home).not.toContain("quickAccessSection");
    expect(home).toContain("Ver relatório completo em Padrões");
    expect(home).toContain("Seu ritmo registrado");
    expect(read("../routes/insights-page.tsx")).toContain("StateReportCard");
    const line = read("./airia/AdaptiveDayLine.tsx");
    expect(line).toContain("Já fiz");
    expect(line).toContain("toggleSubGoal");
  });
  it("seis estados colorem com palavra", async () => {
    const theme = await import("../utils/mood-phase-theme");
    expect(theme.SIX_VISUAL_STATES).toHaveLength(6);
    expect(theme.resolveSixVisualState(9, 9).id).toBe("frequencia-alta");
    expect(theme.resolveSixVisualState(3, 8).id).toBe("agitacao");
    expect(theme.resolveSixVisualState(2, 2).id).toBe("letargia");
    expect(new Set(theme.SIX_VISUAL_STATES.map((s) => s.color)).size).toBe(6);
  });
  it("vendas com prova, preço sem medo e CTA", () => {
    const sales = read("../routes/splash-page.tsx");
    expect(sales).toContain("Exemplo do dia 1");
    expect(sales).toContain("Começar grátis e ver minha primeira leitura");
    expect(sales).toContain("Quem cobra é a Cakto");
    expect(sales).toContain("Cancelar em 2 toques");
    expect(sales.indexOf("Plano Mensal")).toBeLessThan(sales.indexOf("Plano Anual"));
  });
});
