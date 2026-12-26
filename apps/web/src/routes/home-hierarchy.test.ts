import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { describe, expect, it } from "vitest";

const home = readFileSync(resolve(process.cwd(), "src/routes/home-page.tsx"), "utf8");

describe("hierarquia da Home", () => {
  it("mostra frase do estado, depois uma próxima ação, depois o gráfico", () => {
    const stateAt = home.indexOf('data-home-step="state"');
    const actionAt = home.indexOf('data-home-step="next-action"');
    const chartAt = home.indexOf('data-home-step="chart"');

    expect(stateAt).toBeGreaterThan(-1);
    expect(actionAt).toBeGreaterThan(stateAt);
    expect(chartAt).toBeGreaterThan(actionAt);
    expect(home).toContain("homeStateSentence");
    expect(home).toContain('l("Próxima ação", "Next action")');
  });

  it("ordena visualmente estado, gráfico e extras sem trocar cores do Stitch", () => {
    expect(home).toContain('data-home-step="checkin-first"');
    expect(home).toContain('data-home-step="state" style={{ order: 2 }}');
    // Reestruturação aprovada: página inteira, sem mostrar mais/menos.
    expect(home).not.toContain("home-more-toggle");
    expect(home).not.toContain("Ver mais do seu dia");
    expect(home).toContain('className="stitch-primary-cta"');
    expect(home).toContain('background: "#ffffff"');
  });

  it("a próxima ação é real: check-in, decisão, objetivo ou diário", () => {
    expect(home).toContain("homeNextAction.onClick");
    expect(home).toContain('selectNextStep("checkin"');
    expect(home).toContain("acceptCanonicalDecision()");
    expect(home).toContain('selectNextStep("goals", "reading", "/goals")');
    expect(home).toContain('selectNextStep("journal", "reading", "/journal")');
    expect(home).toContain("const showMomentPrimaryAction = false;");
  });
});
