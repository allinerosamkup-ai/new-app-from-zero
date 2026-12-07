import { GoogleGenAI, ThinkingLevel, type GenerateContentResponse } from "@google/genai";

export const DEFAULT_GEMINI_MODEL = "gemini-4-hydrogen";

export function isGeminiConfigured(): boolean {
  return Boolean(process.env.GEMINI_API_KEY?.trim());
}

export function getGeminiModel(): string {
  const configured = process.env.GEMINI_MODEL?.trim();
  return configured || DEFAULT_GEMINI_MODEL;
}

let cachedClient: GoogleGenAI | null = null;
let cachedApiKey = "";

export function getGeminiClient(): GoogleGenAI {
  const apiKey = process.env.GEMINI_API_KEY?.trim();
  if (!apiKey) {
    throw new Error("GEMINI_API_KEY is not set in environment variables");
  }
  if (!cachedClient || cachedApiKey !== apiKey) {
    cachedApiKey = apiKey;
    cachedClient = new GoogleGenAI({
      apiKey,
      httpOptions: {
        headers: {
          "User-Agent": "aistudio-build",
        },
      },
    });
  }
  return cachedClient;
}

type ChatMessageInput = {
  role: "system" | "user" | "assistant" | string;
  content: string | Array<{ type?: string; text?: string }>;
};

type ChatCompletionCreateParams = {
  model?: string;
  messages: ChatMessageInput[];
  stream?: boolean;
  response_format?: { type?: string };
};

function flattenContent(content: ChatMessageInput["content"]): string {
  if (typeof content === "string") return content;
  if (!Array.isArray(content)) return "";
  return content
    .map((part) => (typeof part?.text === "string" ? part.text : ""))
    .filter(Boolean)
    .join("\n");
}

function splitMessages(messages: ChatMessageInput[]): {
  systemInstruction: string | undefined;
  contents: string;
} {
  const systemParts: string[] = [];
  const dialogueParts: string[] = [];

  for (const message of messages) {
    const text = flattenContent(message.content).trim();
    if (!text) continue;
    if (message.role === "system") {
      systemParts.push(text);
    } else if (message.role === "assistant") {
      dialogueParts.push(`Assistant:\n${text}`);
    } else {
      dialogueParts.push(`User:\n${text}`);
    }
  }

  return {
    systemInstruction: systemParts.length > 0 ? systemParts.join("\n\n") : undefined,
    contents: dialogueParts.join("\n\n"),
  };
}

function resolveModel(requested?: string): string {
  const trimmed = requested?.trim() ?? "";
  if (trimmed.startsWith("gemini-")) return trimmed;
  return getGeminiModel();
}

async function withExponentialBackoff<T>(operation: () => Promise<T>, maxAttempts = 3): Promise<T> {
  let lastError: unknown;
  for (let attempt = 1; attempt <= maxAttempts; attempt += 1) {
    try {
      return await operation();
    } catch (error) {
      lastError = error;
      const status = typeof (error as { status?: unknown })?.status === "number"
        ? (error as { status: number }).status
        : 0;
      const retryable = status === 429 || status === 503 || status === 504 || status === 0;
      if (!retryable || attempt === maxAttempts) break;
      await new Promise((resolve) => setTimeout(resolve, 350 * 2 ** (attempt - 1)));
    }
  }
  throw lastError;
}

/**
 * Drop-in server-side adapter implementing the chat.completions.create() surface
 * expected by Airia's existing backend services, backed by @google/genai.
 * Omits deprecated sampling params (temperature/topP/topK/candidateCount) and
 * thinkingBudget per Gemini 4 guidelines.
 */
export function createGeminiOpenAiCompatClient() {
  return {
    chat: {
      completions: {
        async create(params: ChatCompletionCreateParams) {
          const ai = getGeminiClient();
          const model = resolveModel(params.model);
          const { systemInstruction, contents } = splitMessages(params.messages);
          const wantsJson = params.response_format?.type === "json_object"
            || params.response_format?.type === "json_schema";

          const config: {
            systemInstruction?: string;
            responseMimeType?: string;
            thinkingConfig?: { thinkingLevel: ThinkingLevel };
          } = {
            ...(systemInstruction ? { systemInstruction } : {}),
            ...(wantsJson ? { responseMimeType: "application/json" } : {}),
            thinkingConfig: { thinkingLevel: ThinkingLevel.LOW },
          };

          if (params.stream) {
            const stream = await withExponentialBackoff(() =>
              ai.models.generateContentStream({
                model,
                contents,
                config,
              }),
            );
            async function* toOpenAiChunks() {
              for await (const chunk of stream) {
                const c = chunk as GenerateContentResponse;
                const deltaText = c.text ?? "";
                if (!deltaText) continue;
                yield {
                  choices: [{ delta: { content: deltaText }, finish_reason: null }],
                };
              }
              yield {
                choices: [{ delta: {}, finish_reason: "stop" }],
              };
            }
            return toOpenAiChunks();
          }

          const response: GenerateContentResponse = await withExponentialBackoff(() =>
            ai.models.generateContent({
              model,
              contents,
              config,
            }),
          );
          return {
            model,
            choices: [
              {
                message: {
                  role: "assistant",
                  content: response.text ?? "",
                },
                finish_reason: "stop",
              },
            ],
          };
        },
      },
    },
  };
}
