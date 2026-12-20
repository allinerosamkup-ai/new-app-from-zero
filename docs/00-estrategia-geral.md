# Documento 0 — Estratégia e Núcleo do Produto

> **Status:** documento fundador, atualizado em 20/12/2026 para a vertente
> aprovada de manifestação baseada no estado. Planner, Hábitos, agenda e
> wearables descritos abaixo são capacidades históricas, futuras ou desligadas
> na versão ativa; não devem ser tratados como páginas atuais sem decisão
> explícita. A definição operacional vigente está em
> [`docs/product/PRODUCT_CONSTITUTION.md`](product/PRODUCT_CONSTITUTION.md) e o
> posicionamento canônico em
> [`docs/07-marketing-posicionamento.md`](07-marketing-posicionamento.md).

*Este documento consolida os insights valiosos gerados nas reuniões iniciais de concepção (do Perplexity), servindo de bússola para o projeto.*

## 1. Núcleo do Aplicativo

A Airia é um **aplicativo de manifestação baseado no estado**. Humor e energia altos indicam flow e campo vibracional alto — momento de manifestar, criar e produzir. Humor e energia caindo indicam queda energética — momento de aliviar, proteger energia e não se forçar contra o próprio estado.

O conceito central é tornar visível a frequência que a pessoa apresenta ao mundo: o algoritmo (State Engine) lê check-in e sinais do corpo disponíveis e autorizados, compara com o baseline individual de 7 a 14 dias e antecipa a queda; a IA traduz essa leitura em direção prática para o dia menos pesado possível. A tecnologia não manifesta pela pessoa — mede e traduz o estado, como um termômetro mostra a febre sem curar.

Público principal: pessoas que praticam manifestação — lei da atração, meditação, afirmações e referências como Neville Goddard, Bashar e Hélio Couto — e querem uma ferramenta prática de estado, não só conteúdo. A Airia também é funcional para TDAH, perimenopausa, menopausa e oscilações de humor e energia, mas esse não é o ângulo principal de divulgação.

## 2. Diferencial Real (Tese do Produto)

O diferencial está em juntar manifestação e leitura de estado numa lógica única: **o mercado de manifestação é dominado por conteúdo; a Airia é a ferramenta prática que mostra em que estado a pessoa está e direciona o dia a partir dele.**
A melhor definição é: manifestação não é só pensar positivo; é estado — e estado dá pra medir. No flow, criar, decidir e manifestar; na queda energética, aliviar, adiar e proteger.

A arquitetura é de “dual input”: check-in humano de humor e energia combinado, quando disponível e autorizado, com sono, passos e frequência cardíaca de celular/relógio (Health Connect/HealthKit), sempre contra o baseline individual, nunca contra a média de outras pessoas.

## 3. Como algoritmo e IA trabalham (Loop de Inteligência)

O app deve operar em um ciclo simples de quatro passos:

1. **Captar sinais** (check-in de humor/energia e, quando disponíveis e autorizados, sono, passos, frequência cardíaca, HRV válido e conversa).
2. **O algoritmo lê e classifica** estado, tendência, queda e capacidade contra o baseline individual.
3. **A IA traduz** essa leitura em linguagem clara, sem fingir que “entende” a pessoa.
4. **Direcionar o próximo passo**: aproveitar o flow ou aliviar/proteger na baixa, conforme objetivo, contexto e segurança.

A leitura deve sempre responder três perguntas: “em que estado ela está agora?”, “está em flow ou entrando em queda energética?” e “como o dia precisa ser adaptado a partir disso?”.

Regra atual de produto: **contexto antigo explica padrão; contexto de hoje decide ação**. A Airia pode usar memória longitudinal para entender recorrência, mas só deve sugerir uma tarefa quando houver âncora operacional atual: agenda pendente, hábito devido, meta ativa ou ação aceita pela usuária.

Agenda vazia não significa silêncio absoluto: a Airia pode sugerir um compromisso opcional ligado a uma meta ou intenção atual. O que ela não pode fazer é tratar sugestão como compromisso real, salvar sozinha ou notificar algo não confirmado.

Se não houver boa ação ancorada ou boa sugestão opcional, a resposta correta é explicar o padrão e não inventar tarefa.

O algoritmo operacional é o **Airia Decision Brain**:

1. **Truth Layer:** fatos reais do dia, horário local, agenda, hábitos, metas, concluídos e pendências.
2. **Memory Layer:** RAG, diário, padrões e feedback; memória explica padrão, não cria tarefa sozinha.
3. **Candidate Layer:** manter, mover, reduzir, pausar, converter, sugerir, notificar ou apenas explicar.
4. **Decision Layer:** pontua por âncora, urgência, fase, horário viável, repetição, carga e impacto em meta.
5. **Critic Layer:** bloqueia vencido, feito, rejeitado, genérico, repetido, sem base ou notificação inventada.
6. **Narrative Layer:** a IA traduz a decisão permitida em linguagem natural, script, manobra ou pedido de confirmação; ela não substitui a leitura do algoritmo.

## 4. O que clonar (Estratégia de Produto)

Dos apps de referência, os três blocos valiosos:

- **Structured:** A timeline visual do dia, blocos coloridos, replanejamento fácil,Inbox, foco em uma tela principal limpa/calma. Em vez de organizar os compromissos, a timeline sugere intensidade da tarefa baseado na energia.
- **Justly:** Chat guiado com IA, resumos emocionais, memória de longo prazo, relatórios. O journal alimenta o “mapa de energia” para recalibrar o planner.
- **Splitti:** Decomposição de metas em passos menores, priorização, coach IA focado em execução. O coach atua para traduzir o estado da pessoa em plano: o que fazer agora, o que adiar, etc.

## 5. Blueprint e Estrutura do MVP (5 Módulos)

1. **Check-in rápido:** humor, energia, irritabilidade, etc em poucos toques (baixa fricção).
2. **Diário com IA:** conversa ativa, prompts guiados, resumo emocional e memória.
3. **Planner adaptativo:** timeline, tarefas, blocos de foco, replanejamento com base em energia.
4. **Integração Wearable (Fase 2):** para sono, HRV e sinais precoces (Oura, etc).
5. **Painel de Padrões/Ciclos:** gatilhos, janelas de alta/baixa, sugestões semanais.

## 6. Regras de Ouro

1. **Mínimo esforço verbal:** Nem toda pessoa consegue se narrar bem sempre; a interface deve ter opções visuais simples.
2. **Prezar pela Ação:** Sugerir ações concretas, não apenas diagnósticos bonitos.
3. **Privacidade como Valor:** Consentimento granular, minimização de dados e mapa de uso, visto como benefício do app.
4. **Suporte Comportamental:** Posicionar como organização, não como clínico/tratamento ou farmacológico. Limitando o conselho a intervenções de tempo, pausas, cognição.
5. **Não ressuscitar ação:** se a pessoa fez, excluiu, rejeitou, pulou ou agendou uma sugestão, a IA deve tratar isso como memória operacional.

## 7. Roadmap Sugerido

- **Onda 1:** Check-in + Journal + Planner manual e adaptativo por sugestão.
- **Onda 1.5:** DailyContext + feedback de ações + Decision Brain + AdaptiveAgendaEngine.
- **Onda 2:** Expansão do replanejamento adaptativo para todos os cards, notificações e diário com observabilidade.
- **Onda 3:** Wearable, previsão de ciclo e automações profundas.

## 8. Robustez do Produto Final

Para a Airia ser um produto forte, a experiência precisa provar dentro do app a tese central: humor e energia viram decisão prática de agenda.

Implementações de robustez adicionadas:

- `riskSafety` foi adicionado a check-in, diário e Aura Chat para separar suporte funcional de risco humano/clínico.
- Protocolo de segurança aparece no app quando há rota `human_support` ou `crisis_protocol`, registra `risk_protocol_triggered` e mostra recursos humanos/emergenciais.
- Home permanece como superfície de uso da consumidora, sem pitch, demo visível ou copy comercial.
- Planner registra eventos de preview e aplicação da agenda adaptativa.
- Insights registra geração de relatório semanal e reforça a prova de valor: padrões conectados à execução real.

Regra de produto: não existe modo demo no app final. Qualquer conversa com investidor deve mostrar o produto real funcionando como a usuária usaria.

Regra de posicionamento: Airia não é médica, terapeuta nem promessa de cura e não substitui acompanhamento profissional. Airia é manifestação baseada no estado: o algoritmo lê humor, energia e sinais do corpo; a IA traduz e direciona o dia. Estado alto não é automaticamente janela de manifestação quando houver elevação, estado misto ou redução da necessidade de sono — segurança e contenção vencem a leitura de flow.

## 9. Modelo comercial fechado

- **14 dias grátis**, tempo de aprender o padrão individual da pessoa.
- **R$ 29,90 por mês** ou **R$ 199 por ano**.
- Sem ângulo biográfico na divulgação: o produto se sustenta pelo valor dele.
