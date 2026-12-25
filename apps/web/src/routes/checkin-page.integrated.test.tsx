import { renderToStaticMarkup } from "react-dom/server";
import { MemoryRouter } from "react-router-dom";
import { vi } from "vitest";
import { readFileSync } from "node:fs";
import { resolve } from "node:path";

vi.mock("react-i18next", async (importOriginal) => {
  const actual = await importOriginal<typeof import("react-i18next")>();
  return {
    ...actual,
    useTranslation: () => ({
      t: (key: string, fallback?: string | Record<string, unknown>) =>
        typeof fallback === "string" ? fallback : key,
      i18n: { language: "pt-BR" },
    }),
  };
});

vi.mock("../features/aura/store", () => ({
  useAuraStore: () => {
    const yesterday = new Date();
    yesterday.setDate(yesterday.getDate() - 1);
    const key = [
      yesterday.getFullYear(),
      String(yesterday.getMonth() + 1).padStart(2, "0"),
      String(yesterday.getDate()).padStart(2, "0"),
    ].join("-");
    return {
      state: {
        checkinHistory: [{ date: key, humor: 8, energia: 7 }],
        cycleStart: null, cycleLength: null, lutealLength: null,
      },
      setMood: vi.fn(),
      addCheckin: vi.fn(),
      setPreviewMoodPhase: vi.fn(),
    };
  },
}));

vi.mock("../i18n", async (importOriginal) => {
  const actual = await importOriginal<typeof import("../i18n")>();
  return {
    ...actual,
    resolveIntlLocale: () => "pt-BR",
    useLocalizedCopy: () => (pt: string) => pt,
  };
});

import { CheckinPage } from "./checkin-page";

