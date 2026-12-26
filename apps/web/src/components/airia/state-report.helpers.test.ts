import assert from "node:assert/strict";
import { describe, it } from "vitest";

import {
  buildAdaptiveDayLine,
  buildEnergyMoodPatterns,
  buildFactorEffects,
  buildFrequencySeries,
  buildReplanRequest,
  buildStateReport,
  energyCost,
  frequencyOf,
  trendComboLabel,
} from "./state-report.helpers.ts";

const NOW = new Date(2026, 11, 26, 10, 0, 0); // 2026-12-26

function checkins() {
  return [
    { date: "2026-12-13", humor: 4, energia: 4, factors: ["trabalho"] },
    { date: "2026-12-14", humor: 5, energia: 4, factors: ["trabalho"] },
    { date: "2026-12-20", humor: 7, energia: 8, factors: ["sol", "caminhada"] },
    { date: "2026-12-22", humor: 8, energia: 7, factors: ["sol"] },
    { date: "2026-12-24", humor: 7, energia: 8, factors: ["caminhada"] },
    { date: "2026-12-26", humor: 8, energia: 8, factors: ["sol"], recordedAt: "2026-12-26T09:00:00" },
  ];
}

const goals = [
  {
    id: "g1",
    title: "Voltar a treinar",
    completedPct: 20,
    isPrimary: true,
    subtasks: [
      { id: "s1", title: "Separar o tênis", done: true },
      { id: "s2", title: "Caminhar 10 min", done: false, scheduledFor: "2026-12-24", effortSize: "small" as const },
      { id: "s3", title: "Treino completo", done: false, scheduledFor: "2026-12-26", effortSize: "large" as const },
    ],
  },
];

describe("frequência = média humor+energia", () => {
  it("maior é melhor e a série agrega por dia", () => {
    assert.equal(frequencyOf({ humor: 8, energia: 6 }), 7);
    const series = buildFrequencySeries([
      { date: "2026-12-25", humor: 6, energia: 4 },
      { date: "2026-12-25", humor: 8, energia: 6 },
      { date: "2026-12-26", humor: 9, energia: 9 },
    ]);
    assert.deepEqual(series.map((p) => p.frequency), [6, 9]);
  });

  it("combinação de tendências humor × energia", () => {
    assert.match(trendComboLabel(1, 1), /subindo juntos/);
    assert.match(trendComboLabel(1, -1), /cansando/);
    assert.match(trendComboLabel(-1, 1), /acelerada/);
    assert.match(trendComboLabel(-1, -1), /recolher/);
    assert.match(trendComboLabel(null, 1), /sem base/);
  });

  it("fatores que sobem e derrubam a frequência, com base mínima", () => {
    const { up, down } = buildFactorEffects(checkins());
    assert.ok(up.some((e) => e.factor === "sol" && e.delta > 0));
    assert.ok(down.some((e) => e.factor === "trabalho" && e.delta < 0));
  });
});

describe("linha do dia adaptativa + replanejar sem culpa", () => {
  it("energia baixa recolhe: capacidade curta e passo leve primeiro", () => {
    const line = buildAdaptiveDayLine({
      now: NOW,
      checkins: [{ date: "2026-12-26", humor: 4, energia: 3 }],
      goals,
    });
    assert.equal(line.mode, "recolher");
    assert.equal(line.capacityMinutes, 45);
    assert.ok(line.plannedMinutes <= 45);
    assert.equal(line.overdue.length, 1);
    assert.match(buildReplanRequest(line), /sem culpa/);
  });

  it("energia alta avança com mais capacidade", () => {
    const line = buildAdaptiveDayLine({ now: NOW, checkins: checkins(), goals, journalToday: true });
    assert.equal(line.mode, "avancar");
    assert.equal(line.capacityMinutes, 150);
    assert.equal(line.moments.at(-1)?.status, "feito");
  });

  it("custo de energia por tamanho do passo", () => {
    assert.deepEqual(energyCost("small"), { minutes: 15, level: "leve" });
    assert.deepEqual(energyCost("large"), { minutes: 90, level: "pesado" });
    assert.deepEqual(energyCost(null, 40), { minutes: 40, level: "medio" });
  });
});

describe("relatório integrado cruzando tudo", () => {
  it("cruza check-in, diário, objetivos, padrões e plano com base citada", () => {
    const report = buildStateReport({
      now: NOW,
      checkins: checkins(),
      goals,
      journalSessions: [
        { id: "j1", localDate: "2026-12-25", status: "completed", summary: "Dia leve.", themes: ["trabalho"], emotions: ["calma"] },
        { id: "j2", localDate: "2026-12-26", status: "completed", summary: "Animada.", themes: ["trabalho", "corpo"], emotions: ["alegria"] },
      ],
    });
    assert.equal(report.frequency.current, 8);
    assert.ok((report.frequency.trend ?? 0) > 0);
    assert.match(report.frequency.comboLabel, /subindo|estável|melhorando|acordando/);
    assert.equal(report.goals.overdue, 1);
    assert.equal(report.journal.themes[0].value, "trabalho");
    assert.ok(report.readings.some((r) => r.includes("frequência")));
    assert.ok(report.readings.some((r) => r.includes("Fatores")));
    assert.match(report.base, /6 registro/);
  });

  it("sem base, não inventa leitura", () => {
    const report = buildStateReport({ now: NOW, checkins: [], goals: [], journalSessions: [] });
    assert.equal(report.frequency.current, null);
    assert.match(report.readings[0], /pouca base/);
    assert.equal(report.patterns.dominantQuadrant, null);
  });

  it("quadrantes energia × humor", () => {
    const patterns = buildEnergyMoodPatterns(checkins());
    assert.equal(patterns.sample, 6);
    assert.ok(patterns.quadrants.find((q) => q.id === "flow")!.count >= 3);
    assert.ok((patterns.correlation ?? 0) > 0);
  });
});

import { classifyStateCombination } from "./state-report.helpers.ts";

describe("combinações humor × energia: leitura e ação", () => {
  it("bom+bom = frequência alta, ação de avançar", () => {
    const combo = classifyStateCombination(8, 9);
    assert.equal(combo.id, "frequencia-alta");
    assert.ok(combo.frequency >= 8);
    assert.match(combo.action, /avance/);
  });

  it("humor ruim + energia alta = tensão, descarregar antes de decidir", () => {
    const combo = classifyStateCombination(3, 8);
    assert.equal(combo.id, "ansiedade-tensao");
    assert.match(combo.action, /Descarregue/);
    assert.doesNotMatch(combo.reading, /diagnóstico|transtorno|doença/);
  });

  it("equilíbrio positivo = frequência boa e ritmo constante", () => {
    const combo = classifyStateCombination(6, 7);
    assert.equal(combo.id, "equilibrio-positivo");
    assert.match(combo.action, /constante/);
  });

  it("humor baixo + energia baixa = letargia acolhedora com microação, sem diagnóstico", () => {
    const combo = classifyStateCombination(3, 2);
    assert.equal(combo.id, "letargia");
    assert.match(combo.reading, /não é preguiça/);
    assert.match(combo.action, /Microação de 2 minutos/);
    assert.doesNotMatch(combo.reading, /depressão|transtorno|diagnóstico/);
  });

  it("bem mas cansada protege o descanso", () => {
    assert.equal(classifyStateCombination(8, 3).id, "bem-cansada");
  });
});
