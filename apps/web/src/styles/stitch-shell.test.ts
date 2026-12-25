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