describe("CheckinPage integrated flow", () => {
  it("renders approved five steps with every section preserved and one final registration action", () => {
    const html = renderToStaticMarkup(
      <MemoryRouter initialEntries={["/checkin"]}>
        <CheckinPage />
      </MemoryRouter>,
    );

    expect(html).toContain('data-testid="checkin-contextual-flow"');
    // Passo 1 literal Stitch: H1, mascote, selo de ontem, pré-preenchido
    // (8/7), extremos nomeados e os 8 chips — sem voz neste passo.
    expect(html).toContain("Como está seu estado?");
    expect(html).toContain("Sinta seu momento atual sem tentar mudar nada.");
    expect(html).toContain("Sugerido a partir de ontem — ajuste se mudou");
    expect(html).toContain("1 · Pesado");
    expect(html).toContain("10 · Radiante");
    expect(html).toContain("1 · Esgotada");
    expect(html).toContain("10 · Vibrante");
    for (const chip of ["Serena", "Grata", "Confiante", "Animada", "Cansada", "Ansiosa", "Pensativa", "Leve"]) {
      expect(html).toContain(chip);
    }
    expect(html).not.toContain("Gravar um áudio rápido");
    expect(html).toContain('data-section="mood-energy"');
    expect(html).not.toContain('data-choice-group="capacity"');
    expect(html).not.toContain('data-choice-group="priority-goal"');
    expect(html).toContain("Passo\u00A01\u00A0de\u00A05");
    const source = readFileSync(resolve(process.cwd(), "src/routes/checkin-page.tsx"), "utf8");
    for (const section of ["mood-energy","presence","influences","optional-context","voice-note"]) {
      expect(source).toContain(`section="${section}"`);
    }
    expect(source).toContain("Não identifiquei um fator agora");
    expect(source).toContain("Concluir check-in");
    expect(source).not.toContain('section="voice-emotion"');
    // Passo 2: 6 chips de mente + intenção em textarea com presets.
    for (const chip of ["Mente clara", "Presente", "Acelerada", "Dispersa", "Tranquila", "Sobrecarregada"]) {
      expect(source).toContain(chip);
    }
    expect(source).toContain('id="checkin-intention"');
    expect(source).toContain("Manter a calma");
    expect(source).toContain("Focar no essencial");
    // Passo 3: 10 áreas com ícone; extras recolhidos abaixo.
    for (const area of ["Sono", "Manhã ao sol", "Trabalho", "Relações", "Movimento físico", "Alimentação", "Redes sociais", "Natureza", "Finanças", "Descanso"]) {
      expect(source).toContain(area);
    }
    expect(source).toContain("Mais fatores");
    // Passo 4: 6 escalas 1–5 visíveis no card.
    for (const scale of ["Sono", "Clareza", "Irritabilidade", "Físico", "Carga social", "Foco"]) {
      expect(source).toContain(`FivePointScale label={l("${scale}"`);
    }
    // Passo 5: microfone grande, divisor e textarea.
    expect(source).toContain("Gravar um áudio rápido");
    expect(source).toContain("ou escreva livremente");
    expect(source).toContain("Escreva livremente sobre seu momento");
    // Header: passo centralizado; seta volta passo, passo 1 sai.
    expect(source).toContain('textAlign: "center"');
    expect(source).toContain("if (step > 1) setStep(step - 1); else navigate(-1)");
    // Aviso sem terracota/vermelho: rosa/sálvia.
    expect(source).not.toContain("#C44444");
    expect(source).not.toContain("#A24B43");
    expect(source).toContain("#FFD9DE");
    expect(html).not.toContain("Adicionar contexto");
    expect(html).not.toContain("checkin.stepOf");
    expect(source).toContain("<fieldset");
    expect(source).toContain("<legend");
    expect(source).toContain('htmlFor="checkin-note"');
    expect(source).toContain('id="checkin-note"');
    expect(html).toContain('aria-live="polite"');
    expect(source).toContain('data-choice-group="menstrual-status"');
    expect(source).toContain('group="medication-status"');
    expect(source).toContain('group="hyperfocus-status"');
    expect(source).toContain('data-choice-group="day-type"');
  });

  it("keeps conditional flow controls semantically grouped and never navigates a queued receipt", () => {
    const source = readFileSync(resolve(process.cwd(), "src/routes/checkin-page.tsx"), "utf8");

    /**
     * O ciclo é calculado, não re-perguntado.
     *
     * "Dia do fluxo" saiu: pedir para a pessoa contar em que dia da menstruação
     * ela está é pedir que ela faça a soma que o app tem os dados para fazer —
     * e a pergunta "está menstruada hoje?" voltava todo dia, inclusive na
     * véspera de ela já ter respondido. O único fato que nenhum cálculo deduz é
     * QUANDO começou; daí sai dia do ciclo, fase, próxima menstruação e janela
     * fértil (`apps/backend/src/lib/menstrual-cycle.ts`).
     *
     * A intensidade fica, porque é o outro dado que não se deduz.
     */
    expect(source).not.toContain('data-choice-group="flow-day"');
    expect(source).not.toContain('Está menstruada hoje?');
    expect(source).toContain('Minha menstruação começou hoje');

    /**
     * Marcar o início é UM toque, não um par.
     *
     * "Sim / Ainda não" é falso par: se a menstruação não começou, a pessoa não
     * toca em nada, e a ausência do toque já é a resposta. Pedir um segundo
     * toque para registrar um não-evento é cobrar trabalho por nada.
     */
    expect(source).not.toMatch(/group="menstrual-status"[\s\S]{0,400}\bno=\{/);
    expect(source).not.toContain('Ainda não", "Not yet"');
    expect(source).toContain('data-choice-group="flow-intensity"');
    // O ciclo mora só nos extras do passo 4: não vaza para todos os passos.
    expect(source.indexOf('data-choice-group="menstrual-status"'))
      .toBeGreaterThan(source.indexOf('section="optional-context"'));
    expect(source.indexOf('data-choice-group="menstrual-early"'))
      .toBeGreaterThan(source.indexOf('section="optional-context"'));
    expect(source).not.toContain('Hoje você lida melhor com algo:');
    expect(source).not.toContain('O que mais precisa da sua atenção hoje?');
    expect(source).toMatch(/outcome\.status === "queued"[\s\S]{0,900}return;[\s\S]{0,180}finalizeContextualCheckin/);
  });

  it("instruments every semantic check-in outcome without sending health values or free text", () => {
    const source = readFileSync(resolve(process.cwd(), "src/routes/checkin-page.tsx"), "utf8");
    for (const eventName of [
      "checkin.opened.v1",
      "checkin.optional_context_toggled.v1",
      "checkin.voice_requested.v1",
      "checkin.voice_failed.v1",
      "checkin.submit_attempted.v1",
      "checkin.validation_blocked.v1",
      "checkin.completed.v1",
      "checkin.queued.v1",
      "checkin.save_failed.v1",
    ]) {
      expect(source).toContain(eventName);
    }
    expect(source).toContain("missingFieldCodes");
    expect(source).toContain("optionalFieldsCount");
    expect(source).toContain("hasOptionalContext");
    expect(source).toContain("failureCode");
  });
});
