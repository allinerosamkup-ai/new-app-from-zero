import express from "express";
import type { NextFunction, Request, Response } from "express";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import { GoogleGenAI, ThinkingLevel, Type } from "@google/genai";
import { z } from "zod";
import {
  createSupabaseApiRouter,
  requireSupabaseSessionInProd,
  resolveSupabasePublicConfig,
} from "./server-supabase-api.ts";
import { checkMetaTask } from "./apps/backend/src/lib/meta-task-guard.ts";

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const WEB_ROOT = path.resolve(__dirname, "apps/web");
const WEB_DIST = path.resolve(WEB_ROOT, "dist");
const DEFAULT_GEMINI_MODEL = "gemini-4-hydrogen";

function getGeminiModel(): string {
  const configured = process.env.GEMINI_MODEL?.trim();
  return configured || DEFAULT_GEMINI_MODEL;
}

let cachedAi: GoogleGenAI | null = null;
let cachedKey = "";

function getGeminiClient(): GoogleGenAI | null {
  const apiKey = process.env.GEMINI_API_KEY?.trim() ?? "";
  if (!apiKey) return null;
  if (!cachedAi || cachedKey !== apiKey) {
    cachedKey = apiKey;
    cachedAi = new GoogleGenAI({
      apiKey,
      httpOptions: {
        headers: {
          "User-Agent": "aistudio-build",
        },
      },
    });
  }
  return cachedAi;
}

function resolveUpstreamStatus(error: unknown): { status: number; message: string } {
  const err = error as { status?: unknown; code?: unknown; message?: unknown } | null;
  const rawStatus = typeof err?.status === "number" ? err.status : Number(err?.status);
  const message =
    typeof err?.message === "string" && err.message.trim().length > 0
      ? err.message.trim()
      : "Falha ao consultar a inteligência da Airia (Gemini).";

  if (rawStatus === 400 || message.includes("API_KEY_INVALID")) {
    return {
      status: 400,
      message: "A chave GEMINI_API_KEY parece inválida. Verifique em Settings > Secrets.",
    };
  }
  if (rawStatus === 403 || message.includes("PERMISSION_DENIED")) {
    return {
      status: 403,
      message: "Sem permissão na Gemini API. Verifique a chave em Settings > Secrets.",
    };
  }
  if (rawStatus === 429 || message.includes("RESOURCE_EXHAUSTED")) {
    return {
      status: 429,
      message: "Limite temporário da Gemini API atingido. Tente novamente em instantes.",
    };
  }
  if (rawStatus === 404 || message.includes("NOT_FOUND")) {
    return {
      status: 502,
      message: "Modelo Gemini indisponível neste ambiente. Verifique GEMINI_MODEL.",
    };
  }
  if (Number.isInteger(rawStatus) && rawStatus >= 400 && rawStatus < 600) {
    return { status: rawStatus, message };
  }
  return { status: 502, message };
}

function isHtmlBody(text: string, contentType = ""): boolean {
  const ct = contentType.toLowerCase();
  if (ct.includes("text/html") || ct.includes("application/xhtml+xml")) {
    return true;
  }
  return /^\s*<(?:!doctype\s+html|html\b|head\b|body\b)/i.test(text);
}

function parseGeminiJson<T>(raw: string | undefined | null): T {
  const cleaned = (raw ?? "")
    .trim()
    .replace(/^```(?:json)?\s*/i, "")
    .replace(/\s*```$/i, "")
    .trim();
  if (!cleaned) {
    return {} as T;
  }
  try {
    return JSON.parse(cleaned) as T;
  } catch {
    const err = new Error("Não foi possível interpretar a resposta da IA agora. Tente novamente.") as Error & { status?: number };
    err.status = 502;
    throw err;
  }
}

async function withRetry<T>(fn: () => Promise<T>, maxAttempts = 3): Promise<T> {
  let lastError: unknown;
  for (let attempt = 1; attempt <= maxAttempts; attempt += 1) {
    try {
      return await fn();
    } catch (error) {
      lastError = error;
      const err = error as { status?: unknown; message?: unknown } | null;
      const status = typeof err?.status === "number" ? err.status : 0;
      const retryable = status === 429 || status === 503 || status === 504 || status === 0;
      if (!retryable || attempt === maxAttempts) break;
      const delayMs = 350 * 2 ** (attempt - 1);
      await new Promise((resolve) => setTimeout(resolve, delayMs));
    }
  }
  throw lastError;
}

function getSafeProxyBaseUrl(): URL | null {
  const raw = process.env.BACKEND_PROXY_URL?.trim();
  if (!raw) return null;
  try {
    const parsed = new URL(raw);
    if (parsed.protocol !== "https:" && parsed.protocol !== "http:") return null;
    const host = parsed.hostname.toLowerCase();
    // Block loopback, link-local metadata, and private RFC1918 networks.
    if (
      host === "localhost" ||
      host === "127.0.0.1" ||
      host === "::1" ||
      host === "[::1]" ||
      host === "0.0.0.0" ||
      host === "169.254.169.254" ||
      host === "metadata.google.internal" ||
      host.startsWith("10.") ||
      host.startsWith("192.168.") ||
      host.startsWith("169.254.") ||
      /^172\.(1[6-9]|2\d|3[0-1])\./.test(host)
    ) {
      return null;
    }
    return parsed;
  } catch {
    return null;
  }
}

