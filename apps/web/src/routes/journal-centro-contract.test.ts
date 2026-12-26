import fs from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";

// Contrato: Diário é chat acolhedor voz/texto que registra e cruza estado
// sem check-in; o centro é acesso rápido a objetivos (falar/escrever).
// Nenhum dos dois manda a pessoa para a tela de check-in.
const read = (relative: string) =>
  fs.readFileSync(path.join(import.meta.dirname, relative), "utf8");

describe("diário + centro sem check-in", () => {
  it("diário abre na conversa, usa as APIs existentes e não navega para /checkin", () => {
    const journal = read("./journal-page.tsx");
    expect(journal).toContain('useState<"overview" | "chat">("chat")');
    expect(journal).toContain('api.post("/journal/start"');
    expect(journal).toContain("/journal/message/stream");
    expect(journal).toContain('api.post("/journal/finalize"');
    expect(journal).toContain("stripCheckinOperations");
    expect(journal).not.toContain('navigate("/checkin")');
    // Novo registro abre a conversa do diário, não o formulário de check-in.
    expect(journal).toContain("void openJournal()");
  });

  it("centro abre a folha de objetivo rápido e não navega para /checkin", () => {
    const layout = read("./aura-layout.tsx");
    expect(layout).toContain("QuickObjectiveSheet");
    expect(layout).toContain("setQuickObjectiveOpen(true)");
    expect(layout).not.toContain('route: "/checkin"');
    expect(layout).not.toContain("navigate(centerNavItem.route)");
  });

  it("folha do centro fala/escreve e monta pelas APIs de objetivos existentes", () => {
    const sheet = read("../components/airia/QuickObjectiveSheet.tsx");
    expect(sheet).toContain("/objectives/preview-breakdown");
    expect(sheet).toContain('api.post(\n        "/objectives"');
    expect(sheet).toContain("SpeechRecognition");
    expect(sheet).not.toContain("/checkin");
  });
});

describe("ampliação: guiado, centro com custo, linha do dia, padrões, relatório", () => {
  it("diário tem conversa guiada, tom, memória curta e fecho estruturado, sem relatório de estado duplicado", () => {
    const journal = read("./journal-page.tsx");
    expect(journal).toContain("JOURNAL_GUIDES");
    expect(journal).toContain("JOURNAL_TONES");
    expect(journal).toContain("buildJournalMemory");
    expect(journal).toContain("lastJournalMemoryLine");
    expect(journal).toContain("Emoções que apareceram");
    expect(journal).toContain("Próximo passo gentil");
    // Relatório de estado fica em Hoje/Padrões; Diário é conversa e resumos guardados.
    expect(journal).not.toContain("StateReportCard");
  });

  it("centro mostra custo de energia por passo e total", () => {
    const sheet = read("../components/airia/QuickObjectiveSheet.tsx");
    expect(sheet).toContain("previewEnergyTotal");
    expect(sheet).toContain("Custo de energia do objetivo inteiro");
  });

  it("home tem linha do dia adaptativa, replanejar sem culpa e relatório; padrões tem energia×humor e relatório", () => {
    const home = read("./home-page.tsx");
    expect(home).toContain("AdaptiveDayLine");
    expect(home).toContain("StateReportCard");
    const dayLine = read("../components/airia/AdaptiveDayLine.tsx");
    expect(dayLine).toContain("Replanejar sem culpa");
    expect(dayLine).toContain("/objectives/preview-reschedule");
    const insights = read("./insights-page.tsx");
    expect(insights).toContain("EnergyMoodPatterns");
    expect(insights).toContain("StateReportCard");
  });

  it("relatório cruza tudo e mostra frequência, gráfico, tendências e fatores", () => {
    const card = read("../components/airia/StateReportCard.tsx");
    expect(card).toContain("FrequencyChart");
    expect(card).toContain("Sobem sua frequência");
    expect(card).toContain("report.frequency.combination");
    const helpers = read("../components/airia/state-report.helpers.ts");
    expect(helpers).toContain("classifyStateCombination");
    expect(helpers).toContain("letargia");
  });
});
