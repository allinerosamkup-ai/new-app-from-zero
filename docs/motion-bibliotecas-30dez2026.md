# Bibliotecas de animação de UI — avaliação para o Airia (30/12/2026)

Pedido da Alinê a partir do post "8 bibliotecas para movimentos mais
refinados": achar, instalar as adequadas ao projeto atual e implementar.
Critério: mobile primeiro, PWA leve, visual calmo pastel, dado real,
prefers-reduced-motion, nada que pese ou brigue com o sistema visual.

| Biblioteca | Decisão | Por quê |
|---|---|---|
| Motion | **Já estava** (framer-motion 11.18.2, usado em 10 telas) | Motion é o nome novo do framer-motion; instalar `motion` ao lado duplicaria ~50 kB gzip. Mantido e padronizado via `src/lib/motion-tokens.ts`. |
| NumberFlow | **Instalado** `@number-flow/react@0.6.2` (MIT) | Número rolando dígito a dígito quando o valor real muda: frequência na Home, médias e check-ins em Padrões. Pequeno, respeita reduced-motion, formata pt-BR (7,5 com vírgula). |
| Bézier Easing | Adaptado, sem instalar | CSS/framer-motion já avaliam `cubic-bezier` nativamente; as curvas viraram tokens nomeados (outSoft/inQuick/inOutCalm). Instalar a lib só serviria para calcular curva em JS, que não precisamos. |
| Magic UI | Ideia adaptada, sem instalar | Registros copy-paste pensados para Tailwind v4 + shadcn; o Airia usa Tailwind 3.4 + CSS próprio. A entrada blur-fade foi refeita com o Motion existente (tokens `blurFade`). Efeitos de marketing (beam, partículas, shimmer) não combinam com o app calmo. |
| React Bits | Não | Efeitos chamativos/WebGL para landing; pesado e fora do tom pastel/minimalista no celular. Licença MIT + Commons Clause também limita redistribuir componentes. |
| Animate UI | Não | Mesma família de registro shadcn/Tailwind v4; duplicaria o que o Motion já faz nas telas. |
| AffectUI | Não | Exige React 19 (Airia: React 18.3) e é UI para agentes de IA (traces, handoffs), não para a usuária final. Parte boa é Pro pago. |
| dnd kit | Depois, se precisar | É arrastar-e-soltar, não animação de estado. Serve um dia para reordenar passos do objetivo com o dedo — feature própria, não entra como enfeite. |

## O que mudou no app

- `apps/web/src/lib/motion-tokens.ts`: curvas, durações (saída mais rápida
  que entrada), molas de toque/card/folha, blur-fade e cascata curta.
- `apps/web/src/components/airia/AnimatedScore.tsx`: número animado com
  NumberFlow, `tabular-nums`, locale do app, "—" sem dado (nunca inventa).
- Home: chips humor/energia/frequência entram em cascata blur-fade e os
  números rolam quando um check-in novo muda o valor.
- Padrões: cards de média entram em cascata e os números rolam ao trocar
  de período/dado.
- Teste de regressão: `motion-tokens.test.ts`.
