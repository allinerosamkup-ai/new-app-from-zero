import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { describe, expect, it } from "vitest";

const home = readFileSync(resolve(process.cwd(), "src/routes/home-page.tsx"), "utf8");
const insights = readFileSync(resolve(process.cwd(), "src/routes/insights-page.tsx"), "utf8");
const progress = readFileSync(resolve(process.cwd(), "src/components/ProgressStrip.tsx"), "utf8");

// Regressão: Acesso rápido, Nível, Humor 7,3, fases do histórico e
// "ver as 8" apareciam crus/colados quando o CSS das classes não valia.
// O visual dessas superfícies mora inline (Stitch: card branco raio 24,
// pílulas, respiro), sem depender de classe.
describe("home inline Stitch (sem depender de CSS)", () => {
  it("Acesso rápido é card inline com botões em coluna e textos separados", () => {
    expect(home).not.toContain('className="shortcut-card"');
    expect(home).not.toContain('className="shortcut-grid"');
    expect(home).toContain('gridTemplateColumns: "repeat(3, minmax(0, 1fr))"');
    expect(home).toContain('flexDirection: "column"');
    expect(home).toContain("minHeight: 112");
  });

  it("Nível não sobrepõe números: XP e contadores em pílulas que quebram de linha", () => {
    expect(progress).toContain('flexWrap: "wrap"');
    expect(progress).toContain("XP");
    expect(progress).toContain('borderRadius: 999');
    expect(progress).toContain('fontVariantNumeric: "tabular-nums"');
    // O layout antigo espremia nível + contadores + sequência numa linha só.
    expect(progress).not.toContain('display: "flex", alignItems: "center", gap: 12');
  });

  it("Humor e o número não colam: legenda, médias e métricas com gap", () => {
    expect(home).not.toContain("Médias na janela: Humor ${");
    expect(home).toContain('l("Médias na janela", "Window averages")');
    expect(home).not.toContain('className="home-cycle-metric"');
    expect(home).toContain('gridTemplateColumns: "repeat(auto-fit, minmax(104px, 1fr))"');
  });

  it("fases do histórico e 'ver as 8' são pílulas inline na home e em Insights", () => {
    expect(home).toContain('t("phases.viewAllShort")');
    expect(insights).not.toContain('className="insights-phase-history__legend-button"');
    expect(insights).not.toContain('className="insights-phase-history"');
    expect(insights).toContain('t("phases.viewAllShort")');
  });
});
