import{readFileSync}from"node:fs";import{resolve}from"node:path";import{describe,expect,it}from"vitest";
const css=readFileSync(resolve(process.cwd(),"src/styles/stitch-system.css"),"utf8");
const main=readFileSync(resolve(process.cwd(),"src/main.tsx"),"utf8");
describe("sistema visual Stitch",()=>{it("importado por último e botão cru proibido",()=>{expect(main.indexOf("stitch-system.css")).toBeGreaterThan(main.indexOf("stitch-shell.css"));expect(css).toContain("button:not([class])");expect(css).toContain("#C98A9B");expect(css).toContain("border-radius:999px")});it("objetivos largura mobile total",()=>{expect(css).toContain("max-width:448px");expect(css).toContain("grid-template-columns:minmax(0,1fr)")})});

