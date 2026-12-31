// Tokens de movimento do Airia — uma fonte só para curvas e molas.
//
// Origem (30/12/2026, lista da Alinê): Motion (já era o framer-motion
// instalado), curvas no espírito do Bézier Easing e entrada blur-fade no
// espírito do Magic UI — adaptados aqui, sem biblioteca nova de efeito.
// Regra da casa: movimento explica mudança de estado, nunca enfeita à toa;
// saída mais rápida que entrada; tudo respeita prefers-reduced-motion
// (MotionConfig reducedMotion="user" no main.tsx).

/** Curvas Bézier nomeadas — usar em CSS e no framer-motion. */
export const EASE = {
  /** Entrada suave, pouso macio (cards, chips). */
  outSoft: [0.22, 1, 0.36, 1] as const,
  /** Saída rápida, sem arrastar. */
  inQuick: [0.55, 0, 1, 0.45] as const,
  /** Vai e volta equilibrado (folhas, modais). */
  inOutCalm: [0.65, 0, 0.35, 1] as const,
} as const;

export const EASE_CSS = {
  outSoft: "cubic-bezier(0.22, 1, 0.36, 1)",
  inQuick: "cubic-bezier(0.55, 0, 1, 0.45)",
  inOutCalm: "cubic-bezier(0.65, 0, 0.35, 1)",
} as const;

/** Durações em segundos (framer-motion). */
export const DURATION = {
  tap: 0.12,
  enter: 0.38,
  exit: 0.22,
  page: 0.45,
} as const;

/** Molas físicas — toque e seleção respondem como objeto real. */
export const SPRING = {
  /** Botão/chip apertado: rápido, sem balançar. */
  tap: { type: "spring", stiffness: 500, damping: 32, mass: 0.6 } as const,
  /** Card entrando: macio, um respiro de overshoot. */
  card: { type: "spring", stiffness: 260, damping: 26, mass: 0.9 } as const,
  /** Folha/modal subindo. */
  sheet: { type: "spring", stiffness: 320, damping: 34, mass: 1 } as const,
} as const;

/**
 * Entrada blur-fade (ideia do Magic UI, feita com o Motion que já temos):
 * sobe 8px, desfoca para nítido. Um efeito por tela, não em tudo.
 */
export const blurFade = {
  initial: { opacity: 0, y: 8, filter: "blur(6px)" },
  animate: { opacity: 1, y: 0, filter: "blur(0px)" },
  exit: { opacity: 0, y: -4, filter: "blur(4px)" },
} as const;

export const blurFadeTransition = (delay = 0) => ({
  duration: DURATION.enter,
  delay,
  ease: EASE.outSoft,
});

/** Cascata curta para grupos pequenos (chips, stats): 45ms entre itens. */
export const staggerDelay = (index: number, step = 0.045) => index * step;
