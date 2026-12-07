/**
 * Detector compartilhado de meta-tarefas burocráticas ("escreva o resultado",
 * "registre o que foi feito", "identifique o que está disponível", etc.).
 *
 * Fonte única usada pelo motor de desdobramento com Gemini (server.ts),
 * pelo contrato de ação concreta do backend (action-quality.ts) e pela tela
 * de Objetivos para sinalizar caminhos legados com botão de refazer.
 */

export type MetaTaskCheckResult =
  | { isMetaTask: false }
  | { isMetaTask: true; reason: string; code: MetaTaskCode };

export type MetaTaskCode =
  | "write_about_goal"
  | "write_outcome"
  | "log_what_was_done"
  | "identify_available"
  | "note_next_steps"
  | "circular_first_step"
  | "generic_prepare_items";

function normalizeForMatch(value: string): string {
  return value
    .trim()
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase()
    .replace(/[^\w\s]/g, " ")
    .replace(/\s+/g, " ")
    .trim();
}

const META_TASK_RULES: Array<{ code: MetaTaskCode; reason: string; pattern: RegExp; alwaysBlock?: boolean }> = [
  {
    code: "write_outcome",
    reason: "Pede para escrever o resultado esperado em vez de agir no objetivo.",
    alwaysBlock: true,
    pattern:
      /^(escrev\w*|anot\w*|registr\w*|descrev\w*|defin\w*|list\w*|write(\s+down)?|note(\s+down)?|describe|record)\s+(o\s+)?(resultado|sucesso|criterio|objetivo|motivo|porque|por\s+que|como\s+sera|como\s+voce\s+vai\s+saber|the\s+(expected\s+)?(outcome|result|goal|why))\b/i,
  },
  {
    code: "write_about_goal",
    reason: "Pede para escrever sobre o que quer, está fazendo ou vai fazer em vez de executar.",
    alwaysBlock: true,
    pattern:
      /^(escrev\w*|anot\w*|registr\w*|descrev\w*|coloc\w*\s+no\s+papel|write(\s+down)?|note(\s+down)?|jot\s+down)\s+(sobre\s+)?(o\s+que\s+(voce|vc|eu)\s+)?(gostaria|quer|deseja|pretende|esta\s+fazendo|vai\s+fazer|fez|ja\s+fez|precisa\s+fazer|espera|sente|imagina|what\s+you\s+(want|would\s+like|are\s+doing|will\s+do|plan\s+to\s+do|need\s+to\s+do|did))\b/i,
  },
  {
    code: "write_about_goal",
    reason: "Pede para escrever sobre o próprio hábito/intenção em vez de fazer uma ação real.",
    alwaysBlock: true,
    pattern:
      /^(escrev\w*|anot\w*|registr\w*)\s+(em\s+uma\s+frase\s+)?(o\s+que\s+(fara|significa|e\s+importante|te\s+impede|esta\s+travando|voce\s+pensa)|como\s+esta\s+(sua|a)\s+(rotina|situacao|realidade|energia))\b/i,
  },
  {
    code: "log_what_was_done",
    reason: "Registrar que concluiu não é uma etapa real da tarefa.",
    alwaysBlock: true,
    pattern:
      /^(registr\w*|anot\w*|document\w*|report\w*|marc\w*\s+que|log|record|document|track)\s+(o\s+que\s+(foi\s+feito|fez|aconteceu|conseguiu|foi\s+cozinhado|foi\s+concluido|voce\s+fez|funcionou)|que\s+(completou|concluiu|terminou|fez|realizou)|o\s+progresso|seu\s+progresso|a\s+conclusao|a\s+atividade\s+(feita|concluida)|o\s+avanco|what\s+(was\s+done|you\s+did|happened)|your\s+progress|progress\s+made|completion|that\s+you\s+(finished|completed))\b/i,
  },
  {
    code: "log_what_was_done",
    reason: "Fechar a tarefa pedindo anotação de conclusão é burocracia vazia.",
    alwaysBlock: true,
    pattern:
      /\b(registrar|anotar)\s+(que\s+)?(completou|concluiu|fez\s+a\s+atividade|o\s+que\s+foi\s+feito|o\s+progresso\s+alcancado)\b/i,
  },
  {
    code: "identify_available",
    reason: "Fórmula genérica ('identificar o que está disponível') sem ação concreta.",
    alwaysBlock: true,
    pattern:
      /^(identifi(?:c|qu)\w*|mape\w*|levant\w*|list\w*|verifi(?:c|qu)\w*|che(?:c|qu)\w*|identify|map|list|check)\s+(o\s+que\s+esta\s+disponivel|quais\s+recursos\s+(voce\s+tem|estao\s+disponiveis)|os\s+recursos\s+disponiveis|as\s+opcoes\s+disponiveis|what\s+is\s+available|available\s+resources|available\s+options)\b/i,
  },
  {
    code: "identify_available",
    reason: "Fórmula genérica ('identificar obstáculos/barreiras/necessidades').",
    alwaysBlock: true,
    pattern:
      /^(identifi(?:c|qu)\w*|anot\w*|list\w*|escrev\w*|identify|list|write)\s+(os\s+|as\s+|possiveis\s+|principais\s+|seus\s+|suas\s+)?(obstaculos|barreiras|dificuldades|travas|impedimentos|blockers|obstacles|barriers)\b/i,
  },
  {
    code: "note_next_steps",
    reason: "Pede para listar ou anotar passos em vez de já entregar os passos reais.",
    alwaysBlock: true,
    pattern:
      /^(anot\w*|list\w*|escrev\w*|defin\w*|planej\w*|registr\w*|note|list|write|define|plan)\s+(a\s+primeira\s+acao|o\s+primeiro\s+passo|um\s+(pequeno\s+)?primeiro\s+passo|(?:os|seus)\s+proximos\s+passos|(?:o|seu)\s+proximo\s+passo|(?:as|suas)\s+proximas\s+acoes|as\s+etapas|um\s+plano\s+de\s+acao|the\s+first\s+step|a\s+small\s+first\s+step|(?:your\s+)?next\s+steps|action\s+plan)\b/i,
  },
  {
    code: "note_next_steps",
    reason: "Pede para salvar e definir o próximo passo genérico.",
    alwaysBlock: true,
    pattern: /^(salvar|guardar)\s+e\s+definir\s+o\s+proximo\s+passo\b/i,
  },
  {
    code: "circular_first_step",
    reason: "Passo circular que apenas repete o objetivo sem quebrar em movimento real.",
    alwaysBlock: true,
    pattern:
      /^(realizar|fazer|executar|completar|concluir)\s+uma\s+primeira\s+versao\s+de\b/i,
  },
  {
    code: "generic_prepare_items",
    reason: "Passo vago ('itens ou ferramentas necessárias') sem nomear nada real do domínio.",
    alwaysBlock: true,
    pattern:
      /^(separar|reunir|juntar|pegar|gather|collect)\s+(os\s+|as\s+)?(itens\s+ou\s+ferramentas|ferramentas\s+ou\s+itens|materiais?\s+necessarios?|coisas\s+necessarias|recursos\s+necessarios|necessary\s+(items|tools|materials))\b/i,
  },
];

