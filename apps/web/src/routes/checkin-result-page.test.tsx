import { renderToStaticMarkup } from "react-dom/server";
import { MemoryRouter } from "react-router-dom";
import { vi } from "vitest";

vi.mock("react-i18next", async (importOriginal) => {
  const actual = await importOriginal<typeof import("react-i18next")>();
  return {
    ...actual,
    useTranslation: () => ({
      t: (key: string, fallback?: string | Record<string, unknown>) =>
        typeof fallback === "string"
          ? fallback
          : (fallback?.defaultValue as string | undefined) ?? key,
      i18n: { language: "pt-BR" },
    }),
  };
});

vi.mock("../features/aura/store", () => ({
  useAuraStore: () => ({
    state: {
      checkinHistory: [{ date: "2026-12-25", humor: 8, energia: 7 }],
      goals: [],
    },
    moodPhase: "flowing",
    prepareJournalFromMood: vi.fn(),
    refreshData: vi.fn(),
    refreshObjectives: vi.fn(),
    toggleSubGoal: vi.fn(),
  }),
}));

vi.mock("../i18n", async (importOriginal) => {
  const actual = await importOriginal<typeof import("../i18n")>();
  return {
    ...actual,
    useLocalizedCopy: () => (pt: string) => pt,
  };
});

vi.mock("../lib/airia-reading", () => ({
  useAiriaReading: () => ({ reading: null }),
}));

vi.mock("../components/Toast", () => ({
  useToast: () => ({ showSuccess: vi.fn(), showError: vi.fn() }),
}));

import { CheckinResultPage, humanizeInternalCodes } from "./checkin-result-page";

describe("CheckinResultPage — literal Stitch", () => {
  it("selo + X, frase grande, mascote grande, leitura, lembrete e CTAs; extras abaixo", () => {
    const html = renderToStaticMarkup(
      <MemoryRouter
        initialEntries={[{ pathname: "/checkin-result", state: { mood: 8, energy: 7 } }]}
      >
        <CheckinResultPage />
      </MemoryRouter>,
    );

    expect(html).toContain("Check-in concluído");
    expect(html).toContain('aria-label="Fechar e voltar para Hoje"');
    // Sem guidance ainda, a frase grande é o estado de leitura; com zona
    // positiva e guidance, vira a frase do Stitch.
    expect(html).toContain("Lendo seu momento…");
    expect(html).toContain("--airia-mascot-size:168px");
    expect(html).toContain("Leitura do seu estado");
    expect(html).toContain("Humor 8 · Energia 7");
    expect(html).toContain("Voltar para Hoje");
    expect(html).toContain("Ver meus padrões");

    // Extras (próximos passos, métricas, diário) ficam abaixo dos CTAs.
    expect(html.indexOf("Ver meus padrões")).toBeLessThan(html.indexOf("Próximos passos"));
    expect(html.indexOf("Próximos passos")).toBeLessThan(html.indexOf("Registrar no Diário"));
  });
  it("código interno nunca vaza e botão Diário é pílula inline", () => {
    expect(humanizeInternalCodes('e "good_talk" pesando')).toBe('e "Conversa boa" pesando');
    const html = renderToStaticMarkup(<MemoryRouter initialEntries={[{pathname:"/checkin-result",state:{mood:7,energy:9}}]}><CheckinResultPage /></MemoryRouter>);
    expect(html).toContain("Registrar no Diário"); expect(html).toContain("border-radius:999px"); expect(html).not.toContain("cr-btn");
  });
});
