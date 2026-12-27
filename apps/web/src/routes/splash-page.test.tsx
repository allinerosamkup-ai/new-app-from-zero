import { renderToStaticMarkup } from "react-dom/server";
import { MemoryRouter } from "react-router-dom";

import { SplashPage } from "./splash-page";
import i18n from "../i18n";

describe("SplashPage", () => {
  it("renders the new sales landing structure", async () => {
    await i18n.changeLanguage("pt");
    const html = renderToStaticMarkup(
      <MemoryRouter>
        <SplashPage />
      </MemoryRouter>,
    );

    // Tela literal Stitch 12 primeiro; extras da landing abaixo.
    expect(html).toContain("Manifestação pelo estado");
    expect(html).toContain("Manifeste a partir de como você se sente.");
    expect(html).toContain("Humor × Energia");
    expect(html).toContain("Zona positiva (7+)");
    expect(html).toContain("Começar grátis e ver minha primeira leitura");
    expect(html).toContain("Já tenho conta");
    expect(html.indexOf("Manifeste a partir de como você se sente.")).toBeLessThan(
      html.indexOf("padrão individual em 7 a 14 dias"),
    );
    expect(html).toContain("padrão individual em 7 a 14 dias");
    expect(html).toContain("baseline individual de 7 a 14 dias");
    expect(html).toContain("Como funciona");
    expect(html).toContain("Veja o app em ação");
    expect(html).toContain("Começar grátis e ver minha primeira leitura");
    expect(html).toContain("14 dias grátis");
    expect(html).toContain("R$ 29,90/mês ou R$ 199/ano");
    // Vender o produto primeiro: valor só no bloco final, depois das telas juntas.
    expect(html.indexOf("R$ 29,90")).toBeGreaterThan(html.indexOf("Veja o app em ação"));
    expect(html.indexOf("Sua tela inicial: estado e próximo passo")).toBeGreaterThan(
      html.indexOf("Dúvidas frequentes"),
    );
    expect(html).toContain("Check-in em menos de 1 minuto");
    expect(html).toContain("Padrões e gráficos da sua frequência");
    expect(html).not.toContain("Planos, sem letra miúda");
  });

  it("renders the complete sales landing in English", async () => {
    await i18n.changeLanguage("en");
    const html = renderToStaticMarkup(
      <MemoryRouter>
        <SplashPage />
      </MemoryRouter>,
    );

    expect(html).toContain("14 days free");
    expect(html).toContain("See the app in action");
    expect(html).toContain("Start free and see my first reading");
    expect(html).not.toContain("Veja o app em ação");
  });
});
