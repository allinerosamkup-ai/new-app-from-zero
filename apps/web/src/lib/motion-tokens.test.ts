import { describe, expect, it } from "vitest";
import { DURATION, EASE, blurFadeTransition, staggerDelay } from "./motion-tokens";

describe("motion tokens", () => {
  it("saída é mais rápida que entrada", () => {
    expect(DURATION.exit).toBeLessThan(DURATION.enter);
  });
  it("curvas Bézier são válidas (x entre 0 e 1)", () => {
    for (const curve of Object.values(EASE)) {
      expect(curve[0]).toBeGreaterThanOrEqual(0);
      expect(curve[0]).toBeLessThanOrEqual(1);
      expect(curve[2]).toBeGreaterThanOrEqual(0);
      expect(curve[2]).toBeLessThanOrEqual(1);
    }
  });
  it("cascata é curta e crescente", () => {
    expect(staggerDelay(0)).toBe(0);
    expect(staggerDelay(2)).toBeGreaterThan(staggerDelay(1));
    expect(staggerDelay(5)).toBeLessThan(0.3);
    expect(blurFadeTransition(0.1).delay).toBe(0.1);
  });
});

describe("interatividade aplicada (30/12/2026)", () => {
  it("barra inferior tem pílula ativa deslizante e página entra em blur-fade", async () => {
    const { readFileSync } = await import("node:fs");
    const { resolve } = await import("node:path");
    const layout = readFileSync(resolve(process.cwd(), "src/routes/aura-layout.tsx"), "utf8");
    expect(layout).toContain("airia-nav-active-pill");
    expect(layout).not.toContain("layoutId=");
    expect(layout).not.toContain("blurFade.initial"); // blur na troca de página = delay no celular
    expect(layout).toContain("setPendingRoute(route)"); // feedback imediato no toque
    expect(layout).toContain("airia-nav-progress");
    expect(layout).toContain("startTransition");
    expect(layout).not.toContain("}, 350);"); // reload forçado no meio da troca
    const redesign = readFileSync(resolve(process.cwd(), "src/styles/redesign.css"), "utf8");
    expect(redesign).toContain("@keyframes airia-choice-pop");
    expect(redesign).toContain("@keyframes airia-check-pop");
    expect(redesign).toContain("prefers-reduced-motion:reduce");
  });
});
