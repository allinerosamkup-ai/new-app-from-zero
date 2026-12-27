import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { describe, expect, it } from "vitest";

const insights = readFileSync(resolve(process.cwd(), "src/routes/insights-page.tsx"), "utf8");
const card = readFileSync(
  resolve(process.cwd(), "src/components/airia/StateReportCard.tsx"),
  "utf8",
);

// Ordem da Alinê (27/12/2026) em Padrões: gráficos e parte visual em cima,
// notas/selos mantidos sem a parte escrita toda, relatório escrito no final.
describe("Padrões: visual em cima, relatório escrito no final", () => {
  it("notas e gráficos vêm antes da parte escrita", () => {
    const visual = insights.indexOf('<StateReportCard variant="visual" />');
    const chart = insights.indexOf("Humor × Energia completo");
    const patterns = insights.indexOf("<EnergyMoodPatterns");
    const writtenSections = insights.indexOf("Parte escrita, lá no final");
    const written = insights.indexOf('<StateReportCard variant="written" />');
    expect(visual).toBeGreaterThan(-1);
    expect(visual).toBeLessThan(chart);
    expect(chart).toBeLessThan(patterns);
    expect(patterns).toBeLessThan(writtenSections);
    expect(writtenSections).toBeLessThan(written);
    // relatório escrito é o último bloco de conteúdo da página
    expect(written).toBeGreaterThan(insights.indexOf("</details>"));
  });

  it("visual guarda selos/gráfico e written guarda o texto", () => {
    expect(card).toContain('variant !== "written"');
    expect(card).toContain('variant !== "visual"');
    expect(card).toContain("Suas notas · últimos 7 dias");
  });
});
