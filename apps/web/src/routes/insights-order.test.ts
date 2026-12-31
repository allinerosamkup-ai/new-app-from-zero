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
    const chart = insights.indexOf("Frequência, humor e energia");
    const patterns = insights.indexOf("<EnergyMoodPatterns");
    const writtenSections = insights.indexOf("Parte escrita, lá no final");
    const written = insights.indexOf('<StateReportCard variant="written" />');
    expect(visual).toBeGreaterThan(-1);
    expect(visual).toBeLessThan(chart);
    expect(chart).toBeLessThan(patterns);
    expect(patterns).toBeLessThan(writtenSections);
    // equilíbrio logo abaixo do gráfico único, antes dos extras
    const harmony = insights.indexOf("Radar de harmonia");
    expect(harmony).toBeGreaterThan(chart);
    expect(harmony).toBeLessThan(insights.indexOf("Ver mais leituras"));
    // um seletor de período só, compacto
    expect(insights.match(/airia-period-row/g)).toHaveLength(1);
    expect(card).toContain('variant !== "visual" && <FrequencyChart');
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

// 31/12/2026 (print da Alinê): card de notas/frequência compacto e barra
// inferior funcionando de qualquer página, não só da Home.
describe("card compacto + barra em todas as páginas", () => {
  it("card visual é compacto e decimal sai com vírgula em pt", () => {
    expect(card).toContain('padding: variant === "visual" ? "10px 12px"');
    expect(card).toContain("airia-notes-stat");
    expect(card).toContain("airia-notes-freq");
    expect(card).not.toContain("textOverflow");
    const css = readFileSync(resolve(process.cwd(), "src/styles/redesign.css"), "utf8");
    expect(css).toContain(".airia-notes-stat-label");
    expect(css).toContain("font-size:9.5px!important");
    expect(card).toContain('text.replace(".", ",")');
  });

  it("barra é portal no body, link real e fallback de navegação", () => {
    const layout = readFileSync(resolve(process.cwd(), "src/routes/aura-layout.tsx"), "utf8");
    expect(layout).toContain("createPortal(");
    expect(layout).toContain(", document.body)}");
    expect(layout).toContain("href={item.route}");
    expect(layout).toContain("window.location.assign(route)");
    expect(layout).toContain("onPointerDown");
    expect(layout).toContain("2147483000");
    expect(layout).not.toContain("<motion.button");
  });
});
