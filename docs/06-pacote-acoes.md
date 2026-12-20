# Documento 6 — Pacote de Ação: Como usar os documentos com outras IAs

## 1. Visão geral

Você tem os documentos fundadores 00–06, o posicionamento canônico no documento 07 e a Constituição do produto. Agora é só colar na IA certa, na ordem certa, para gerar:

- Telas visuais (Figma).
- Código clonado/adaptado (dev).
- Textos e tom da IA (copy).
- Análises de dados (analytics).

**Regra geral:** sempre leia primeiro o posicionamento canônico (`docs/07-marketing-posicionamento.md`) e a Constituição (`docs/product/PRODUCT_CONSTITUTION.md`). Depois cole o Prompt Base (Doc 5, seção 1) e o documento específico. A vertente é manifestação baseada no estado: o algoritmo lê, a IA traduz; nada de “IA que entende você”, biografia de quem fez ou promessa de cura.

## 2. Ordem recomendada para construir o app

### Passo 1: Definir telas visuais (1–2 horas)

**Onde usar:** Figma IA, Midjourney (para moodboard), ou IA de design tipo Uizard.
**Como fazer:**

- Cole o posicionamento canônico (Doc 7) e o Prompt Base (Doc 5, seção 1).
- Cole Documento 4 (Mapa de Telas).
- Peça:

> Com base nos requisitos das telas, gere: 1) Figma mockup ou descrição visual detalhada da Tela Home (Estado de Hoje + mini-timeline). 2) Tela de check-in Estado de Hoje. 3) Tela de Planner Diário em timeline. 4) Moodboard de cores e tipografia (minimalista, calmo, inspirado em apps de bem-estar como Justly).

**Resultado esperado:** 6–8 frames principais + moodboard.

### Passo 2: Escrever textos e tom da IA (30–60 min)

**Onde usar:** IA de copy, ChatGPT, Claude.
**Como fazer:**

- Cole o posicionamento canônico (Doc 7) e o Prompt Base (Doc 5, seção 1).
- Cole Prompt para UX writing e Prompt da IA tradutora (Doc 5, seções 4 e 5).
- Peça:

> Gere textos para: Todas as telas do Documento 4 (headlines, botões, estados vazios), incluindo assinatura de 14 dias grátis e depois R$ 29,90/mês ou R$ 199/ano. E 10 exemplos de respostas da IA tradutora para situações comuns (flow seguro, queda energética, diário quando a pessoa desabafa, direção do próximo passo).

**Resultado esperado:** Documento com todos os textos do app + personalidade da IA.

### Passo 3: Gerar estrutura de código (1–2 horas)

**Onde usar:** Cursor AI, GitHub Copilot, Claude (dev mode), ou outra IA de código.
**Como fazer:**

- Cole o posicionamento canônico (Doc 7) e o Prompt Base (Doc 5, seção 1).
- Cole Prompt para dev (Doc 5, seção 3).
- Cole Documento 3 (Arquitetura & Fluxos).
- Peça:

> Crie estrutura de projeto Flutter OU React Native + Node.js:
>
> 1) Estrutura de pastas (mobile + backend).
> 2) Schemas do banco (User, DailyCheckin, JournalSession, TimelineBlock).
> 3) 3 endpoints principais em Node/Express: POST /api/checkin, POST /ai/journal-session, POST /ai/planner-suggestions.
> 4) Componente React/Flutter para timeline (inspirado em Structure-planner).

**Resultado esperado:** Esqueleto de código clonável, com estrutura de pastas e exemplos funcionais.

### Passo 4: Prototype funcional básico (2–4 horas)

**Onde usar:** Cursor AI + VSCode, ou Bubble/Supabase para no-code rápido.
**Como fazer:**

- Pegue o código do Passo 3 e peça para a IA:

> Implemente fluxo completo: 1) Tela Home + check-in → State Engine lê estado/baseline → IA traduz flow ou queda energética. 2) Superfície operacional vigente conforme a Constituição. 3) Backend com leitura de estado e tradução separadas, sem respostas que aleguem que a IA “entende” a pessoa.

**Resultado esperado:** App funcionando em fluxo real de usuária, sem modo demo.

### Passo 5: Configurar IA real (1 hora)

**Onde usar:** Backend com OpenAI/Anthropic API.
**Como fazer:**

- Cole Prompt para IA Coach (Doc 5, seção 5) e peça:

> Crie 3 prompt templates prontos para o LLM configurado: 1) Prompt para traduzir o estado já calculado pelo algoritmo a partir de check-in e baseline. 2) Prompt para sessão de diário (conversa guiada). 3) Prompt para direcionar o próximo passo no flow ou na baixa, com segurança.

**Resultado esperado:** Integração real da IA no backend.

### Passo 6: Teste com usuárias reais (1 semana)

**Como fazer:**

- Publique o MVP em TestFlight / Google Play Internal Test e colete feedback em 3 perguntas:

1) “A Airia te mostrou se você estava em flow ou em queda energética?”
2) “A direção do dia fez sentido para o seu estado?”
3) “Você usaria isso todo dia e pagaria R$ 29,90/mês ou R$ 199/ano depois dos 14 dias grátis?”

## 3. Checklist rápida — O que pedir para cada IA

**Para Figma/Design**

- Mockups das 6 telas principais (Home, Check-in, Diário, Resumo, Planner, Painel).
- Estados vazios e estados de erro.
- Moodboard (cores, fontes).

**Para Dev**

- Estrutura de pastas Flutter + Node.
- Schemas do banco.
- 3 endpoints REST principais.
- Componente de timeline clonado de `[repo específico]`.

**Para Copy**

- Todos os textos das telas.
- 20 exemplos de respostas da IA tradutora (flow, queda energética, baixa e contenção por segurança).
- Textos de onboarding e paywall.

**Para Analytics (depois)**

- Analisar dataset de uso real.
- Encontrar padrões energia vs. conclusão de tarefas.
- Sugerir melhorias na IA.

## 4. Stack técnica recomendada (baseada em clonagem)

**Mobile:** Flutter OU React Native.
**Backend:** Node.js + Express + PostgreSQL OU FastAPI Python.
**IA:** OpenAI GPT-4o-mini, Claude Haiku ou LLM configurado no backend como camada de tradução/conversa; a leitura de estado pertence ao State Engine e às regras de decisão.
**Infra:** Supabase OU Firebase. Deploy: Vercel (backend) + Codemagic/App Center (mobile builds).

## 5. Custo estimado do MVP (MVP funcional)

- Backend + IA: ~R$ 100–200/mês (Supabase + OpenAI).
- Mobile builds: grátis (TestFlight / Internal Test).
- Tempo dev: 1–2 semanas se usando clonagem inteligente.
