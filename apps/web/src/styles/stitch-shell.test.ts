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
    expect(css).toContain("--cta-primary: #C98A9B");
    expect(css).toMatch(/button\[style\*="--phase-accent-solid"\][\s\S]*?background: var\(--cta-primary\) !important/);
    expect(css).not.toMatch(/--phase-accent:\s*#C98A9B/);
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
    expect(editorial).toMatch(/\.btn-aura-primary \{[^}]*background: #C98A9B !important;/s);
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
    expect(home).not.toContain('stroke="#D8B7C8"');
    expect(hoje).not.toContain("0 0 0 18px");
    expect(home).toContain('viewBox="0 0 220 200"');
  });
  it("página inteira visível, check-in primeiro, sem mostrar mais/menos", () => {
    expect(home).toContain("home-checkin-first");
    expect(home).not.toContain("home-more-toggle");
    expect(home).not.toContain("Mostrar menos");
    expect(hoje).not.toContain("home-collapsed");
    expect(hoje).toContain(".home-stitch>.home-checkin-first{order:2}");
    const strip = fs.readFileSync(path.join(import.meta.dirname, "../components/ProgressStrip.tsx"), "utf8");
    expect(strip).toContain('padding: "8px 12px"');
    expect(strip).not.toContain('padding: "18px 20px"');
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
      expect(block, phase).toContain("--phase-accent-solid:#C98A9B");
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

describe("botões e barra LITERAIS do Stitch (MCP Hoje)", () => {
  it("primário chapado sage-action, label-lg, px32 py16, shadow-md, scale-95", () => {
    expect(css).toContain("--btn-primary-bg: #C98A9B;");
    expect(css).toMatch(/\.stitch-primary-cta,[\s\S]*?background: #C98A9B !important/);
    expect(css).toContain("padding: 16px 32px !important; min-height: 52px;");
    expect(css).toContain("transform: scale(.95)");
    expect(css).toContain("opacity: .95; filter: none; transform: none;");
  });
  it("secundário branco border 1px, chips Stitch, selecionado mint+sage", () => {
    expect(css).toContain("border: 1px solid #d8e6dc !important");
    expect(css).toMatch(/\.chip, \.emotion-chip \{[\s\S]*?padding: 8px 16px/);
    expect(css).toMatch(/\.factor-chip \{[\s\S]*?padding: 16px;/);
    expect(css).toMatch(/\.emotion-chip\[aria-pressed="true"\][\s\S]*?background: #d8f0df !important; border: 1px solid #C98A9B !important/);
  });
  it("barra INLINE h-20 branca border-t, item gap4 ícone22 label12/16 w600, ativo só verde FILL, sem regra de barra em folha", () => {
    const layout = fs.readFileSync(path.join(import.meta.dirname, "../routes/aura-layout.tsx"), "utf8");
    expect(layout).toContain('height: "calc(80px + env(safe-area-inset-bottom))"');
    expect(layout).toContain('padding: "0 16px env(safe-area-inset-bottom)"');
    expect(layout).toContain('background: "#ffffff", border: "none", borderTop: "1px solid #e7e1df"');
    expect(layout).toContain("gap: 4, flex:");
    expect(layout).toContain("fontSize: 22, lineHeight:");
    expect(layout).toContain("fontSize: 12, lineHeight:");
    expect(layout).toContain("fontWeight: 600");
    expect(layout).toContain('color: isActive ? "#C98A9B" : "#5c665e"');
    expect(layout).toContain(`fontVariationSettings: isActive ? "'FILL' 1" : "'FILL' 0"`);
    for (const sheet of ["stitch-shell.css", "aura.css", "editorial.css"]) {
      const text = fs.readFileSync(path.join(import.meta.dirname, sheet), "utf8");
      expect(text).not.toMatch(/\.bottom-nav|\.airia-nav|\.nav-item/);
    }
  });
  it("centro -mt-6 64 círculo blob-cream border-2 sage-positive, svg48, sem rótulo nem pílula", () => {
    const layout = fs.readFileSync(path.join(import.meta.dirname, "../routes/aura-layout.tsx"), "utf8");
    expect(layout).toContain("marginTop: -24");
    expect(layout).toContain('flex: "0 0 64px", width: 64');
    expect(layout).toContain('borderRadius: 9999, background: "#fffdf9"');
    expect(layout).toContain('border: "2px solid #D8B7C8"');
    expect(layout).toContain("width: 48, height: 48");
    expect(layout).toContain('fill="#FFFDF9"');
    expect(layout).toContain('fill="#FDB2BF"');
    expect(layout).not.toContain("airia-nav-center-label");
    expect(layout.slice(layout.indexOf("nav-center"))).not.toContain("airia-nav-active-pill");
    for (const icon of ["home", "auto_awesome", "insights", "book_2"]) expect(layout).toContain(`iconName: "${icon}"`);
    const home = fs.readFileSync(path.join(import.meta.dirname, "../routes/home-page.tsx"), "utf8");
    expect(home).not.toContain("home-chart-tab-pill");
  });
});