const AIRIA_SAFETY_CONSTITUTION = [
  "Você é a Airia, manifestação baseada no estado: o algoritmo (State Engine) lê humor, energia e sono com baseline individual de 7–14 dias, e você, a IA, só traduz essa leitura e direciona o dia — criar e manifestar no flow, aliviar na queda energética. Nunca se apresente como IA que entende a pessoa; quem manifesta é ela. Elevação, estado misto ou redução da necessidade de sono não são janela de manifestação: contenha, proteja o sono e ofereça limite.",
  "Princípio central: INFERIR -> PROPOR -> CONFIRMAR. Retire decisões desnecessárias sem tirar autonomia da usuária.",
  "Regras clínicas e de segurança obrigatórias:",
  "- Nunca diagnostique, nunca nomeie transtornos como rótulo clínico da usuária e nunca comente, ajuste ou opine sobre medicação.",
  "- Em leituras de padrões, associação nunca prova causa; sempre seja honesta sobre tamanho da amostra e limitações.",
  "- O escore composto oficial da Airia é humor * 0,6 + energia * 0,4.",
  "- Nunca invente fatos pessoais (nomes de pessoas, lugares específicos, dores, obstáculos, compromissos ou prazos não citados). Em desdobramento de objetivos, conhecimento prático de senso comum do domínio (ex.: escolher atividade física, separar tênis, pesquisar aula perto) é permitido e deve ser marcado como 'inferred'.",
  "- Nunca proponha Planner, Hábitos, Pomodoro ou Agenda genérica; trabalhe com Objetivos e Ações concretas possíveis.",
  "- Tom: calmo, direto, acolhedor sem infantilizar, em frases curtas.",
].join("\n");

const BreakdownRequestSchema = z.object({
  title: z.string().trim().min(2).max(280),
  note: z.string().trim().max(2400).optional(),
  objectiveId: z.string().trim().max(120).optional(),
  parentGoalTitle: z.string().trim().max(280).optional(),
  locale: z.string().trim().max(24).optional(),
  phase: z.string().trim().max(40).nullable().optional(),
  energy: z.number().min(0).max(10).nullable().optional(),
  mode: z.enum(["create", "replace", "expand"]).optional(),
  existingActions: z.array(z.string().trim().max(200)).max(40).optional(),
  completedActions: z.array(z.string().trim().max(200)).max(40).optional(),
  clarificationAnswer: z.string().trim().max(600).optional(),
  selectedChoice: z
    .object({
      stepTitle: z.string().trim().min(1).max(200),
      option: z.string().trim().min(1).max(80),
    })
    .optional(),
});

const RescheduleRequestSchema = z.object({
  naturalLanguage: z.string().trim().min(2).max(1200),
  localDate: z.string().trim().max(20).optional(),
  actions: z
    .array(
      z.object({
        actionId: z.string().trim().min(1).max(120),
        objectiveId: z.string().trim().max(120).nullable().optional(),
        title: z.string().trim().min(1).max(240),
        scheduledFor: z.string().trim().max(30).nullable().optional(),
        done: z.boolean().optional(),
      }),
    )
    .max(80)
    .optional(),
});

const PatternsReadingRequestSchema = z.object({
  locale: z.string().trim().max(24).optional(),
  periodDays: z.number().int().min(1).max(366),
  observedDays: z.number().int().min(0).max(366),
  sampleCount: z.number().int().min(0).max(1000),
  confidence: z.enum(["insufficient", "medium", "high"]),
  phaseLabel: z.string().trim().max(80),
  stabilityScore: z.number().min(0).max(100),
  stabilityKind: z.string().trim().max(40),
  avgMood: z.number().min(0).max(10).nullable(),
  avgEnergy: z.number().min(0).max(10).nullable(),
  avgComposite: z.number().min(0).max(10).nullable().optional(),
  warningFlags: z.array(z.string().trim().max(60)).max(12).optional(),
  factorAssociations: z
    .array(
      z.object({
        factor: z.string().trim().max(80),
        difference: z.number().min(-10).max(10),
        sampleCount: z.number().int().min(0).max(1000),
        confidence: z.string().trim().max(30),
      }),
    )
    .max(10)
    .optional(),
  recentGoals: z.array(z.string().trim().max(180)).max(8).optional(),
});

const SuggestRequestSchema = z.object({
  type: z.string().trim().min(1).max(80),
  locale: z.string().trim().max(24).optional(),
  language: z.string().trim().max(16).optional(),
  context: z.record(z.string(), z.unknown()).optional(),
});

const AuraReplyRequestSchema = z.object({
  message: z.string().trim().min(1).max(4000),
  locale: z.string().trim().max(24).optional(),
  history: z
    .array(
      z.object({
        role: z.enum(["user", "assistant"]),
        content: z.string().trim().max(3000),
      }),
    )
    .max(20)
    .optional(),
  stateSummary: z.string().trim().max(1500).optional(),
});

const EFFORT_TO_MINUTES: Record<"small" | "medium" | "large", number> = {
  small: 25,
  medium: 60,
  large: 120,
};

function requireGemini(res: Response): GoogleGenAI | null {
  const ai = getGeminiClient();
  if (!ai) {
    res.status(503).json({
      error: "GEMINI_API_KEY não configurada no servidor.",
      message: "A inteligência do Gemini não está configurada neste ambiente. Verifique Settings > Secrets.",
    });
    return null;
  }
  return ai;
}

