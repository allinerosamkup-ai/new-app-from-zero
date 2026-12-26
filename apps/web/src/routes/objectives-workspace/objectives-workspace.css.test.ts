import fs from "node:fs";
import path from "node:path";

import { describe, expect, it } from "vitest";

const css = fs.readFileSync(path.resolve(import.meta.dirname, "objectives-workspace.css"), "utf8");

describe("objectives workspace split css", () => {
  it("keeps a height chain and independent pane overflow", () => {
    expect(css).toContain(".ow-root");
    expect(css).toContain("min-height: 0");
    expect(css).toContain("overflow-y: auto");
    expect(css).toContain("max-width: 448px");
    expect(css).not.toContain("max-width: 1120px");
  });

  it("does not bind workspace height to 100dvh so PWA cannot collapse to a blank pane", () => {
    expect(css).not.toMatch(/height:\s*calc\(100dvh/);
    expect(css).not.toMatch(/max-height:\s*calc\(100dvh/);
    expect(css).toContain("max(28rem");
    expect(css).toContain("100svh");
  });

  it("does not hide note and path behind exclusive tabs", () => {
    expect(css).not.toContain("display: none");
    expect(css).toContain(".ow-pane--left");
    expect(css).toContain(".ow-pane--right");
  });
});

describe("objetivos largura literal", () => {
  it("pai app-viewport nunca libera 1120 e stage inline é 1 coluna", () => {
    const globals = fs.readFileSync(path.resolve(import.meta.dirname, "../../styles/globals.css"), "utf8");
    const page = fs.readFileSync(path.resolve(import.meta.dirname, "objectives-workspace-page.tsx"), "utf8");
    const app = fs.readFileSync(path.resolve(import.meta.dirname, "../../App.tsx"), "utf8");
    expect(globals).not.toContain("1120px");
    expect(app).toContain("maxWidth: 480");
    expect(page).toContain('gridTemplateColumns: "minmax(0, 1fr)"');
    expect(page).not.toContain("ow-stage--wide");
  });
});

describe("título do objetivo inteiro no mobile", () => {
  it("sem truncamento/ellipsis, quebra linha completa", () => {
    const titleRules = [...css.matchAll(/\.ow-goal-chip__title\s*\{([^}]*)\}/g)].map(m => m[1]).join(" ");
    expect(titleRules).toContain("white-space:normal");
    expect(titleRules).toContain("overflow-wrap:anywhere");
    expect(titleRules).not.toContain("ellipsis");
    expect(titleRules).not.toContain("nowrap");
    const card = fs.readFileSync(path.resolve(import.meta.dirname, "../../components/GoalFocusCard.tsx"), "utf8");
    expect(card).not.toContain('textOverflow: "ellipsis"');
  });
});

describe("cards de objetivo em largura total", () => {
  it("chip não herda max-width do strip horizontal e ocupa a coluna central", () => {
    expect(css).toContain(".ow-goal-chip{width:100%;max-width:none;min-width:0");
    expect(css).toContain("margin-inline:auto");
    const page = fs.readFileSync(path.resolve(import.meta.dirname, "objectives-workspace-page.tsx"), "utf8");
    expect(page).toContain('maxWidth: "none"');
    expect(page).toContain("cabe agora: próximo passo");
  });
});
