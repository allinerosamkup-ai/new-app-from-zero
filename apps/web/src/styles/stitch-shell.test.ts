import fs from "node:fs";
import path from "node:path";

import { describe, expect, it } from "vitest";

const css = fs.readFileSync(path.join(import.meta.dirname, "stitch-shell.css"), "utf8");

describe("cartão Humor e energia da home", () => {
  it("só o gráfico filho direto cresce; ícone do cabeçalho não vira gigante", () => {
    expect(css).toContain(".home-stitch .mini-chart-area > svg");
    expect(css).not.toMatch(/\.mini-chart-area svg\s*\{[^}]*height:\s*190px/);
    expect(css).toMatch(/\.chart-header svg\s*\{[^}]*width:\s*16px;[^}]*height:\s*16px;/s);
  });

  it("cartão e cabeçalho contêm título e legenda sem vazar", () => {
    expect(css).toMatch(/\.mini-chart-area\s*\{[^}]*overflow:\s*hidden;/s);
    expect(css).toMatch(/\.chart-header > \*\s*\{[^}]*min-width:\s*0;[^}]*max-width:\s*100%;/s);
  });
});

describe("CTA sem terracota e acessibilidade da casca", () => {
  it("ação principal verde sálvia fechado pílula, estado preservado", () => {
    expect(css).toContain("--cta-primary: #3d674d");
    expect(css).toMatch(/button\[style\*="--phase-accent-solid"\][\s\S]*?background: var\(--cta-primary\) !important/);
    expect(css).not.toMatch(/--phase-accent:\s*#3d674d/);
    expect(css).toContain("--terracotta: var(--cta-primary)");
    expect(css).toContain("--olive: #46634f");
  });
  it("barra inferior não cobre conteúdo e slider tem contraste", () => {
    expect(css).toMatch(/\.aura-layout-content\s*\{[^}]*padding-bottom: calc\(148px/);
    expect(css).toMatch(/input\[type="range"\][\s\S]*?accent-color: var\(--cta-primary\) !important/);
    expect(css).toContain("::-webkit-slider-thumb");
  });
  it("aba ativa com contraste branco sobre verde fechado", () => {
    expect(css).toMatch(/\.insights-page button\[aria-pressed="true"\][\s\S]*?color: #ffffff !important/);
  });
});

describe("CTA Check-in da home", () => {
  it("btn-aura-primary verde mesmo com editorial.css carregado depois", () => {
    expect(css).toContain("button.btn-aura-primary");
    const editorial = fs.readFileSync(path.join(import.meta.dirname, "editorial.css"), "utf8");
    expect(editorial).toMatch(/\.btn-aura-primary \{[^}]*background: #3d674d !important;/s);
    expect(editorial).not.toMatch(/\.btn-aura-primary[^}]*phase-accent-solid/s);
  });
});

describe("Hoje idêntica ao Stitch", () => {
  const hoje = fs.readFileSync(path.join(import.meta.dirname, "stitch-hoje.css"), "utf8");
  const home = fs.readFileSync(path.join(import.meta.dirname, "../routes/home-page.tsx"), "utf8");
  it("saudação Olá sem Boa tarde e sem pílula Plus", () => {
    expect(home).toContain('l("Olá", "Hello")');
    expect(home).not.toContain("Airia Plus");
    expect(home).not.toContain("getGreetingKey");
  });
  it("mascote blob sem anel/halo circular", () => {
    expect(home).not.toContain('r="88"');
    expect(home).not.toContain('r="74"');
    expect(home).not.toContain('stroke="#88B696"');
    expect(hoje).not.toContain("0 0 0 18px");
    expect(home).toContain('viewBox="0 0 220 200"');
  });
  it("extras recolhidos atrás de Ver mais do seu dia", () => {
    expect(home).toContain("home-more-toggle");
    expect(hoje).toContain(".home-stitch.home-collapsed>");
  });
});

describe("cores originais e mudança de cor por fase", () => {
  const globals = fs.readFileSync(path.join(import.meta.dirname, "globals.css"), "utf8");
  it("fundo e superfícies seguem a fase, CTA verde fixo", () => {
    expect(css).toContain("var(--phase-bg)");
    expect(css).toContain("color-mix(in srgb, #ffffff 86%, var(--phase-accent-soft))");
    expect(css).toMatch(/\.stitch-primary-cta \{[^}]*background: var\(--cta-primary\) !important;/s);
  });
  it("paletas de fase na família original, sólido sempre verde fechado", () => {
    for (const phase of ["elevated","flowing","stable","falling","low","depleted","recovering","mixed","insufficient_data"]) {
      const block = globals.match(new RegExp(`\\[data-airia-phase="${phase}"\\]\\s*\\{([^}]*)\\}`))?.[1] ?? "";
      expect(block, phase).toContain("--phase-accent-solid:#3D674D");
      expect(block, phase).not.toMatch(/#A8493A|#D98274|#8B5B1E/i);
    }
    expect(globals).toContain("--phase-bg:#EFF9F1"); // positiva brilha menta
    expect(globals).toContain("--phase-bg:#FDF6F2"); // queda acolhe suave
  });
  it("halo do mascote é brilho difuso, sem anel", () => {
    expect(css).toMatch(/\.stitch-mascot::before \{[^}]*radial-gradient[^}]*blur\(18px\)/s);
    expect(css).not.toMatch(/\.stitch-mascot::before \{[^}]*border/s);
  });
});