/** Detecta se o próprio objetivo da usuária envolve escrita/registro real. */
const WRITING_OR_LOGGING_GOAL_RE =
  /\b(escrever|redigir|livro|capitulo|artigo|redacao|tcc|monografia|dissertacao|relatorio|diario|blog|newsletter|roteiro|poema|carta|email|e-mail|post|planilha|controle\s+financeiro|gastos|orcamento|journal|essay|write|report|blog|budget|book|thesis)\b/i;

/** Regra mais leve aplicada apenas quando o objetivo NÃO é de escrita/registro. */
const NON_WRITING_META_RE =
  /^(escrev\w*|anot\w*|write(\s+down)?|jot\s+down)\s+(um\s+resumo|suas\s+ideias|seus\s+pensamentos|uma\s+reflexao|uma\s+nota\s+sobre|a\s+summary|your\s+thoughts|ideas\s+about)\b/i;

export function checkMetaTask(title: string, goalTitle?: string): MetaTaskCheckResult {
  const normalized = normalizeForMatch(title);
  if (!normalized) return { isMetaTask: false };

  for (const rule of META_TASK_RULES) {
    if (rule.pattern.test(normalized)) {
      return { isMetaTask: true, code: rule.code, reason: rule.reason };
    }
  }

  const goalIsWriting = goalTitle ? WRITING_OR_LOGGING_GOAL_RE.test(normalizeForMatch(goalTitle)) : false;
  if (!goalIsWriting && NON_WRITING_META_RE.test(normalized)) {
    return {
      isMetaTask: true,
      code: "write_about_goal",
      reason: "Pede reflexão escrita em um objetivo que pede ação prática direta.",
    };
  }

  return { isMetaTask: false };
}

export function isMetaTaskTitle(title: string, goalTitle?: string): boolean {
  return checkMetaTask(title, goalTitle).isMetaTask;
}

export type LegacyBreakdownSummary = {
  hasLegacyMetaTasks: boolean;
  legacyCount: number;
  openCount: number;
  flaggedTitles: string[];
};

export function inspectGoalForLegacyMetaTasks(
  goalTitle: string,
  actions: ReadonlyArray<{ title: string; done?: boolean; status?: string | null }>,
): LegacyBreakdownSummary {
  const open = actions.filter(
    (action) => !action.done && action.status !== "rejected" && action.status !== "deferred",
  );
  const flaggedTitles: string[] = [];
  for (const action of open) {
    if (isMetaTaskTitle(action.title, goalTitle)) {
      flaggedTitles.push(action.title);
    }
  }
  return {
    hasLegacyMetaTasks: flaggedTitles.length > 0,
    legacyCount: flaggedTitles.length,
    openCount: open.length,
    flaggedTitles,
  };
}