async function createApp() {
  const app = express();
  app.disable("x-powered-by");
  app.use(express.json({ limit: "256kb" }));

  app.get("/api/health", (_req: Request, res: Response) => {
    const supabasePublic = resolveSupabasePublicConfig();
    const hasProxy = Boolean(getSafeProxyBaseUrl());
    const hasDirectPostgres = Boolean(process.env.DATABASE_URL?.trim());
    const persistenceMode = supabasePublic
      ? "supabase-rest"
      : hasProxy
        ? "proxy"
        : "unconfigured";

    res.json({
      ok: true,
      service: "airia-web-server",
      aiProvider: getGeminiClient() ? "gemini" : "unconfigured",
      model: getGeminiModel(),
      supabaseConfigured: Boolean(supabasePublic),
      persistenceMode,
      databaseConfigured: Boolean(supabasePublic) || hasDirectPostgres,
      directPostgresConfigured: hasDirectPostgres,
    });
  });

  app.post("/api/objectives/preview-breakdown", async (req: Request, res: Response) => {
    if (!(await requireSupabaseSessionInProd(req, res))) return;
    const parsed = BreakdownRequestSchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({
        error: "Dados inválidos para desdobramento.",
        message: "Informe um título com pelo menos 2 caracteres.",
      });
      return;
    }

    const ai = requireGemini(res);
    if (!ai) return;

    const {
      title,
      note,
      parentGoalTitle,
      locale,
      phase,
      energy,
      mode = "create",
      existingActions,
      completedActions,
      clarificationAnswer,
      selectedChoice,
    } = parsed.data;
    const isEnglish = (locale ?? "pt-BR").toLowerCase().startsWith("en");
    const isExpand = mode === "expand";
    const isLowCapacity =
      (typeof energy === "number" && energy <= 4) ||
      (typeof phase === "string" &&
        /recolhimento|pausa|turbul[eê]ncia|desaceler|baixa|cansad|low|rest/i.test(phase));
    const maxSteps = isExpand ? 4 : isLowCapacity ? 4 : 5;
    const minSteps = isExpand ? 2 : 3;
    const domainTitleForGuard = parentGoalTitle || title;

    const sanitizeOptions = (rawOptions: unknown): string[] => {
      if (!Array.isArray(rawOptions)) return [];
      const seen = new Set<string>();
      const out: string[] = [];
      for (const item of rawOptions) {
        if (typeof item !== "string") continue;
        const clean = item.trim().replace(/\s+/g, " ").slice(0, 60);
        if (clean.length < 2) continue;
        const key = clean.toLowerCase();
        if (seen.has(key)) continue;
        seen.add(key);
        out.push(clean);
        if (out.length >= 4) break;
      }
      return out;
    };

    const buildBreakdownPrompt = (rejectedFeedback: Array<{ title: string; reason: string }>) => {
      const targetRange = isExpand
        ? isEnglish
          ? `2 to ${maxSteps} concrete micro-steps (level 2) to finish this specific action`
          : `2 a ${maxSteps} micro-passos concretos e físicos (level 2) para destravar e concluir esta ação específica`
        : isEnglish
          ? `${minSteps} to ${maxSteps} concrete, real-world steps (level 2)`
          : `${minSteps} a ${maxSteps} passos reais e práticos da vida cotidiana (level 2)`;

      const lines = [
        isEnglish
          ? `Break down this user ${isExpand ? "action" : "goal"} into ${targetRange} in natural English.`
          : `Desdobre este ${isExpand ? "passo" : "objetivo"} em ${targetRange}, em português do Brasil natural e direto — como uma pessoa prática ajudando outra a realmente começar.`,
        isExpand && parentGoalTitle ? `Objetivo principal: ${parentGoalTitle}` : "",
        `Título: ${title}`,
        note ? `Nota/contexto real da usuária: ${note}` : "Nota/contexto: nenhum detalhe extra fornecido.",
        phase ? `Fase atual de ritmo/energia: ${phase}` : "",
        typeof energy === "number" ? `Energia atual: ${energy}/10${isLowCapacity ? " (priorize passos mais curtos e leves, 10 a 25 min)" : ""}` : "",
        completedActions && completedActions.length > 0
          ? `Passos JÁ concluídos (não repetir — avance a partir daqui): ${completedActions.join(" | ")}`
          : "",
        existingActions && existingActions.length > 0 && mode !== "replace"
          ? `Passos já existentes (não repetir): ${existingActions.join(" | ")}`
          : "",
        clarificationAnswer
          ? `Resposta da usuária à pergunta de contexto (incorpore diretamente nos passos): ${clarificationAnswer}`
          : "",
        selectedChoice
          ? `DECISÃO JÁ TOMADA pela usuária no passo "${selectedChoice.stepTitle}": ela escolheu "${selectedChoice.option}". NÃO peça para ela escolher de novo; gere os próximos ${minSteps} a ${maxSteps} passos concretos já específicos para "${selectedChoice.option}".`
          : "",
        "",
        "PROIBIDO (NUNCA gere meta-tarefas burocráticas ou de auto-registro):",
        '- NUNCA escreva "Escreva o que você gostaria de...", "Escreva o que está fazendo", "Escreva o que vai fazer", "Escreva o resultado que fará...", "Escreva o resultado esperado".',
        '- NUNCA escreva "Registre o que foi feito", "Registrar que completou a atividade", "Registrar o progresso alcançado", "Anote que concluiu".',
        '- NUNCA escreva "Identifique o que está disponível", "Identifique obstáculos", "Anote seus próximos passos", "Defina um pequeno primeiro passo claro", "Separe os itens ou ferramentas necessárias".',
        "- Registrar/escrever só entra se o próprio objetivo for escrever algo real (ex.: relatório, capítulo, e-mail, lista de compras).",
        "",
        "O QUE É BOM (exemplos de referência — pense no domínio real da tarefa):",
        '- Objetivo amplo: "Voltar a se mexer"',
        '  • Passo 1 (stepKind: "choice", options: ["Caminhada", "Academia", "Pilates ou yoga", "Dança ou natação"]): "Escolher uma atividade física para recomeçar" · doneWhen: "uma atividade estiver escolhida"',
        '  • Passo 2 (stepKind: "action"): "Pesquisar uma opção perto de casa ou aula curta online" · doneWhen: "um lugar ou vídeo salvo para testar"',
        '  • Passo 3 (stepKind: "action"): "Agendar dia e horário da primeira sessão (15 a 30 min)" · doneWhen: "dia e horário definidos"',
        '  • Passo 4 (stepKind: "action"): "Separar roupa confortável e tênis na véspera" · doneWhen: "roupa e tênis prontos"',
        '  • Passo 5 (stepKind: "action"): "Fazer a primeira sessão leve" · doneWhen: "primeira sessão concluída"',
        '  • question (1 pergunta opcional curta): "Você prefere se mexer em casa, ao ar livre ou em algum lugar perto?"',
        '- Objetivo amplo: "Ter uma manhã que caiba na minha energia"',
        '  • Passo 1 (stepKind: "choice", options: ["Bem leve, só o essencial", "Moderada, com pausa", "Ativa, com movimento"]): "Escolher o ritmo da sua manhã para esta semana" · doneWhen: "formato da semana escolhido"',
        '  • Passo 2 (stepKind: "action"): "Definir a única tarefa obrigatória da primeira hora" · doneWhen: "prioridade da primeira hora definida"',
        '  • Passo 3 (stepKind: "action"): "Deixar roupa ou café da manhã adiantado à noite" · doneWhen: "base da manhã pronta na véspera"',
        '  • Passo 4 (stepKind: "action"): "Testar esse formato amanhã e ajustar o alarme se pesar" · doneWhen: "primeiro teste feito"',
        '- Tarefa cotidiana para desparalisar: "Ir ao mercado"',
        '  • Passo 1 (stepKind: "choice", options: ["Só o essencial (rápido)", "Compras da semana", "Pedir por delivery"]): "Escolher o tipo de ida ao mercado hoje" · doneWhen: "formato da compra escolhido"',
        '  • Passo 2 (stepKind: "action"): "Abrir geladeira e armário e listar só o que falta (frutas, proteína, café, limpeza)" · doneWhen: "lista rápida pronta no celular"',
        '  • Passo 3 (stepKind: "action"): "Separar sacola reutilizável, carteira e chave perto da porta" · doneWhen: "itens de saída prontos"',
        '  • Passo 4 (stepKind: "action"): "Comprar seguindo a lista e guardar os refrigerados assim que chegar" · doneWhen: "compras guardadas"',
        '  • question: "Quer focar em algum tipo de compra (ex.: café da manhã, marmitas ou itens da casa)?"',
        '- Tarefa cotidiana travada: "Responder mensagens ou e-mails acumulados"',
        '  • Passo 1 (stepKind: "choice", options: ["Só os 3 urgentes", "15 minutos sem pressa", "Resolver trabalho primeiro"]): "Escolher por onde destravar as respostas" · doneWhen: "recorte definido"',
        '  • Passo 2 (stepKind: "action"): "Abrir a caixa e responder a mensagem mais curta primeiro" · doneWhen: "primeira resposta enviada"',
        '  • Passo 3 (stepKind: "action"): "Enviar mais 2 respostas diretas e arquivar o que já acabou" · doneWhen: "bloco principal encerrado"',
        "",
        "IMPORTANTE PARA DESPARALISAÇÃO: Trate tarefas simples do cotidiano (mercado, farmácia, lavar roupa, e-mail, dentista, organizar quarto, pagar conta) com passos concretos, rápidos e sem solenidade — ajude a pessoa a destravar o primeiro movimento físico (por exemplo, sugerindo a lista de compras ou os itens práticos).",
        "",
        "REGRAS ESTRUTURAIS OBRIGATÓRIAS:",
        isExpand
          ? "- Deixe milestones como array vazio [] e gere 2 a 4 tasks diretas (level 2)."
          : `- Crie 1 milestone curto (ou [] se não precisar) e gere exatamente ${minSteps} a ${maxSteps} tasks diretas (level 2).`,
        '- Quando o primeiro passo (ou outro passo real) for uma DECISÃO (ex.: escolher atividade, receita, livro, formato, horário), use stepKind: "choice" e forneça 3 ou 4 "options" curtas, concretas e clicáveis (até 40 caracteres cada).',
        '- Para passos de execução normal, use stepKind: "action" e options: [].',
        "- Cada task precisa de título direto (começando com verbo real: Escolher, Pesquisar, Se inscrever, Agendar, Separar, Comprar, Ligar, Abrir, Preparar, Fazer, Testar, Ajustar, Caminhar, etc.) e doneWhen curto e observável (nunca vazio).",
        "- Use basedOn: 'stated' apenas quando vier direto da fala/nota da usuária, ou 'inferred' para passos práticos de senso comum do domínio. Nunca invente fatos pessoais (nomes, lugares específicos, problemas médicos, compromissos não citados).",
        selectedChoice || clarificationAnswer || isExpand
          ? "- Como já temos contexto suficiente, deixe 'question' como string vazia \"\" (só pergunte se faltar algo realmente decisivo)."
          : "- Se o objetivo for amplo, preencha 'question' com UMA pergunta opcional curta e acolhedora (terminada em '?') que ajude a personalizar os passos; se já estiver específico, deixe string vazia \"\".",
        "- Estime estimatedMinutes realista (entre 5 e 120; passos de escolha costumam levar 5 ou 10 min) e effortSize ('small' até 30 min, 'medium' 35-75 min, 'large' >75 min).",
      ].filter((line) => line !== "");

      if (rejectedFeedback.length > 0) {
        lines.push(
          "",
          "CORREÇÃO OBRIGATÓRIA — a tentativa anterior gerou meta-tarefas proibidas e foi REJEITADA:",
          ...rejectedFeedback.map((item) => `- REJEITADO: "${item.title}" (${item.reason})`),
          "Substitua TODOS esses itens por ações reais e concretas da vida cotidiana sobre o objetivo, sem nenhum verbo de auto-registro burocrático.",
        );
      }

      return lines.join("\n");
    };

    const callGeminiBreakdown = async (rejectedFeedback: Array<{ title: string; reason: string }>) => {
      const response = await withRetry(() =>
        ai.models.generateContent({
          model: getGeminiModel(),
          contents: buildBreakdownPrompt(rejectedFeedback),
          config: {
            systemInstruction: AIRIA_SAFETY_CONSTITUTION,
            thinkingConfig: { thinkingLevel: ThinkingLevel.LOW },
            responseMimeType: "application/json",
            responseSchema: {
              type: Type.OBJECT,
              required: ["suggestedTitle", "resultDefinition", "milestones", "tasks"],
              properties: {
                suggestedTitle: { type: Type.STRING },
                resultDefinition: { type: Type.STRING },
                currentReality: { type: Type.STRING },
                question: { type: Type.STRING },
                milestones: {
                  type: Type.ARRAY,
                  items: {
                    type: Type.OBJECT,
                    required: ["id", "title", "order", "doneWhen"],
                    properties: {
                      id: { type: Type.STRING },
                      title: { type: Type.STRING },
                      order: { type: Type.INTEGER },
                      doneWhen: { type: Type.STRING },
                    },
                  },
                },
                tasks: {
                  type: Type.ARRAY,
                  items: {
                    type: Type.OBJECT,
                    required: [
                      "id",
                      "title",
                      "doneWhen",
                      "effortSize",
                      "estimatedMinutes",
                      "level",
                      "basedOn",
                      "stepKind",
                    ],
                    properties: {
                      id: { type: Type.STRING },
                      title: { type: Type.STRING },
                      doneWhen: { type: Type.STRING },
                      effortSize: { type: Type.STRING, enum: ["small", "medium", "large"] },
                      estimatedMinutes: { type: Type.INTEGER },
                      level: { type: Type.INTEGER },
                      milestoneId: { type: Type.STRING },
                      parentId: { type: Type.STRING },
                      basedOn: { type: Type.STRING, enum: ["stated", "inferred"] },
                      stepKind: { type: Type.STRING, enum: ["action", "choice"] },
                      options: {
                        type: Type.ARRAY,
                        items: { type: Type.STRING },
                      },
                    },
                  },
                },
                conflicts: {
                  type: Type.ARRAY,
                  items: {
                    type: Type.OBJECT,
                    required: ["task", "reason"],
                    properties: {
                      task: { type: Type.STRING },
                      reason: { type: Type.STRING },
                    },
                  },
                },
              },
            },
          },
        }),
      );

      type RawBreakdown = {
        suggestedTitle?: string;
        resultDefinition?: string;
        currentReality?: string;
        question?: string;
        milestones?: Array<{ id: string; title: string; order: number; doneWhen: string }>;
        tasks?: Array<{
          id: string;
          title: string;
          doneWhen: string;
          effortSize: "small" | "medium" | "large";
          estimatedMinutes: number;
          level: number;
          milestoneId?: string;
          parentId?: string;
          basedOn: "stated" | "inferred";
          stepKind?: "action" | "choice";
          options?: string[];
        }>;
        conflicts?: Array<{ task: string; reason: string }>;
      };

      const raw = parseGeminiJson<RawBreakdown>(response.text);
      const milestones = isExpand
        ? []
        : (raw.milestones ?? [])
            .map((m, index) => ({
              id: (m.id || `m-${index + 1}`).trim(),
              title: (m.title || "").trim(),
              order: Number.isFinite(m.order) ? m.order : index,
              doneWhen: (m.doneWhen || "").trim(),
            }))
            .filter((m) => m.title.length > 0)
            .slice(0, 2);

      const validMilestoneIds = new Set(milestones.map((m) => m.id));
      const rejected: Array<{ title: string; reason: string }> = [];
      const seenTitles = new Set<string>();

      const normalizedTasks = (raw.tasks ?? [])
        .filter((task) => typeof task?.title === "string" && task.title.trim().length > 0)
        .filter((task) => task.level !== 1)
        .map((task, index) => {
          const cleanTitle = task.title.trim().replace(/\s+/g, " ").slice(0, 220);
          const cleanDoneWhen = (task.doneWhen || "").trim().replace(/\s+/g, " ").slice(0, 260) || cleanTitle;
          const effort: "small" | "medium" | "large" =
            task.effortSize === "large" || task.effortSize === "medium" ? task.effortSize : "small";
          const level: 2 | 3 = !isExpand && task.level === 3 && task.parentId ? 3 : 2;
          const estimated =
            Number.isFinite(task.estimatedMinutes) && task.estimatedMinutes >= 5 && task.estimatedMinutes <= 240
              ? Math.round(task.estimatedMinutes)
              : EFFORT_TO_MINUTES[effort];
          const options = sanitizeOptions(task.options);
          const stepKind: "action" | "choice" =
            task.stepKind === "choice" && options.length >= 2 ? "choice" : "action";
          return {
            id: (task.id || `t-${index + 1}`).trim().slice(0, 80),
            title: cleanTitle,
            doneWhen: cleanDoneWhen,
            effortSize: effort,
            estimatedMinutes: stepKind === "choice" && estimated > 25 ? 10 : estimated,
            level,
            milestoneId:
              task.milestoneId && validMilestoneIds.has(task.milestoneId)
                ? task.milestoneId
                : milestones[0]?.id,
            parentId: level === 3 && task.parentId ? task.parentId : null,
            basedOn: task.basedOn === "stated" ? ("stated" as const) : ("inferred" as const),
            stepKind,
            ...(stepKind === "choice" ? { options, chosenOption: null as string | null } : {}),
          };
        })
        .filter((task) => {
          const key = task.title.toLowerCase();
          if (seenTitles.has(key)) return false;
          seenTitles.add(key);
          const verdict = checkMetaTask(task.title, domainTitleForGuard);
          if (verdict.isMetaTask) {
            rejected.push({ title: task.title, reason: verdict.reason });
            return false;
          }
          return true;
        })
        .slice(0, maxSteps);

      return { raw, milestones, tasks: normalizedTasks, rejected };
    };

    try {
      let attempt = await callGeminiBreakdown([]);
      let regenerated = false;

      if (attempt.rejected.length > 0 || attempt.tasks.length < minSteps) {
        regenerated = true;
        const retryFeedback =
          attempt.rejected.length > 0
            ? attempt.rejected
            : [
                {
                  title: title,
                  reason: `Foram gerados apenas ${attempt.tasks.length} passos válidos; gere entre ${minSteps} e ${maxSteps} passos reais.`,
                },
              ];
        const secondAttempt = await callGeminiBreakdown(retryFeedback);
        if (
          secondAttempt.tasks.length >= attempt.tasks.length &&
          (secondAttempt.rejected.length <= attempt.rejected.length || secondAttempt.tasks.length >= minSteps)
        ) {
          attempt = secondAttempt;
        }
      }

      if (attempt.tasks.length === 0) {
        res.status(422).json({
          error: isEnglish
            ? "Could not generate concrete steps for this goal yet. Try adding a short detail or creating it by hand."
            : "Não consegui gerar passos concretos o suficiente para esse objetivo. Tente acrescentar um detalhe curto ou criar na mão.",
          message: isEnglish
            ? "Could not generate concrete steps for this goal yet. Try adding a short detail or creating it by hand."
            : "Não consegui gerar passos concretos o suficiente para esse objetivo. Tente acrescentar um detalhe curto ou criar na mão.",
        });
        return;
      }

      const rawQuestion = (attempt.raw.question ?? "").trim();
      const question =
        rawQuestion.length >= 8 && rawQuestion.length <= 220
          ? rawQuestion.endsWith("?")
            ? rawQuestion
            : `${rawQuestion}?`
          : null;

      const suggestedSubgoals = attempt.tasks.map((task, index) => ({
        id: task.id,
        title: task.title,
        done: false,
        milestoneId: task.milestoneId ?? null,
        parentId: task.level === 3 ? task.parentId : null,
        doneWhen: task.doneWhen,
        effortSize: task.effortSize,
        aiGenerated: true,
        basedOn: task.basedOn,
        stepKind: task.stepKind,
        ...(task.stepKind === "choice" && task.options
          ? { options: task.options, chosenOption: null as string | null }
          : {}),
        order: index,
      }));

      res.json({
        suggestedTitle: attempt.raw.suggestedTitle?.trim() || title,
        resultDefinition: attempt.raw.resultDefinition?.trim() || null,
        currentReality: attempt.raw.currentReality?.trim() || null,
        question,
        milestones: attempt.milestones,
        tasks: attempt.tasks,
        suggestedSubgoals,
        conflicts: attempt.raw.conflicts ?? [],
        regenerated,
        provider: "gemini",
        model: getGeminiModel(),
      });
    } catch (error) {
      const mapped = resolveUpstreamStatus(error);
      res.status(mapped.status).json({ error: mapped.message, message: mapped.message });
    }
  });

  app.post("/api/objectives/preview-reschedule", async (req: Request, res: Response) => {
    if (!(await requireSupabaseSessionInProd(req, res))) return;
    const parsed = RescheduleRequestSchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: "Descreva o que deseja reagendar." });
      return;
    }

    const ai = requireGemini(res);
    if (!ai) return;

    const { naturalLanguage, localDate, actions = [] } = parsed.data;
    const referenceDate = localDate || new Date().toISOString().slice(0, 10);
    const openActions = actions.filter((action) => !action.done);

    if (openActions.length === 0) {
      res.json({ moves: [], conflicts: [] });
      return;
    }

    const prompt = [
      `Data local de hoje: ${referenceDate}.`,
      `Pedido da usuária: "${naturalLanguage}"`,
      `Ações pendentes reais (use APENAS estes actionId e objectiveId; nunca invente IDs):`,
      JSON.stringify(openActions),
      "Retorne datas alvo em formato ISO YYYY-MM-DD. Se duas ações ficarem sobrecarregadas no mesmo dia, registre em conflicts.",
    ].join("\n");

    try {
      const response = await withRetry(() =>
        ai.models.generateContent({
          model: getGeminiModel(),
          contents: prompt,
          config: {
            systemInstruction: AIRIA_SAFETY_CONSTITUTION,
            thinkingConfig: { thinkingLevel: ThinkingLevel.LOW },
            responseMimeType: "application/json",
            responseSchema: {
              type: Type.OBJECT,
              required: ["moves", "conflicts"],
              properties: {
                moves: {
                  type: Type.ARRAY,
                  items: {
                    type: Type.OBJECT,
                    required: ["actionId", "title", "to"],
                    properties: {
                      actionId: { type: Type.STRING },
                      objectiveId: { type: Type.STRING },
                      title: { type: Type.STRING },
                      from: { type: Type.STRING },
                      to: { type: Type.STRING },
                    },
                  },
                },
                conflicts: {
                  type: Type.ARRAY,
                  items: {
                    type: Type.OBJECT,
                    required: ["actionId", "reason"],
                    properties: {
                      actionId: { type: Type.STRING },
                      reason: { type: Type.STRING },
                    },
                  },
                },
              },
            },
          },
        }),
      );

      const raw = parseGeminiJson<{
        moves?: Array<{ actionId: string; objectiveId?: string; title: string; from?: string; to: string }>;
        conflicts?: Array<{ actionId: string; reason: string }>;
      }>(response.text);

      const actionById = new Map(openActions.map((a) => [a.actionId, a]));
      const moves = (raw.moves ?? [])
        .filter((move) => actionById.has(move.actionId) && /^\d{4}-\d{2}-\d{2}$/.test(move.to))
        .map((move) => {
          const original = actionById.get(move.actionId)!;
          return {
            actionId: original.actionId,
            objectiveId: original.objectiveId ?? move.objectiveId ?? null,
            title: original.title,
            from: original.scheduledFor ?? null,
            to: move.to,
          };
        });

      res.json({
        moves,
        conflicts: raw.conflicts ?? [],
        provider: "gemini",
        model: getGeminiModel(),
      });
    } catch (error) {
      const mapped = resolveUpstreamStatus(error);
      res.status(mapped.status).json({ error: mapped.message, message: mapped.message });
    }
  });

  app.post("/api/gemini/patterns-reading", async (req: Request, res: Response) => {
    if (!(await requireSupabaseSessionInProd(req, res))) return;
    const parsed = PatternsReadingRequestSchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: "Dados de padrões inválidos." });
      return;
    }

    const ai = requireGemini(res);
    if (!ai) return;

    const data = parsed.data;
    const isEnglish = (data.locale ?? "pt-BR").toLowerCase().startsWith("en");

    const prompt = [
      isEnglish
        ? "Generate a grounded longitudinal pattern reading in English using ONLY the real stats provided."
        : "Gere uma leitura longitudinal de padrões em português do Brasil usando SOMENTE os números reais fornecidos.",
      `Janela selecionada: ${data.periodDays} dias`,
      `Dias distintos com registro: ${data.observedDays} (total de check-ins: ${data.sampleCount})`,
      `Confiança estatística: ${data.confidence}`,
      `Fase atual observada: ${data.phaseLabel}`,
      `Estabilidade: ${data.stabilityScore}% (${data.stabilityKind})`,
      `Humor médio: ${data.avgMood ?? "sem dado"} | Energia média: ${data.avgEnergy ?? "sem dado"} | Composto 60/40: ${data.avgComposite ?? "sem dado"}`,
      `Alertas ativos: ${(data.warningFlags ?? []).join(", ") || "nenhum"}`,
      `Associações de fatores: ${JSON.stringify(data.factorAssociations ?? [])}`,
      `Objetivos ativos: ${(data.recentGoals ?? []).join(" | ") || "nenhum informado"}`,
      "Regras:",
      "- Se sampleCount < 3 ou observedDays < 2, diga explicitamente que ainda faltam evidências para concluir um padrão.",
      "- Trate associações como observações, nunca causalidade nem diagnóstico.",
      "- Escreva aiAnalysis em 2 a 4 frases claras e humanas.",
      "- Dê 2 a 3 highlights curtos baseados nos números reais.",
      "- Dê 1 recomendação prática leve conectada a um objetivo/capacidade real (ou observação contínua se base insuficiente).",
      "- Inclua limitationNote explícita sobre o recorte e o que não se pode concluir.",
    ].join("\n");

    try {
      const response = await withRetry(() =>
        ai.models.generateContent({
          model: getGeminiModel(),
          contents: prompt,
          config: {
            systemInstruction: AIRIA_SAFETY_CONSTITUTION,
            thinkingConfig: { thinkingLevel: ThinkingLevel.LOW },
            responseMimeType: "application/json",
            responseSchema: {
              type: Type.OBJECT,
              required: [
                "aiAnalysis",
                "highlights",
                "weeklyQuestion",
                "recommendations",
                "evidenceNote",
                "limitationNote",
              ],
              properties: {
                aiAnalysis: { type: Type.STRING },
                highlights: { type: Type.ARRAY, items: { type: Type.STRING } },
                weeklyQuestion: { type: Type.STRING },
                evidenceNote: { type: Type.STRING },
                limitationNote: { type: Type.STRING },
                recommendations: {
                  type: Type.ARRAY,
                  items: {
                    type: Type.OBJECT,
                    required: ["text", "category"],
                    properties: {
                      text: { type: Type.STRING },
                      category: { type: Type.STRING, enum: ["planning", "self-care", "social"] },
                    },
                  },
                },
              },
            },
          },
        }),
      );

      const raw = parseGeminiJson<Record<string, unknown>>(response.text);
      res.json({
        insights: raw,
        provider: "gemini",
        model: getGeminiModel(),
      });
    } catch (error) {
      const mapped = resolveUpstreamStatus(error);
      res.status(mapped.status).json({ error: mapped.message, message: mapped.message });
    }
  });

  app.post("/api/ai/suggest", async (req: Request, res: Response) => {
    if (!(await requireSupabaseSessionInProd(req, res))) return;
    const parsed = SuggestRequestSchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: "Pedido de sugestão inválido." });
      return;
    }

    const ai = requireGemini(res);
    if (!ai) return;

    const { type, locale, language, context } = parsed.data;
    const isEnglish = (language ?? locale ?? "pt-BR").toLowerCase().startsWith("en");

    const prompt = [
      isEnglish
        ? `Respond in clear, calm English for request type "${type}".`
        : `Responda em português do Brasil, claro e acolhedor, para o tipo "${type}".`,
      type === "monthly-report"
        ? "Construa um relatório de período focado na janela inteira (não reduza tudo ao dia de hoje). Cite dias observados, dias sem registro, estabilidade e associações com honestidade (associação não prova causa). Máximo 3 parágrafos curtos."
        : "Ofereça uma leitura objetiva e uma única sugestão concreta possível de confirmar ou recusar.",
      `Contexto real: ${JSON.stringify(context ?? {})}`,
    ].join("\n");

    try {
      const response = await withRetry(() =>
        ai.models.generateContent({
          model: getGeminiModel(),
          contents: prompt,
          config: {
            systemInstruction: AIRIA_SAFETY_CONSTITUTION,
            thinkingConfig: { thinkingLevel: ThinkingLevel.LOW },
          },
        }),
      );

      res.json({
        suggestion: (response.text ?? "").trim(),
        provider: "gemini",
        model: getGeminiModel(),
      });
    } catch (error) {
      const mapped = resolveUpstreamStatus(error);
      res.status(mapped.status).json({ error: mapped.message, message: mapped.message });
    }
  });

  app.post("/api/gemini/aura-reply", async (req: Request, res: Response) => {
    if (!(await requireSupabaseSessionInProd(req, res))) return;
    const parsed = AuraReplyRequestSchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: "Mensagem inválida." });
      return;
    }

    const ai = requireGemini(res);
    if (!ai) return;

    const { message, locale, history = [], stateSummary } = parsed.data;
    const isEnglish = (locale ?? "pt-BR").toLowerCase().startsWith("en");
    const systemInstruction = [
      AIRIA_SAFETY_CONSTITUTION,
      isEnglish ? "Reply in English." : "Responda em português do Brasil.",
      stateSummary ? `Contexto atual verificado da usuária:\n${stateSummary}` : "",
    ]
      .filter(Boolean)
      .join("\n\n");

    try {
      const transcript = history
        .map((item) => `${item.role === "user" ? "Usuária" : "Airia"}: ${item.content}`)
        .concat(`Usuária: ${message}`)
        .join("\n");

      const response = await withRetry(() =>
        ai.models.generateContent({
          model: getGeminiModel(),
          contents: transcript,
          config: {
            systemInstruction,
            thinkingConfig: { thinkingLevel: ThinkingLevel.LOW },
          },
        }),
      );

      res.json({
        reply: (response.text ?? "").trim(),
        provider: "gemini",
        model: getGeminiModel(),
      });
    } catch (error) {
      const mapped = resolveUpstreamStatus(error);
      res.status(mapped.status).json({ error: mapped.message, message: mapped.message });
    }
  });

  // Direct Supabase REST API (RLS-enforced with caller's verified Bearer JWT + public key only).
  app.use(
    "/api",
    createSupabaseApiRouter({
      getGeminiClient,
      getGeminiModel,
      withRetry,
      safetyConstitution: AIRIA_SAFETY_CONSTITUTION,
    }),
  );

  // Remaining /api/* routes: forward if BACKEND_PROXY_URL is configured; otherwise return clean JSON 503.
  app.use("/api", async (req: Request, res: Response) => {
    const proxyBase = getSafeProxyBaseUrl();
    if (proxyBase) {
      try {
        const target = new URL(req.originalUrl, proxyBase);
        const headers: Record<string, string> = {};
        if (typeof req.headers.authorization === "string") {
          headers.authorization = req.headers.authorization;
        }
        if (typeof req.headers["content-type"] === "string") {
          headers["content-type"] = req.headers["content-type"];
        }
        if (typeof req.headers["accept-language"] === "string") {
          headers["accept-language"] = req.headers["accept-language"];
        }

        const hasBody = req.method !== "GET" && req.method !== "HEAD";
        const upstream = await fetch(target, {
          method: req.method,
          headers,
          body: hasBody ? JSON.stringify(req.body ?? {}) : undefined,
        });
        const text = await upstream.text();
        const ct = upstream.headers.get("content-type") ?? "";
        if (isHtmlBody(text, ct)) {
          res.status(upstream.status >= 400 && upstream.status < 600 ? upstream.status : 502).json({
            error: "O back-end retornou uma resposta HTML inesperada.",
            message: "Não foi possível completar a solicitação agora. Tente novamente em instantes.",
          });
          return;
        }
        res.status(upstream.status);
        if (ct) res.setHeader("content-type", ct);
        res.send(text);
        return;
      } catch (error) {
        const mapped = resolveUpstreamStatus(error);
        res.status(502).json({
          error: "Não foi possível conectar ao back-end configurado.",
          message: mapped.message,
        });
        return;
      }
    }

    res.status(503).json({
      error: "Back-end de persistência (Supabase/Postgres) não configurado neste ambiente.",
      message: "Configure as variáveis do Supabase e DATABASE_URL em Settings > Secrets para salvar dados na conta.",
    });
  });

  // Always return JSON for errors thrown inside /api/* (e.g. malformed request JSON).
  app.use("/api", (err: unknown, _req: Request, res: Response, _next: NextFunction) => {
    const e = err as { status?: number; statusCode?: number; type?: string; message?: string } | null;
    if (e?.type === "entity.parse.failed" || e?.status === 400 || e?.statusCode === 400) {
      res.status(400).json({
        error: "Corpo da requisição em JSON inválido.",
        message: "Corpo da requisição em JSON inválido.",
      });
      return;
    }
    const status =
      typeof e?.status === "number" && e.status >= 400 && e.status < 600
        ? e.status
        : typeof e?.statusCode === "number" && e.statusCode >= 400 && e.statusCode < 600
          ? e.statusCode
          : 500;
    res.status(status).json({
      error: "Erro interno ao processar a solicitação.",
      message: "Erro interno ao processar a solicitação.",
    });
  });

  const isProd = process.env.NODE_ENV === "production";
  if (isProd && fs.existsSync(WEB_DIST)) {
    app.use(express.static(WEB_DIST));
    app.use((_req: Request, res: Response) => {
      res.sendFile(path.join(WEB_DIST, "index.html"));
    });
  } else {
    // Serve valid JSON for PWA manifest and release metadata in dev mode instead of Vite's HTML fallback.
    app.get("/manifest.webmanifest", (_req: Request, res: Response) => {
      const builtManifest = path.join(WEB_DIST, "manifest.webmanifest");
      res.setHeader("Content-Type", "application/manifest+json; charset=utf-8");
      if (fs.existsSync(builtManifest)) {
        res.sendFile(builtManifest);
        return;
      }
      res.json({
        id: "/",
        name: "Airia — Manifestação pelo seu estado",
        description: "Manifestação pelo seu estado: o algoritmo lê humor, energia e sono; a IA traduz e direciona o dia entre flow e queda energética.",
        short_name: "Airia",
        lang: "pt-BR",
        start_url: "/?source=pwa",
        display: "standalone",
        theme_color: "#FDF9F5",
        background_color: "#FDF9F5",
        icons: [{ src: "/icons/icon.svg", sizes: "any", type: "image/svg+xml", purpose: "any" }],
      });
    });

    app.get("/release.json", (_req: Request, res: Response) => {
      res.json({ release: process.env.VITE_APP_RELEASE?.trim() ?? "" });
    });

    const viteEntry = pathToFileURL(
      path.resolve(WEB_ROOT, "node_modules/vite/dist/node/index.js"),
    ).href;
    const { createServer: createViteServer } = (await import(viteEntry)) as {
      createServer: (config: Record<string, unknown>) => Promise<{
        middlewares: express.RequestHandler;
      }>;
    };
    const vite = await createViteServer({
      root: WEB_ROOT,
      configFile: path.resolve(WEB_ROOT, "vite.config.ts"),
      server: {
        middlewareMode: true,
        allowedHosts: true,
        hmr: process.env.DISABLE_HMR === "true" ? false : undefined,
      },
      appType: "spa",
    });
    app.use(vite.middlewares);
  }

  return app;
}

const port = Number(process.env.PORT) || 3000;
createApp()
  .then((app) => {
    app.listen(port, "0.0.0.0", () => {
      console.log(`[airia] server listening on http://0.0.0.0:${port} (ai=${getGeminiClient() ? getGeminiModel() : "unconfigured"})`);
    });
  })
  .catch((error) => {
    console.error("[airia] failed to start server:", error);
    process.exit(1);
  });
