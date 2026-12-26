export type JornadaStepLike = {
  n: number;
  titulo: string;
  tema?: string;
  exercicio?: string;
  faseBaixa?: string;
};

export function buildJornadaObjectivePayload(step: JornadaStepLike, locale: string) {
  const title = `Jornada Consigo Mesmo — ${step.titulo}`.slice(0, 300);
  const exercise = step.exercicio?.trim() || step.tema?.trim() || step.titulo;
  return {
    title,
    locale,
    subgoals: [{
      id: `jornada-passo-${step.n}`,
      title: exercise.slice(0, 300),
      done: false,
      doneWhen: exercise.slice(0, 300),
      effortSize: "small",
      aiGenerated: false,
      basedOn: "stated",
      stepKind: "action",
    }],
    notes: [{
      id: `jornada-origin-${step.n}`,
      content: `Passo ${step.n} da Jornada Consigo Mesmo: ${step.titulo}${step.tema ? ` — ${step.tema}` : ""}`.slice(0, 2000),
      createdAt: new Date().toISOString(),
      source: "origin",
    }],
  };
}
