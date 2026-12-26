import assert from "node:assert/strict";
import { describe, it } from "vitest";

import {
  buildCreateObjectivePayload,
  buildPreviewRequest,
  previewSteps,
} from "./quick-objective.helpers.ts";

describe("quick objective helpers (centro: falar/escrever)", () => {
  it("keeps free speech whole in the note and caps the seed title", () => {
    const long = "quero ".repeat(120).trim();
    const request = buildPreviewRequest(long, "pt-BR");
    assert.equal(request.title.length, 300);
    assert.equal(request.note, long.slice(0, 4000));
    assert.equal(request.locale, "pt-BR");
  });

  it("reads steps from suggestedSubgoals, falling back to tasks", () => {
    assert.deepEqual(
      previewSteps({ suggestedSubgoals: [{ title: "Caminhar 10 min", doneWhen: "10 min feitos" }] }),
      [{ title: "Caminhar 10 min", doneWhen: "10 min feitos", cost: { minutes: 15, level: "leve" } }],
    );
    assert.deepEqual(
      previewSteps({
        tasks: [
          { id: "m1", title: "Marco", level: 1 },
          { id: "a1", title: "Separar o tênis", level: 2 },
        ],
      }),
      [{ title: "Separar o tênis", doneWhen: "Separar o tênis", cost: { minutes: 15, level: "leve" } }],
    );
    assert.deepEqual(previewSteps(null), []);
  });

  it("builds the create payload from the preview without the read-only order", () => {
    const payload = buildCreateObjectivePayload(
      "quero voltar a treinar",
      {
        suggestedTitle: "Voltar a treinar com leveza",
        resultDefinition: "Treinar 3x por semana sem dor",
        suggestedSubgoals: [
          { id: "s1", title: "Caminhar 10 min", doneWhen: "10 min", order: 0, effortSize: "small" },
        ],
      },
      "pt-BR",
      new Date("2026-12-26T12:00:00.000Z"),
    );
    assert.equal(payload.title, "Voltar a treinar com leveza");
    assert.equal(payload.resultDefinition, "Treinar 3x por semana sem dor");
    assert.equal(payload.subgoals.length, 1);
    assert.equal("order" in payload.subgoals[0], false);
    assert.equal(payload.notes[0].content, "quero voltar a treinar");
    assert.equal(payload.notes[0].source, "origin");
  });

  it("creates directly from what she wrote when there is no preview", () => {
    const payload = buildCreateObjectivePayload("ler 10 páginas por dia", null, "pt-BR");
    assert.equal(payload.title, "ler 10 páginas por dia");
    assert.deepEqual(payload.subgoals, []);
  });
});
