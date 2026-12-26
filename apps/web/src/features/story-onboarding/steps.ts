/**
 * Conteúdo do primeiro acesso (executado apenas no primeiro uso).
 *
 * 10 passos do Stitch (boas-vindas → convite), com a intenção cedo: logo
 * depois do objetivo, antes das perguntas de estado. Nome/sexo/ciclo ficam
 * recolhidos e opcionais no passo 1, com explicação simples do uso.
 * Passo de escolha única (objetivo, momento de vida) avança sozinho ao
 * tocar; os demais seguem no botão Continuar. Sem diagnósticos clínicos
 * nem pergunta de medicação.
 */

import type { BlockerId } from './reading';
import type { PresenceState } from '../aura/presence-flow';

export type Choice = { id: string; label: string; hint?: string };

export const SEX_CHOICES: Choice[] = [
  { id: 'female', label: 'Feminino' },
  { id: 'male', label: 'Masculino' },
];

/** Alias preservado para compatibilidade de imports existentes. */
export const BIOLOGICAL_SEX_CHOICES: Choice[] = SEX_CHOICES;

export const CYCLE_LENGTH_CHOICES: Array<Choice & { days: number }> = [
  { id: '25', label: '24–26 dias', days: 25 },
  { id: '28', label: '28 dias', hint: 'média comum', days: 28 },
  { id: '31', label: '30–32 dias', days: 31 },
  { id: 'irregular', label: 'Não sei / varia', hint: 'usar 28 como base', days: 28 },
];

export const PRESENCE_CHOICES: Array<Choice & { id: PresenceState }> = [
  { id: 'past', label: 'No passado', hint: 'remoendo o que já foi' },
  { id: 'present', label: 'No presente', hint: 'aqui e agora' },
  { id: 'future', label: 'No futuro', hint: 'acelerada ou preocupada' },
];

export const FEELINGS: Choice[] = [
  { id: 'Em paz', label: 'Em paz' },
  { id: 'Animada', label: 'Animada' },
  { id: 'Cansada', label: 'Cansada' },
  { id: 'Acelerada', label: 'Acelerada' },
  { id: 'Travada', label: 'Travada' },
  { id: 'Sensível', label: 'Sensível' },
  { id: 'Sobrecarregada', label: 'Sobrecarregada' },
  { id: 'Confusa', label: 'Confusa' },
];

export const DRAINS: Choice[] = [
  { id: 'Dormir mal', label: 'Dormir mal' },
  { id: 'Cobrança', label: 'Cobrança' },
  { id: 'Decisão demais', label: 'Decisão demais' },
  { id: 'Barulho e gente', label: 'Barulho e gente' },
  { id: 'Trabalho acumulado', label: 'Trabalho acumulado' },
  { id: 'Tela demais', label: 'Tela demais' },
  { id: 'Conflito', label: 'Conflito' },
  { id: 'Bagunça em volta', label: 'Bagunça em volta' },
];

export const RESTORERS: Choice[] = [
  { id: 'Silêncio', label: 'Silêncio' },
  { id: 'Movimento', label: 'Movimento' },
  { id: 'Ar livre', label: 'Ar livre' },
  { id: 'Dormir', label: 'Dormir' },
  { id: 'Música', label: 'Música' },
  { id: 'Boa conversa', label: 'Boa conversa' },
  { id: 'Respirar e pausar', label: 'Respirar e pausar' },
  { id: 'Terminar algo', label: 'Terminar algo' },
];

export const BLOCKERS: Array<Choice & { id: BlockerId }> = [
  { id: 'start', label: 'Começar', hint: 'sei o que fazer, mas não saio do lugar' },
  { id: 'prioritize', label: 'Escolher por onde', hint: 'penso tanto antes que o dia passa' },
  { id: 'finish', label: 'Terminar', hint: 'começo várias e não fecho nenhuma' },
  { id: 'consistency', label: 'Manter presença e ritmo', hint: 'engato uns dias e perco o fio' },
  { id: 'remember', label: 'Lembrar no momento certo', hint: 'só volta na cabeça depois' },
];

export const APP_FOCUS_CHOICES: Choice[] = [
  {
    id: 'presence_flow',
    label: 'Voltar ao presente e entrar em flow',
    hint: 'acalmar a mente e focar com leveza',
  },
  {
    id: 'understand_rhythm',
    label: 'Entender meu humor e energia',
    hint: 'perceber padrões reais do meu dia e ciclo',
  },
  {
    id: 'organize_without_guilt',
    label: 'Organizar o dia sem culpa',
    hint: 'dar passos do tamanho da minha energia',
  },
  {
    id: 'manifest_goals',
    label: 'Manifestar e tirar metas do papel',
    hint: 'alinhar intenção com ações concretas',
  },
  {
    id: 'restore_energy',
    label: 'Recuperar energia e descanso',
    hint: 'respeitar meus limites antes de esgotar',
  },
];

export const GOAL_SHORTCUTS: Choice[] = [
  { id: 'Voltar a me mexer', label: 'Voltar a me mexer' },
  { id: 'Ter uma manhã que caiba na minha energia', label: 'Criar uma manhã mais leve' },
  { id: 'Colocar pendências do trabalho em dia', label: 'Pôr o trabalho em dia' },
  { id: 'Organizar um espaço da casa', label: 'Organizar um espaço da casa' },
  { id: 'Organizar minhas finanças', label: 'Organizar as finanças' },
  { id: 'Cuidar melhor do meu sono', label: 'Dormir melhor' },
];

export const LIST_PREFERENCE: Choice[] = [
  { id: 'one_at_a_time', label: 'Uma coisa de cada vez' },
  { id: 'whole_picture', label: 'O quadro inteiro' },
];

export const STORY_STEP_IDS = [
  'welcome',
  'objective',
  'intention',
  'moodEnergy',
  'sleep',
  'lifeMoment',
  'weighs',
  'wantFeel',
  'result',
  'invite',
] as const;

export type StoryStepId = (typeof STORY_STEP_IDS)[number];

/**
 * Sequência canônica dos 10 passos, igual para qualquer sexo (sexo/ciclo
 * são opcionais e nunca mudam a profundidade do fluxo). A intenção vem no
 * passo 3, cedo, para a pessoa dizer o que quer antes de responder sobre
 * como está.
 */
export const STORY_STEPS: StoryStepId[] = [...STORY_STEP_IDS];

export function resolveActiveOnboardingSteps(_sex?: string | null): StoryStepId[] {
  return [...STORY_STEP_IDS];
}

/**
 * Passos de escolha única: tocar numa opção já avança, sem precisar do
 * botão Continuar (que continua visível como alternativa).
 *
 * Fora da lista de propósito:
 * - welcome: tem nome/sexo/ciclo opcionais para preencher com calma;
 * - intention: texto livre/sugestão editável, a pessoa pode ajustar;
 * - moodEnergy/sleep: mais de uma resposta no mesmo passo;
 * - weighs/wantFeel: escolha múltipla;
 * - result/invite: leitura e plano, avanço sempre consciente.
 */
export const AUTO_ADVANCE_STEPS = new Set<StoryStepId>(['objective', 'lifeMoment']);

export function shouldAutoAdvance(step: StoryStepId): boolean {
  return AUTO_ADVANCE_STEPS.has(step);
}

/** Próximo passo da sequência, ou null no último. */
export function nextStoryStep(step: StoryStepId): StoryStepId | null {
  const index = STORY_STEP_IDS.indexOf(step);
  return index >= 0 && index < STORY_STEP_IDS.length - 1 ? STORY_STEP_IDS[index + 1] : null;
}
