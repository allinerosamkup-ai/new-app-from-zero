# Airia

Assistente pessoal de humor, energia e agenda adaptativa. Acompanha humor,
energia e ciclo, ajuda a voltar ao estado presente, entrar em flow e
transformar intenções e objetivos em ações reais, no seu ritmo.

> Foco atual: mobile, por enquanto em PWA (`apps/web`).
> Produção: https://airia.pro

## Estrutura

Monorepo (`airia-monorepo`):

- `apps/web` — PWA (Vite + React + Tailwind), o app em uso no momento
- `apps/mobile` — app Expo/React Native (`Airia`, `pro.airia.app`)
- `apps/backend` — API Express + Supabase
- `packages/` — `database`, `domain`, `shared`
- `supabase/` — migrations e Edge Functions
- `server.ts` — servidor na raiz (desenvolvimento/produção)
- `docs/` — estratégia, produto, arquitetura, qualidade e memória de agentes

## Como rodar

```bash
# Web (PWA) — http://localhost:3000
npm run dev --workspace=apps/web

# Servidor raiz (Express)
 npm run dev

# Mobile (Expo)
cd apps/mobile && npm start

# Testes do backend
npm run test -w apps/backend
```

## Documentos de referência

- `AGENTS.md` — regras de trabalho e governança multiagente (obrigatória)
- `CLAUDE.md` — instruções do repositório
- `docs/product/PRODUCT_CONSTITUTION.md` — fonte canônica do comportamento do produto
- `docs/agent-memory/CURRENT_STATE.md` — estado atual do trabalho
- `docs/quality/` — rubrica, cenários e templates de ticket

## Nome do projeto

O nome do produto é **Airia**. Os nomes que aparecem no repositório:

| Onde | Nome | Situação |
|---|---|---|
| Produto / app (Expo, `pro.airia.app`) | Airia | certo |
| Pacote raiz (`package.json`) | `airia-monorepo` | certo |
| Repositório no GitHub | `new-app-from-zero` | nome provisório da criação — renomear é uma ação nas Configurações do repositório, não dá para fazer por PR |
| Pacotes (`apps/*`, `packages/*`) | `@app/web`, `@app/mobile`, `@app/backend`, `@app/database` | escopo genérico `@app`; alinhar para `@airia/*` é refatoração futura (mexe em imports) |

Decisões pendentes (para a titular):

1. Renomear o repositório para `airia` nas Configurações do GitHub?
2. A pasta local no Windows é `C:\Users\allin\Projetos\Apps\new-app-fron-zero`
   (com erro de digitação), registrada em `docs/` e nos logs antigos.
   Renomear a pasta local e corrigir os documentos, ou deixar como está?

## Decisões separadas (fora deste PR)

- **PR #12 — migração das chaves Supabase para publishable/secret**: decisão
  própria, não tocada por este PR.
- Merge em `master` e deploy exigem autorização explícita + CI verde + nota ≥ 8
  (ver `AGENTS.md`).
