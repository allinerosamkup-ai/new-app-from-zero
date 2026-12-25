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

describe("botões bonitos padrão Stitch/original", () => {
  it("primário pílula verde fechado, sombra suave, Jakarta 700, altura confortável", () => {
    expect(css).toContain("--btn-primary-bg: linear-gradient(180deg, #47755a");
    expect(css).toMatch(/\.stitch-primary-cta \{[^}]*min-height: 56px/s);
    expect(css).toMatch(/\.cr-btn--primary, \.qcc-btn--primary[\s\S]*?border-radius: 9999px !important/);
    expect(css).toContain("box-shadow: var(--btn-primary-shadow) !important");
  });
  it("secundário branco borda sálvia, chips pílula, aba ativa verde", () => {
    expect(css).toMatch(/\.btn-secondary, \.cr-btn--outline[\s\S]*?background: #ffffff !important/);
    expect(css).toContain("border: 1.5px solid var(--btn-border-sage) !important");
    expect(css).toMatch(/\.chip\.selected[\s\S]*?color: #ffffff !important/);
    expect(css).toContain('.ow-segmented__btn[aria-selected="true"] .ow-segmented__indicator');
  });
  it("hover levanta, press afunda, disabled apaga, foco visível", () => {
    expect(css).toContain("transform: translateY(-1px)");
    expect(css).toContain("transform: scale(0.97)");
    expect(css).toMatch(/\.btn-primary:disabled[\s\S]*?opacity: 0\.45 !important/);
    expect(css).toContain(":focus-visible");
  });
});

describe("barra inferior bonita padrão Stitch", () => {
  it("branca ponta a ponta, respiro, rótulo legível, ativo verde", () => {
    expect(css).toMatch(/\.bottom-nav\.airia-bottom-nav \{[^}]*width: 100% !important[^}]*background: #ffffff !important/s);
    expect(css).toMatch(/\.airia-nav-item \{[^}]*min-height: 60px/s);
    expect(css).toContain("font-size: 11.5px !important");
    expect(css).toMatch(/\.airia-nav-item\.active \{ color: #2f513c !important; \}/);
  });
  it("mascote centro sem caixa, com rótulo Airia", () => {
    expect(css).toMatch(/\.airia-nav-center \{[^}]*background: transparent !important; border: 0 !important; box-shadow: none !important;/s);
    const layout = fs.readFileSync(path.join(import.meta.dirname, "../routes/aura-layout.tsx"), "utf8");
    expect(layout).toContain("airia-nav-center-label");
    expect(layout).toContain('background: "#d8f0df"');
  });
});
