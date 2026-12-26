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
  it("sem acesso rápido duplicando a barra; check-in é o primeiro card", () => {
    expect(home).not.toContain('className="shortcut-card"');
    expect(home).not.toContain('className="shortcut-grid"');
    expect(home).not.toContain("Acesso rápido");
    expect(home).toContain('data-home-step="checkin-first"');
    expect(home.indexOf('data-home-step="checkin-first"')).toBeLessThan(home.indexOf('data-home-step="chart"'));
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
    // Médias em chips visuais com respiro, sem métrica colada.
    expect(home).toContain('flexWrap: "wrap"');
  });

  it("fases do histórico e 'ver as 8' são pílulas inline na home e em Insights", () => {
    expect(home).toContain('t("phases.viewAllShort")');
    expect(insights).not.toContain('className="insights-phase-history__legend-button"');
    expect(insights).not.toContain('className="insights-phase-history"');
    expect(insights).toContain('t("phases.viewAllShort")');
  });
});
