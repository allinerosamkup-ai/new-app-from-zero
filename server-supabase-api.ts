import crypto from "node:crypto";
import express from "express";
import type { Request, Response, Router } from "express";
import { ThinkingLevel, Type, type GoogleGenAI } from "@google/genai";
import { z } from "zod";
import { assessRiskSafety, type RiskSafety } from "./apps/backend/src/lib/risk-safety.ts";
import { JORNADA_STEPS } from "./apps/backend/src/lib/livro-essencia.ts";

// Canonical Airia composite score weights (60% humor / 40% energia).
const MOOD_WEIGHT = 0.6;
const ENERGY_WEIGHT = 0.4;

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const DATE_RE = /^\d{4}-\d{2}-\d{2}$/;
const TIME_RE = /^([01]\d|2[0-3]):([0-5]\d)$/;

const ALLOWED_TABLES = new Set([
  "profiles",
  "user_preferences",
  "onboarding_responses",
  "consents",
  "daily_checkins",
  "objectives",
  "journal_sessions",
  "journal_messages",
  "weekly_insights",
  "event_logs",
  "captures",
  "billing_accounts",
  "professional_partners",
  "airia_readings",
  "airia_decisions",
  "aura_command_sessions",
  "aura_command_messages",
  "aura_command_plans",
  "aura_command_operations",
  "user_entities",
  "user_facts",
  "user_patterns",
  "user_open_decisions",
]);

export type SupabasePublicConfig = {
  url: string;
  publicKey: string;
};

type AuthUser = {
  userId: string;
  email: string | null;
  fullName: string | null;
  createdAt: string | null;
  token: string;
};

type AuthCacheEntry = {
  user: Omit<AuthUser, "token">;
  expiresAt: number;
};

const authCache = new Map<string, AuthCacheEntry>();
const ensuredProfiles = new Set<string>();
const AUTH_CACHE_TTL_MS = 30_000;

function originFromUrl(value?: string): string {
  const trimmed = value?.trim();
  if (!trimmed) return "";
  try {
    const parsed = new URL(trimmed);
    return parsed.protocol === "https:" || parsed.protocol === "http:" ? parsed.origin : "";
  } catch {
    return "";
  }
}

/**
 * Resolves strictly PUBLIC Supabase config (URL + publishable/anon key).
 * NEVER reads SUPABASE_SECRET_KEY or SERVICE_ROLE_KEY so every user query
 * passes through Postgres Row-Level Security (RLS) with the caller's JWT.
 */
export function resolveSupabasePublicConfig(): SupabasePublicConfig | null {
  const url =
    originFromUrl(process.env.VITE_SUPABASE_URL) ||
    originFromUrl(process.env.SUPABASE_URL) ||
    originFromUrl(process.env.EXPO_PUBLIC_SUPABASE_URL) ||
    originFromUrl(process.env.SUPABASE_JWKS_URL);

  const publicKey =
    process.env.VITE_SUPABASE_PUBLISHABLE_KEY?.trim() ||
    process.env.VITE_SUPABASE_ANON_KEY?.trim() ||
    process.env.SUPABASE_PUBLISHABLE_KEY?.trim() ||
    process.env.SUPABASE_ANON_KEY?.trim() ||
    process.env.EXPO_PUBLIC_SUPABASE_ANON_KEY?.trim() ||
    "";

  if (!url || !publicKey) return null;
  return { url, publicKey };
}

class PostgrestError extends Error {
  status: number;
  code: string | null;
  details: string | null;

  constructor(status: number, message: string, code: string | null = null, details: string | null = null) {
    super(message);
    this.name = "PostgrestError";
    this.status = status;
    this.code = code;
    this.details = details;
  }
}

function isValidUuid(value: unknown): value is string {
  return typeof value === "string" && UUID_RE.test(value);
}

function asRecord(value: unknown): Record<string, unknown> | null {
  return value && typeof value === "object" && !Array.isArray(value)
    ? (value as Record<string, unknown>)
    : null;
}

function extractBearerToken(req: Request): string | null {
  const header = req.headers.authorization;
  if (typeof header !== "string") return null;
  const match = /^Bearer\s+([^\s]+)$/i.exec(header.trim());
  return match?.[1] ?? null;
}

function hashToken(token: string): string {
  return crypto.createHash("sha256").update(token).digest("hex");
}

function pruneAuthCache(): void {
  if (authCache.size <= 250) return;
  const now = Date.now();
  for (const [key, entry] of authCache.entries()) {
    if (entry.expiresAt <= now) authCache.delete(key);
  }
}

async function verifyUserToken(config: SupabasePublicConfig, token: string): Promise<AuthUser | null> {
  const cacheKey = hashToken(token);
  const cached = authCache.get(cacheKey);
  if (cached && cached.expiresAt > Date.now()) {
    return { ...cached.user, token };
  }

  const endpoint = new URL("/auth/v1/user", config.url);
  const response = await fetch(endpoint, {
    method: "GET",
    headers: {
      apikey: config.publicKey,
      Authorization: `Bearer ${token}`,
      Accept: "application/json",
    },
    signal: AbortSignal.timeout(8000),
  });

  if (!response.ok) return null;
  const contentType = (response.headers.get("content-type") ?? "").toLowerCase();
  const rawBody = await response.text();
  if (!rawBody.trim() || contentType.includes("text/html") || /^\s*<(?:!doctype|html\b)/i.test(rawBody)) {
    return null;
  }
  let payload: {
    id?: unknown;
    email?: unknown;
    created_at?: unknown;
    user_metadata?: { full_name?: unknown; name?: unknown };
  };
  try {
    payload = JSON.parse(rawBody);
  } catch {
    return null;
  }
  if (!isValidUuid(payload?.id)) return null;

  const userBase: Omit<AuthUser, "token"> = {
    userId: payload.id,
    email: typeof payload.email === "string" ? payload.email : null,
    fullName:
      typeof payload.user_metadata?.full_name === "string"
        ? payload.user_metadata.full_name.trim() || null
        : typeof payload.user_metadata?.name === "string"
          ? payload.user_metadata.name.trim() || null
          : null,
    createdAt: typeof payload.created_at === "string" ? payload.created_at : null,
  };

  pruneAuthCache();
  authCache.set(cacheKey, { user: userBase, expiresAt: Date.now() + AUTH_CACHE_TTL_MS });
  return { ...userBase, token };
}

export async function requireSupabaseSessionInProd(req: Request, res: Response): Promise<boolean> {
  if (process.env.NODE_ENV !== "production") return true;
  const config = resolveSupabasePublicConfig();
  if (!config) return true;
  const token = extractBearerToken(req);
  if (!token) {
    res.status(401).json({ error: "Token de autenticação ausente." });
    return false;
  }
  const user = await verifyUserToken(config, token).catch(() => null);
  if (!user) {
    res.status(401).json({ error: "Sessão expirada ou inválida." });
    return false;
  }
  return true;
}

async function pgRest<T>(
  config: SupabasePublicConfig,
  auth: AuthUser,
  table: string,
  options: {
    method?: "GET" | "POST" | "PATCH" | "DELETE";
    query?: Record<string, string | undefined>;
    body?: unknown;
    prefer?: string[];
    head?: boolean;
  } = {},
): Promise<{ data: T; count: number | null }> {
  if (!ALLOWED_TABLES.has(table)) {
    throw new PostgrestError(400, "Tabela não permitida.");
  }

  const url = new URL(`/rest/v1/${table}`, config.url);
  if (options.query) {
    for (const [key, value] of Object.entries(options.query)) {
      if (value !== undefined) {
        url.searchParams.set(key, value);
      }
    }
  }

  const headers: Record<string, string> = {
    apikey: config.publicKey,
    Authorization: `Bearer ${auth.token}`,
    Accept: "application/json",
  };
  if (options.body !== undefined) {
    headers["Content-Type"] = "application/json";
  }
  if (options.prefer && options.prefer.length > 0) {
    headers.Prefer = options.prefer.join(", ");
  }

  const response = await fetch(url, {
    method: options.head ? "HEAD" : (options.method ?? "GET"),
    headers,
    body: options.body !== undefined ? JSON.stringify(options.body) : undefined,
    signal: AbortSignal.timeout(10000),
  });

  const contentRange = response.headers.get("content-range");
  let count: number | null = null;
  if (contentRange) {
    const slash = contentRange.lastIndexOf("/");
    if (slash !== -1) {
      const parsed = Number(contentRange.slice(slash + 1));
      if (Number.isFinite(parsed)) count = parsed;
    }
  }

  if (!response.ok) {
    let message = `Erro ao acessar o banco (${response.status}).`;
    let code: string | null = null;
    let details: string | null = null;
    try {
      const errBody = (await response.json()) as { message?: unknown; code?: unknown; details?: unknown; hint?: unknown };
      if (typeof errBody?.message === "string" && errBody.message.trim()) {
        message = errBody.message.trim();
      }
      if (typeof errBody?.code === "string") code = errBody.code;
      if (typeof errBody?.details === "string") details = errBody.details;
    } catch {
      // Keep default HTTP message
    }
    throw new PostgrestError(response.status, message, code, details);
  }

  if (options.head || response.status === 204) {
    return { data: null as T, count };
  }

  const contentType = (response.headers.get("content-type") ?? "").toLowerCase();
  const text = await response.text();
  if (!text.trim()) {
    return { data: null as T, count };
  }
  if (contentType.includes("text/html") || /^\s*<(?:!doctype|html\b)/i.test(text)) {
    throw new PostgrestError(502, "Resposta inesperada do banco de dados.");
  }
  try {
    return { data: JSON.parse(text) as T, count };
  } catch {
    throw new PostgrestError(502, "Não foi possível interpretar a resposta do banco de dados.");
  }
}

async function pgRestCount(
  config: SupabasePublicConfig,
  auth: AuthUser,
  table: string,
  extraQuery: Record<string, string | undefined> = {},
): Promise<number> {
  try {
    const res = await pgRest<unknown>(config, auth, table, {
      head: true,
      query: { select: "id", user_id: `eq.${auth.userId}`, ...extraQuery },
      prefer: ["count=exact"],
    });
    return res.count ?? 0;
  } catch (error) {
    if (error instanceof PostgrestError && (error.code === "42P01" || error.code === "PGRST205" || error.status === 404)) {
      return 0;
    }
    throw error;
  }
}

/**
 * Retries an insert/update if PostgREST reports an unknown column (PGRST204)
 * on older schema snapshots by removing ONLY that unknown column once per retry.
 */
async function pgRestWriteResilient<T>(
  config: SupabasePublicConfig,
  auth: AuthUser,
  table: string,
  payload: Record<string, unknown>,
  options: {
    method: "POST" | "PATCH";
    query?: Record<string, string | undefined>;
    prefer?: string[];
  },
): Promise<T> {
  const current: Record<string, unknown> = { ...payload };
  for (let attempt = 0; attempt < 6; attempt += 1) {
    try {
      const res = await pgRest<T>(config, auth, table, {
        method: options.method,
        query: options.query,
        prefer: options.prefer,
        body: current,
      });
      return res.data;
    } catch (error) {
      if (error instanceof PostgrestError && error.code === "PGRST204") {
        const match = /Could not find the '([^']+)' column/i.exec(error.message);
        const missingCol = match?.[1];
        if (missingCol && missingCol in current) {
          delete current[missingCol];
          continue;
        }
      }
      throw error;
    }
  }
  throw new PostgrestError(500, "Não foi possível compatibilizar os campos com o banco.");
}

async function ensureProfile(config: SupabasePublicConfig, auth: AuthUser): Promise<void> {
  if (ensuredProfiles.has(auth.userId)) return;
  try {
    await pgRest(config, auth, "profiles", {
      method: "POST",
      query: { on_conflict: "id" },
      prefer: ["resolution=ignore-duplicates", "return=minimal"],
      body: {
        id: auth.userId,
        ...(auth.fullName ? { full_name: auth.fullName } : {}),
      },
    });
    ensuredProfiles.add(auth.userId);
  } catch (error) {
    if (error instanceof PostgrestError && error.status === 409) {
      ensuredProfiles.add(auth.userId);
      return;
    }
    throw error;
  }
}

function sendRouteError(res: Response, error: unknown, fallbackMessage: string): void {
  if (error instanceof PostgrestError) {
    if (error.status === 401) {
      res.status(401).json({ error: "Sessão expirada ou inválida." });
      return;
    }
    if (error.status === 403 || error.code === "42501") {
      res.status(403).json({
        error: "Sem permissão para acessar este recurso no Supabase.",
        message: "Verifique se sua conta está autenticada e se as regras de acesso estão ativas.",
      });
      return;
    }
    if (error.code === "42P01" || error.code === "PGRST205") {
      res.status(503).json({
        error: "Tabela ainda não criada no Supabase.",
        message: fallbackMessage,
      });
      return;
    }
    if (error.status === 400 || error.status === 404 || error.status === 409 || error.status === 422) {
      res.status(error.status).json({ error: fallbackMessage, message: fallbackMessage });
      return;
    }
    res.status(502).json({ error: fallbackMessage, message: fallbackMessage });
    return;
  }
  res.status(500).json({ error: fallbackMessage, message: fallbackMessage });
}

function isoDateDaysAgo(days: number): string {
  const date = new Date(Date.now() - days * 86_400_000);
  return date.toISOString().slice(0, 10);
}

function todayIsoDate(): string {
  return new Date().toISOString().slice(0, 10);
}

function mapCheckinRow(row: Record<string, unknown>) {
  return {
    id: row.id,
    checkinId: row.id,
    localDate: typeof row.local_date === "string" ? row.local_date.slice(0, 10) : row.local_date,
    recordedAt: row.recorded_at ?? row.created_at ?? null,
    checkinSlot: row.checkin_slot ?? "morning",
    checkinPurpose: row.checkin_purpose ?? "window",
    moodScore: typeof row.mood_score === "number" ? row.mood_score : Number(row.mood_score ?? 5),
    energyScore: typeof row.energy_score === "number" ? row.energy_score : Number(row.energy_score ?? 5),
    clarityScore: row.clarity_score ?? undefined,
    irritabilityScore: row.irritability_score ?? undefined,
    physicalScore: row.physical_score ?? undefined,
    socialScore: row.social_score ?? undefined,
    sleepScore: row.sleep_score ?? undefined,
    sleepHours: row.sleep_hours ?? undefined,
    source: row.source ?? "screen",
    signalMetadata: row.signal_metadata ?? undefined,
    menstrualPhase: row.menstrual_phase ?? undefined,
    cycleDay: row.cycle_day ?? undefined,
    physicalSymptoms: Array.isArray(row.physical_symptoms) ? row.physical_symptoms : [],
    isFlowing: typeof row.is_flowing === "boolean" ? row.is_flowing : undefined,
    flowDay: row.flow_day ?? undefined,
    flowIntensity: row.flow_intensity ?? undefined,
    symptomColica: row.symptom_colica ?? undefined,
    symptomDorCabeca: row.symptom_dor_cabeca ?? undefined,
    factors: Array.isArray(row.factors) ? row.factors : [],
    emotions: Array.isArray(row.emotions) ? row.emotions : [],
    note: row.note ?? undefined,
    medicationTakenToday: typeof row.medication_taken_today === "boolean" ? row.medication_taken_today : null,
    focusScore: row.focus_score ?? null,
    hyperfocusOccurred: typeof row.hyperfocus_occurred === "boolean" ? row.hyperfocus_occurred : null,
    mixedEpisodeNote: row.mixed_episode_note ?? null,
    dayType: row.day_type ?? null,
    stateLabel: row.state_label ?? null,
    stateLabelType: row.state_label_type ?? null,
    stateSummary: row.state_summary ?? null,
    aiState: row.ai_state ?? null,
  };
}

type StoredSubgoal = {
  id: string;
  title: string;
  done: boolean;
  order: number;
  doneWhen: string;
  milestoneId?: string | null;
  parentId?: string | null;
  scheduledFor?: string | null;
  effortSize?: "small" | "medium" | "large" | null;
  basedOn?: "stated" | "inferred";
  aiGenerated?: boolean;
  userEdited?: boolean;
  plannerBlockId?: string | null;
  status?: string;
  stepKind?: "action" | "choice";
  options?: string[];
  chosenOption?: string | null;
};

function sanitizeSubgoalOptions(raw: unknown): string[] | undefined {
  if (!Array.isArray(raw)) return undefined;
  const seen = new Set<string>();
  const out: string[] = [];
  for (const entry of raw) {
    if (typeof entry !== "string") continue;
    const clean = entry.trim().replace(/\s+/g, " ").slice(0, 60);
    if (clean.length < 2) continue;
    const key = clean.toLowerCase();
    if (seen.has(key)) continue;
    seen.add(key);
    out.push(clean);
    if (out.length >= 4) break;
  }
  return out.length >= 2 ? out : undefined;
}

function normalizeSubgoals(raw: unknown): StoredSubgoal[] {
  if (!Array.isArray(raw)) return [];
  const result: StoredSubgoal[] = [];
  raw.forEach((item, index) => {
    const rec = asRecord(item);
    if (!rec) return;
    const title = typeof rec.title === "string" ? rec.title.trim() : "";
    if (!title) return;
    const doneWhen =
      typeof rec.doneWhen === "string" && rec.doneWhen.trim() ? rec.doneWhen.trim() : title;
    const effort =
      rec.effortSize === "small" || rec.effortSize === "medium" || rec.effortSize === "large"
        ? rec.effortSize
        : null;
    const options = sanitizeSubgoalOptions(rec.options);
    const stepKind: "action" | "choice" | undefined =
      rec.stepKind === "choice" && options ? "choice" : rec.stepKind === "action" ? "action" : options ? "choice" : undefined;
    const chosenOption =
      typeof rec.chosenOption === "string" && rec.chosenOption.trim()
        ? rec.chosenOption.trim().replace(/\s+/g, " ").slice(0, 80)
        : rec.chosenOption === null
          ? null
          : undefined;
    result.push({
      id:
        typeof rec.id === "string" && rec.id.trim()
          ? rec.id.trim().slice(0, 120)
          : `act-${crypto.randomUUID().slice(0, 8)}`,
      title: title.slice(0, 280),
      done: rec.done === true || rec.completed === true,
      order: typeof rec.order === "number" && Number.isFinite(rec.order) ? rec.order : index,
      doneWhen: doneWhen.slice(0, 320),
      milestoneId: typeof rec.milestoneId === "string" && rec.milestoneId.trim() ? rec.milestoneId.trim().slice(0, 120) : null,
      parentId: typeof rec.parentId === "string" && rec.parentId.trim() ? rec.parentId.trim().slice(0, 120) : null,
      scheduledFor: typeof rec.scheduledFor === "string" && DATE_RE.test(rec.scheduledFor) ? rec.scheduledFor : null,
      effortSize: effort,
      basedOn: rec.basedOn === "stated" || rec.basedOn === "inferred" ? rec.basedOn : undefined,
      aiGenerated: rec.aiGenerated === true,
      userEdited: rec.userEdited === true,
      plannerBlockId: typeof rec.plannerBlockId === "string" ? rec.plannerBlockId : null,
      ...(typeof rec.status === "string" && rec.status.trim() ? { status: rec.status.trim().slice(0, 40) } : {}),
      ...(stepKind ? { stepKind } : {}),
      ...(options ? { options } : {}),
      ...(chosenOption !== undefined ? { chosenOption } : {}),
    });
  });
  return result;
}

function computeObjectiveProgress(subgoals: StoredSubgoal[], fallback = 0): number {
  const active = subgoals.filter((item) => item.status !== "rejected");
  if (active.length === 0) return Math.max(0, Math.min(100, Math.round(fallback)));
  const doneCount = active.filter((item) => item.done).length;
  return Math.round((doneCount / active.length) * 100);
}

function mapObjectiveRow(row: Record<string, unknown>, primaryObjectiveId: string | null) {
  const subgoals = normalizeSubgoals(row.subgoals);
  const progress =
    subgoals.length > 0
      ? computeObjectiveProgress(subgoals)
      : typeof row.progress === "number"
        ? Math.max(0, Math.min(100, Math.round(row.progress)))
        : 0;
  return {
    id: String(row.id),
    title: typeof row.title === "string" ? row.title : "",
    description: typeof row.description === "string" ? row.description : null,
    category: typeof row.category === "string" ? row.category : "geral",
    progress,
    subgoals,
    milestones: Array.isArray(row.milestones) ? row.milestones : [],
    aiInsight: typeof row.ai_insight === "string" ? row.ai_insight : null,
    deadline: typeof row.deadline === "string" ? row.deadline.slice(0, 10) : null,
    pausedAt: typeof row.paused_at === "string" ? row.paused_at : null,
    resultDefinition: typeof row.result_definition === "string" ? row.result_definition : null,
    currentReality: typeof row.current_reality === "string" ? row.current_reality : null,
    pathVersion: typeof row.path_version === "number" && row.path_version >= 1 ? row.path_version : 1,
    pathProposal: row.path_proposal ?? null,
    pathStatus: typeof row.path_status === "string" ? row.path_status : subgoals.length > 0 ? "ready" : "not_started",
    pathQuestion: typeof row.path_question === "string" ? row.path_question : null,
    archived: row.archived === true,
    isPrimary: primaryObjectiveId !== null && String(row.id) === primaryObjectiveId,
    notes: Array.isArray(row.notes) ? row.notes : [],
    createdAt: row.created_at ?? null,
    updatedAt: row.updated_at ?? null,
  };
}

function classifyStateFromScores(mood: number, energy: number): { label: string; type: string; phase: string } {
  const composite = mood * MOOD_WEIGHT + energy * ENERGY_WEIGHT;
  if (mood <= 3 && energy >= 7) {
    return { label: "Energia agitada", type: "anxious", phase: "ritmo possível" };
  }
  if (composite < 3.6) {
    return { label: "Recolhimento", type: "tired", phase: "ritmo mais baixo" };
  }
  if (composite < 5.2) {
    return { label: "Ritmo baixo", type: "low", phase: "ritmo mais baixo" };
  }
  if (composite < 7.3) {
    return { label: "Estável", type: "calm", phase: "ritmo possível" };
  }
  return { label: "Bom fôlego", type: "energized", phase: "bom fôlego hoje" };
}

function buildCapacityFromSignals(energyScore: number | null, riskSafety: RiskSafety) {
  if (riskSafety.route === "crisis_protocol" || riskSafety.route === "human_support") {
    return {
      level: "protecao" as const,
      size: "quick" as const,
      stepMinutes: 10,
      reason: "Hoje a prioridade é apoio, não tarefa.",
      basis: riskSafety.signals.length > 0 ? riskSafety.signals : ["sinal de proteção"],
      confidence: "alta" as const,
      assumed: false,
      corrected: false,
    };
  }
  if (energyScore === null) {
    return {
      level: "media" as const,
      size: "moderate" as const,
      stepMinutes: 25,
      reason: "Ainda sem check-in hoje; mantive um passo leve de referência.",
      basis: ["sem registro hoje"],
      confidence: "baixa" as const,
      assumed: true,
      corrected: false,
    };
  }
  const energy = Math.round(energyScore);
  if (energy <= 3) {
    return {
      level: "protecao" as const,
      size: "quick" as const,
      stepMinutes: 10,
      reason: `Deixei hoje no menor tamanho possível: sua energia está em ${energy} de 10.`,
      basis: [`energia ${energy}/10`],
      confidence: "alta" as const,
      assumed: false,
      corrected: false,
    };
  }
  if (energy <= 5) {
    return {
      level: "baixa" as const,
      size: "quick" as const,
      stepMinutes: 20,
      reason: `Reduzi o tamanho de hoje: sua energia está em ${energy} de 10.`,
      basis: [`energia ${energy}/10`],
      confidence: "media" as const,
      assumed: false,
      corrected: false,
    };
  }
  if (energy >= 8) {
    return {
      level: "alta" as const,
      size: "heavy" as const,
      stepMinutes: 45,
      reason: `Hoje cabe um passo maior: sua energia está em ${energy} de 10.`,
      basis: [`energia ${energy}/10`],
      confidence: "alta" as const,
      assumed: false,
      corrected: false,
    };
  }
  return {
    level: "media" as const,
    size: "moderate" as const,
    stepMinutes: 25,
    reason: `Mantive um tamanho intermediário: sua energia está em ${energy} de 10.`,
    basis: [`energia ${energy}/10`],
    confidence: "media" as const,
    assumed: false,
    corrected: false,
  };
}

function computeStreak(dates: string[]): { current: number; best: number; protectedDays: number; isProtectedToday: boolean } {
  const unique = Array.from(new Set(dates.filter((d) => DATE_RE.test(d)))).sort();
  if (unique.length === 0) {
    return { current: 0, best: 0, protectedDays: 0, isProtectedToday: false };
  }
  let best = 1;
  let run = 1;
  for (let i = 1; i < unique.length; i += 1) {
    const prev = Date.parse(`${unique[i - 1]}T00:00:00Z`);
    const cur = Date.parse(`${unique[i]}T00:00:00Z`);
    const diff = Math.round((cur - prev) / 86_400_000);
    if (diff === 1) {
      run += 1;
      if (run > best) best = run;
    } else if (diff > 1) {
      run = 1;
    }
  }

  const today = todayIsoDate();
  const yesterday = isoDateDaysAgo(1);
  const last = unique[unique.length - 1];
  let current = 0;
  if (last === today || last === yesterday) {
    current = 1;
    for (let i = unique.length - 2; i >= 0; i -= 1) {
      const next = Date.parse(`${unique[i + 1]}T00:00:00Z`);
      const cur = Date.parse(`${unique[i]}T00:00:00Z`);
      if (Math.round((next - cur) / 86_400_000) === 1) {
        current += 1;
      } else {
        break;
      }
    }
  }
  return { current, best, protectedDays: 0, isProtectedToday: false };
}

function mapBillingAccount(row: Record<string, unknown> | null) {
  const status = typeof row?.subscription_status === "string" ? row.subscription_status : null;
  const rawPlan = typeof row?.subscription_plan === "string" ? row.subscription_plan : null;
  const plan = rawPlan === "monthly" || rawPlan === "annual" || rawPlan === "lifetime" ? rawPlan : null;
  const periodEnd = typeof row?.current_period_end === "string" ? row.current_period_end : null;
  const trialEndsAt = typeof row?.trial_ends_at === "string" ? row.trial_ends_at : null;
  const now = Date.now();

  const paidActive =
    status === "active" && (!periodEnd || Date.parse(periodEnd) > now);
  const trialActive =
    Boolean(trialEndsAt && Date.parse(trialEndsAt) > now) &&
    (status === "trialing" || status === null);

  let daysRemaining = 0;
  if (paidActive && periodEnd) {
    daysRemaining = Math.max(0, Math.ceil((Date.parse(periodEnd) - now) / 86_400_000));
  } else if (trialActive && trialEndsAt) {
    daysRemaining = Math.max(0, Math.ceil((Date.parse(trialEndsAt) - now) / 86_400_000));
  }

  return {
    access: paidActive || trialActive ? ("pro" as const) : ("free" as const),
    source: paidActive ? ("paid" as const) : trialActive ? ("trial" as const) : ("free" as const),
    subscriptionStatus: status,
    provider: row?.billing_provider === "cakto" ? ("cakto" as const) : null,
    plan,
    periodEnd,
    trialEndsAt,
    daysRemaining,
    checkoutAvailable: false,
    offers: [],
  };
}

// ─── Strict Input Schemas ───────────────────────────────────────────────────

const CheckinCreateSchema = z.object({
  localDate: z.string().regex(DATE_RE),
  checkinSlot: z.string().trim().min(1).max(60),
  checkinPurpose: z.enum(["window", "extra"]).optional(),
  moodScore: z.number().min(1).max(10),
  energyScore: z.number().min(1).max(10),
  clarityScore: z.number().min(1).max(10).nullable().optional(),
  irritabilityScore: z.number().min(1).max(10).nullable().optional(),
  physicalScore: z.number().min(1).max(10).nullable().optional(),
  socialScore: z.number().min(1).max(10).nullable().optional(),
  sleepScore: z.number().min(1).max(10).nullable().optional(),
  sleepHours: z.number().min(0).max(24).nullable().optional(),
  source: z.enum(["screen", "aura_text", "aura_voice", "mobile"]).optional(),
  idempotencyKey: z.string().trim().max(160).optional(),
  signalMetadata: z.record(z.string(), z.unknown()).nullable().optional(),
  note: z.string().max(4000).nullable().optional(),
  factors: z.array(z.string().trim().max(80)).max(30).optional(),
  emotions: z.array(z.string().trim().max(80)).max(30).optional(),
  isFlowing: z.boolean().nullable().optional(),
  flowDay: z.number().int().min(1).max(60).nullable().optional(),
  flowIntensity: z.enum(["leve", "moderado", "intenso"]).nullable().optional(),
  symptomLevels: z
    .object({
      colica: z.number().int().min(1).max(3).optional(),
      dorCabeca: z.number().int().min(1).max(3).optional(),
    })
    .nullable()
    .optional(),
  physicalSymptoms: z.array(z.string().trim().max(80)).max(20).optional(),
  menstrualPhase: z.string().trim().max(40).nullable().optional(),
  cycleDay: z.number().int().min(1).max(90).nullable().optional(),
  medicationTakenToday: z.boolean().nullable().optional(),
  focusScore: z.number().min(1).max(10).nullable().optional(),
  hyperfocusOccurred: z.boolean().nullable().optional(),
  mixedEpisodeNote: z.string().max(2000).nullable().optional(),
  dayType: z.enum(["up", "down", "mixed", "stable"]).nullable().optional(),
});

const PreferencesPatchSchema = z.object({
  timezone: z.string().trim().min(1).max(80).optional(),
  wakeTime: z.string().regex(TIME_RE).nullable().optional(),
  sleepTime: z.string().regex(TIME_RE).nullable().optional(),
  morningCheckinTime: z.string().regex(TIME_RE).nullable().optional(),
  eveningReviewTime: z.string().regex(TIME_RE).nullable().optional(),
  notificationsOn: z.boolean().optional(),
  notificationPreferences: z.record(z.string(), z.unknown()).optional(),
  aiTone: z.string().trim().min(1).max(40).optional(),
  primaryObjectiveId: z.string().regex(UUID_RE).nullable().optional(),
  fullName: z.string().trim().min(1).max(160).optional(),
  biologicalSex: z.enum(["female", "male", "other", "prefer_not_to_say"]).nullable().optional(),
  medicationCurrentlyUsing: z.boolean().nullable().optional(),
  cycleStart: z.string().regex(DATE_RE).nullable().optional(),
  cycleLength: z.number().int().min(15).max(60).nullable().optional(),
  lutealLength: z.number().int().min(7).max(21).nullable().optional(),
});

const ProfilePatchSchema = z.object({
  fullName: z.string().trim().min(1).max(160).optional(),
  onboardingDone: z.boolean().optional(),
  cycleStart: z.string().regex(DATE_RE).nullable().optional(),
  cycleLength: z.number().int().min(15).max(60).nullable().optional(),
  lutealLength: z.number().int().min(7).max(21).nullable().optional(),
});

const ObjectiveNoteSchema = z.object({
  id: z.string().trim().min(1).max(120),
  content: z.string().trim().min(1).max(4000),
  createdAt: z.string().trim().max(60),
  source: z.enum(["manual", "origin", "ai", "journal"]).optional(),
});

const ObjectiveMilestoneSchema = z.object({
  id: z.string().trim().min(1).max(120),
  title: z.string().trim().min(1).max(280),
  order: z.number().int().min(0).max(500).optional(),
  doneWhen: z.string().max(320).optional(),
});

const ObjectiveCreateSchema = z.object({
  title: z.string().trim().min(1).max(280),
  description: z.string().max(2400).nullable().optional(),
  category: z.string().trim().max(60).optional(),
  deadline: z.string().regex(DATE_RE).nullable().optional(),
  resultDefinition: z.string().max(1200).nullable().optional(),
  currentReality: z.string().max(1200).nullable().optional(),
  milestones: z.array(ObjectiveMilestoneSchema).max(40).optional(),
  subgoals: z.array(z.record(z.string(), z.unknown())).max(150).optional(),
  notes: z.array(ObjectiveNoteSchema).max(100).optional(),
});

const ObjectivePatchSchema = z.object({
  title: z.string().trim().min(1).max(280).optional(),
  description: z.string().max(2400).nullable().optional(),
  category: z.string().trim().max(60).optional(),
  deadline: z.string().regex(DATE_RE).nullable().optional(),
  pausedAt: z.string().max(60).nullable().optional(),
  archived: z.boolean().optional(),
  isPrimary: z.boolean().optional(),
  resultDefinition: z.string().max(1200).nullable().optional(),
  currentReality: z.string().max(1200).nullable().optional(),
  milestones: z.array(ObjectiveMilestoneSchema).max(40).optional(),
  subgoals: z.array(z.record(z.string(), z.unknown())).max(150).optional(),
  notes: z.array(ObjectiveNoteSchema).max(100).optional(),
});

const ActionCreateSchema = z.object({
  title: z.string().trim().min(1).max(280),
  doneWhen: z.string().trim().max(320).optional(),
  parentId: z.string().trim().max(120).nullable().optional(),
  milestoneId: z.string().trim().max(120).nullable().optional(),
  effortSize: z.enum(["small", "medium", "large"]).nullable().optional(),
  scheduledFor: z.string().regex(DATE_RE).nullable().optional(),
  stepKind: z.enum(["action", "choice"]).optional(),
  options: z.array(z.string().trim().min(1).max(60)).max(4).optional(),
  chosenOption: z.string().trim().max(80).nullable().optional(),
  aiGenerated: z.boolean().optional(),
  expectedVersion: z.number().int().min(1).optional(),
});

const ActionPatchSchema = z.object({
  title: z.string().trim().min(1).max(280).optional(),
  doneWhen: z.string().trim().max(320).optional(),
  done: z.boolean().optional(),
  parentId: z.string().trim().max(120).nullable().optional(),
  milestoneId: z.string().trim().max(120).nullable().optional(),
  effortSize: z.enum(["small", "medium", "large"]).nullable().optional(),
  scheduledFor: z.string().regex(DATE_RE).nullable().optional(),
  status: z.enum(["active", "done", "rejected", "deferred"]).optional(),
  stepKind: z.enum(["action", "choice"]).optional(),
  options: z.array(z.string().trim().min(1).max(60)).max(4).optional(),
  chosenOption: z.string().trim().max(80).nullable().optional(),
  expectedVersion: z.number().int().min(1).optional(),
});

const ApplyPreviewSchema = z.object({
  expectedVersion: z.number().int().min(1).optional(),
  resultDefinition: z.string().max(1200).nullable().optional(),
  currentReality: z.string().max(1200).nullable().optional(),
  milestones: z.array(ObjectiveMilestoneSchema).max(40).optional(),
  subgoals: z.array(z.record(z.string(), z.unknown())).max(150),
});

const JournalMessageSchema = z.object({
  sessionId: z.string().regex(UUID_RE),
  message: z.string().trim().min(1).max(6000),
  moodCycleContext: z.string().max(2000).optional(),
  localDate: z.string().regex(DATE_RE).optional(),
  locale: z.string().max(24).optional(),
});

const AuraCommandStreamSchema = z.object({
  sessionId: z.string().regex(UUID_RE),
  message: z.string().trim().min(1).max(6000),
  history: z
    .array(
      z.object({
        role: z.enum(["user", "assistant"]),
        content: z.string().max(4000),
      }),
    )
    .max(20)
    .optional(),
  moodCycleContext: z.string().max(2000).optional(),
  locale: z.string().max(24).optional(),
  mode: z.string().max(40).optional(),
});

const CapturePatchSchema = z.object({
  title: z.string().trim().min(1).max(280).optional(),
  content: z.string().max(6000).optional(),
  status: z.enum(["inbox", "completed", "archived"]).optional(),
  items: z
    .array(
      z.object({
        id: z.string().max(120).optional(),
        title: z.string().trim().min(1).max(280),
        done: z.boolean(),
      }),
    )
    .max(100)
    .optional(),
});

const EventLogSchema = z.object({
  eventName: z.string().trim().min(1).max(120).optional(),
  event: z.string().trim().min(1).max(120).optional(),
  name: z.string().trim().min(1).max(120).optional(),
  eventId: z.string().regex(UUID_RE).optional(),
  eventVersion: z.number().int().min(1).max(99).optional(),
  surface: z.string().trim().max(60).optional(),
  path: z.string().trim().max(280).optional(),
  properties: z.record(z.string(), z.unknown()).optional(),
  payload: z.record(z.string(), z.unknown()).optional(),
});

const CheckinGuidanceSchema = z.object({
  localDate: z.string().regex(DATE_RE).optional(),
  hour: z.number().int().min(0).max(23).optional(),
  slot: z.string().trim().max(40).optional(),
  mood: z.number().min(1).max(10).optional(),
  energy: z.number().min(1).max(10).optional(),
  note: z.string().max(2000).optional(),
  cyclePhase: z.string().trim().max(80).optional().nullable(),
  locale: z.string().trim().max(24).optional(),
});

function normalizeDedupTitle(raw: string): string {
  return raw
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase()
    .replace(/[^a-z0-9\s]/g, " ")
    .replace(/\b(eu|vou|quero|preciso|tenho|que|de|da|do|das|dos|para|pra|pro|no|na|nos|nas|um|uma|o|a|os|as|ir|fazer)\b/g, " ")
    .replace(/\s+/g, " ")
    .trim();
}

function isDuplicateObjectiveTitleServer(candidate: string, existingTitles: readonly string[]): boolean {
  const norm = normalizeDedupTitle(candidate);
  if (norm.length < 3) return true;
  const candWords = new Set(norm.split(" ").filter((w) => w.length >= 3));
  for (const title of existingTitles) {
    const existingNorm = normalizeDedupTitle(title);
    if (!existingNorm) continue;
    if (existingNorm === norm) return true;
    if (norm.length >= 6 && (existingNorm.includes(norm) || norm.includes(existingNorm))) return true;
    if (candWords.size >= 2) {
      const existingWords = new Set(existingNorm.split(" ").filter((w) => w.length >= 3));
      let shared = 0;
      for (const word of candWords) {
        if (existingWords.has(word)) shared += 1;
      }
      const denom = Math.min(candWords.size, existingWords.size);
      if (denom >= 2 && shared / denom >= 0.75) return true;
    }
  }
  return false;
}

function effortMinutesServer(effort?: string | null): number {
  if (effort === "large") return 120;
  if (effort === "medium") return 60;
  return 25;
}

function resolveDayPeriodServer(hour: number, slot?: string | null): "morning" | "afternoon" | "evening" {
  if (slot) {
    const s = slot.toLowerCase();
    if (s === "morning" || s === "manha" || s === "manhã") return "morning";
    if (s === "evening" || s === "night" || s === "noite") return "evening";
    if (s === "afternoon" || s === "midday" || s === "tarde") return "afternoon";
  }
  if (hour < 13) return "morning";
  if (hour < 18) return "afternoon";
  return "evening";
}

function parseJsonSafe<T>(raw: string | undefined | null): T | null {
  if (!raw) return null;
  const cleaned = raw
    .trim()
    .replace(/^```(?:json)?\s*/i, "")
    .replace(/\s*```$/i, "")
    .trim();
  if (!cleaned) return null;
  try {
    return JSON.parse(cleaned) as T;
  } catch {
    return null;
  }
}

type RouterDeps = {
  getGeminiClient: () => GoogleGenAI | null;
  getGeminiModel: () => string;
  withRetry: <T>(fn: () => Promise<T>, maxAttempts?: number) => Promise<T>;
  safetyConstitution: string;
};

export function createSupabaseApiRouter(deps: RouterDeps): Router {
  const router = express.Router();

  async function requireAuth(req: Request, res: Response): Promise<{ config: SupabasePublicConfig; auth: AuthUser } | null> {
    const config = resolveSupabasePublicConfig();
    if (!config) {
      res.status(503).json({
        error: "Supabase não configurado no servidor.",
        message: "Configure a URL e a chave pública do Supabase em Settings > Secrets.",
      });
      return null;
    }

    const token = extractBearerToken(req);
    if (!token) {
      res.status(401).json({ error: "Token de autenticação ausente." });
      return null;
    }

    try {
      const auth = await verifyUserToken(config, token);
      if (!auth) {
        res.status(401).json({ error: "Sessão expirada ou inválida." });
        return null;
      }
      return { config, auth };
    } catch {
      res.status(502).json({
        error: "Não foi possível validar sua sessão no Supabase agora.",
        message: "Tente novamente em instantes.",
      });
      return null;
    }
  }

  // ─── Preferences & Profile ────────────────────────────────────────────────

  router.get("/preferences", async (req: Request, res: Response) => {
    const ctx = await requireAuth(req, res);
    if (!ctx) return;
    const { config, auth } = ctx;

    try {
      const [profileRes, prefRes, onboardingRes] = await Promise.all([
        pgRest<Array<Record<string, unknown>>>(config, auth, "profiles", {
          query: {
            select: "id,full_name,onboarding_done,cycle_start,cycle_length,luteal_length,created_at",
            id: `eq.${auth.userId}`,
            limit: "1",
          },
        }).catch(() => ({ data: [] as Array<Record<string, unknown>> })),
        pgRest<Array<Record<string, unknown>>>(config, auth, "user_preferences", {
          query: {
            // Strict column allowlist: never select gcal_access_token / gcal_refresh_token.
            select: "id,timezone,wake_time,sleep_time,morning_checkin_time,evening_review_time,notifications_on,notification_preferences,ai_tone,primary_objective_id",
            user_id: `eq.${auth.userId}`,
            limit: "1",
          },
        }).catch(() => ({ data: [] as Array<Record<string, unknown>> })),
        pgRest<Array<Record<string, unknown>>>(config, auth, "onboarding_responses", {
          query: {
            select: "biological_sex,medication_currently_using",
            user_id: `eq.${auth.userId}`,
            limit: "1",
          },
        }).catch(() => ({ data: [] as Array<Record<string, unknown>> })),
      ]);

      const profile = profileRes.data?.[0] ?? null;
      const pref = prefRes.data?.[0] ?? null;
      const onboarding = onboardingRes.data?.[0] ?? null;

      const rawNotif = asRecord(pref?.notification_preferences) ?? {};
      const notificationPreferences = {
        checkin: typeof rawNotif.checkin === "boolean" ? rawNotif.checkin : (pref?.notifications_on !== false),
        journal: typeof rawNotif.journal === "boolean" ? rawNotif.journal : true,
        planner: false,
        habits: false,
        persistent: typeof rawNotif.persistent === "boolean" ? rawNotif.persistent : true,
        aiSuggestions: typeof rawNotif.aiSuggestions === "boolean" ? rawNotif.aiSuggestions : true,
        journalMorningTime: typeof rawNotif.journalMorningTime === "string" ? rawNotif.journalMorningTime : "11:00",
        journalEveningTime: typeof rawNotif.journalEveningTime === "string" ? rawNotif.journalEveningTime : "19:00",
      };

      res.json({
        fullName: (typeof profile?.full_name === "string" ? profile.full_name : auth.fullName) ?? undefined,
        onboardingDone: profile?.onboarding_done === true,
        cycleStart: typeof profile?.cycle_start === "string" ? profile.cycle_start.slice(0, 10) : null,
        cycleLength: typeof profile?.cycle_length === "number" ? profile.cycle_length : null,
        lutealLength: typeof profile?.luteal_length === "number" ? profile.luteal_length : null,
        timezone: typeof pref?.timezone === "string" ? pref.timezone : "America/Sao_Paulo",
        wakeTime: typeof pref?.wake_time === "string" ? pref.wake_time : null,
        sleepTime: typeof pref?.sleep_time === "string" ? pref.sleep_time : null,
        morningCheckinTime: typeof pref?.morning_checkin_time === "string" ? pref.morning_checkin_time : "08:00",
        eveningReviewTime: typeof pref?.evening_review_time === "string" ? pref.evening_review_time : "20:00",
        notificationsOn: pref?.notifications_on !== false,
        notificationPreferences,
        aiTone: typeof pref?.ai_tone === "string" ? pref.ai_tone : "warm",
        primaryObjectiveId: typeof pref?.primary_objective_id === "string" ? pref.primary_objective_id : null,
        biologicalSex: typeof onboarding?.biological_sex === "string" ? onboarding.biological_sex : null,
        medicationCurrentlyUsing:
          typeof onboarding?.medication_currently_using === "boolean"
            ? onboarding.medication_currently_using
            : null,
      });
    } catch (error) {
      sendRouteError(res, error, "Não foi possível carregar suas preferências.");
    }
  });

  router.patch("/preferences", async (req: Request, res: Response) => {
    const ctx = await requireAuth(req, res);
    if (!ctx) return;
    const { config, auth } = ctx;

    const parsed = PreferencesPatchSchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: "Preferências inválidas." });
      return;
    }

    const input = parsed.data;
    try {
      await ensureProfile(config, auth);

      const prefPayload: Record<string, unknown> = { user_id: auth.userId };
      if (input.timezone !== undefined) prefPayload.timezone = input.timezone;
      if (input.wakeTime !== undefined) prefPayload.wake_time = input.wakeTime;
      if (input.sleepTime !== undefined) prefPayload.sleep_time = input.sleepTime;
      if (input.morningCheckinTime !== undefined) prefPayload.morning_checkin_time = input.morningCheckinTime;
      if (input.eveningReviewTime !== undefined) prefPayload.evening_review_time = input.eveningReviewTime;
      if (input.notificationsOn !== undefined) prefPayload.notifications_on = input.notificationsOn;
      if (input.aiTone !== undefined) prefPayload.ai_tone = input.aiTone;
      if (input.primaryObjectiveId !== undefined) prefPayload.primary_objective_id = input.primaryObjectiveId;
      if (input.notificationPreferences !== undefined) {
        const np = input.notificationPreferences;
        prefPayload.notification_preferences = {
          checkin: typeof np.checkin === "boolean" ? np.checkin : true,
          journal: typeof np.journal === "boolean" ? np.journal : true,
          planner: false,
          habits: false,
          persistent: typeof np.persistent === "boolean" ? np.persistent : true,
          aiSuggestions: typeof np.aiSuggestions === "boolean" ? np.aiSuggestions : true,
          journalMorningTime:
            typeof np.journalMorningTime === "string" && TIME_RE.test(np.journalMorningTime)
              ? np.journalMorningTime
              : "11:00",
          journalEveningTime:
            typeof np.journalEveningTime === "string" && TIME_RE.test(np.journalEveningTime)
              ? np.journalEveningTime
              : "19:00",
        };
      }

      if (Object.keys(prefPayload).length > 1) {
        await pgRestWriteResilient(config, auth, "user_preferences", prefPayload, {
          method: "POST",
          query: { on_conflict: "user_id" },
          prefer: ["resolution=merge-duplicates", "return=minimal"],
        });
      }

      const profilePatch: Record<string, unknown> = {};
      if (input.fullName !== undefined) profilePatch.full_name = input.fullName;
      if (input.cycleStart !== undefined) profilePatch.cycle_start = input.cycleStart;
      if (input.cycleLength !== undefined) profilePatch.cycle_length = input.cycleLength;
      if (input.lutealLength !== undefined) profilePatch.luteal_length = input.lutealLength;
      if (Object.keys(profilePatch).length > 0) {
        await pgRestWriteResilient(config, auth, "profiles", profilePatch, {
          method: "PATCH",
          query: { id: `eq.${auth.userId}` },
          prefer: ["return=minimal"],
        });
      }

      if (input.biologicalSex !== undefined || input.medicationCurrentlyUsing !== undefined) {
        const onboardingPayload: Record<string, unknown> = { user_id: auth.userId };
        if (input.biologicalSex !== undefined) onboardingPayload.biological_sex = input.biologicalSex;
        if (input.medicationCurrentlyUsing !== undefined) {
          onboardingPayload.medication_currently_using = input.medicationCurrentlyUsing;
        }
        await pgRestWriteResilient(config, auth, "onboarding_responses", onboardingPayload, {
          method: "POST",
          query: { on_conflict: "user_id" },
          prefer: ["resolution=merge-duplicates", "return=minimal"],
        });
      }

      res.json({ ok: true });
    } catch (error) {
      sendRouteError(res, error, "Não foi possível salvar suas preferências.");
    }
  });

  router.patch("/profile", async (req: Request, res: Response) => {
    const ctx = await requireAuth(req, res);
    if (!ctx) return;
    const { config, auth } = ctx;

    const parsed = ProfilePatchSchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: "Dados de perfil inválidos." });
      return;
    }

    try {
      await ensureProfile(config, auth);
      const patch: Record<string, unknown> = {};
      if (parsed.data.fullName !== undefined) patch.full_name = parsed.data.fullName;
      if (parsed.data.onboardingDone !== undefined) patch.onboarding_done = parsed.data.onboardingDone;
      if (parsed.data.cycleStart !== undefined) patch.cycle_start = parsed.data.cycleStart;
      if (parsed.data.cycleLength !== undefined) patch.cycle_length = parsed.data.cycleLength;
      if (parsed.data.lutealLength !== undefined) patch.luteal_length = parsed.data.lutealLength;

      if (Object.keys(patch).length > 0) {
        await pgRestWriteResilient(config, auth, "profiles", patch, {
          method: "PATCH",
          query: { id: `eq.${auth.userId}` },
          prefer: ["return=minimal"],
        });
      }
      res.json({ ok: true, ...parsed.data });
    } catch (error) {
      sendRouteError(res, error, "Não foi possível atualizar seu perfil.");
    }
  });

  router.post("/profile/auto-update", async (req: Request, res: Response) => {
    const ctx = await requireAuth(req, res);
    if (!ctx) return;
    const { config, auth } = ctx;

    const rec = asRecord(req.body);
    const summary = typeof rec?.summary === "string" ? rec.summary.trim().slice(0, 2000) : null;
    try {
      if (summary) {
        await ensureProfile(config, auth);
        await pgRestWriteResilient(
          config,
          auth,
          "onboarding_responses",
          { user_id: auth.userId, ai_profile_summary: summary },
          {
            method: "POST",
            query: { on_conflict: "user_id" },
            prefer: ["resolution=merge-duplicates", "return=minimal"],
          },
        );
      }
      res.json({ ok: true });
    } catch (error) {
      sendRouteError(res, error, "Não foi possível atualizar o resumo do perfil.");
    }
  });

  // ─── Check-ins ────────────────────────────────────────────────────────────

  router.get("/checkins", async (req: Request, res: Response) => {
    const ctx = await requireAuth(req, res);
    if (!ctx) return;
    const { config, auth } = ctx;

    const rawDays = Number(req.query.days ?? 90);
    const days = Number.isFinite(rawDays) ? Math.min(Math.max(Math.ceil(rawDays), 1), 180) : 90;
    const since = isoDateDaysAgo(days);

    try {
      const { data } = await pgRest<Array<Record<string, unknown>>>(config, auth, "daily_checkins", {
        query: {
          select: "*",
          user_id: `eq.${auth.userId}`,
          local_date: `gte.${since}`,
          order: "local_date.desc,recorded_at.desc",
          limit: "600",
        },
      });
      res.json((data ?? []).map(mapCheckinRow));
    } catch (error) {
      sendRouteError(res, error, "Não foi possível carregar seus check-ins.");
    }
  });

  router.post("/checkins", async (req: Request, res: Response) => {
    const ctx = await requireAuth(req, res);
    if (!ctx) return;
    const { config, auth } = ctx;

    const parsed = CheckinCreateSchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({
        error: "Check-in inválido.",
        message: "Informe humor e energia entre 1 e 10 e uma data válida.",
      });
      return;
    }

    const input = parsed.data;
    const moodScore = Math.round(input.moodScore);
    const energyScore = Math.round(input.energyScore);
    const riskSafety = assessRiskSafety({
      text: [input.note, input.mixedEpisodeNote].filter(Boolean).join(" "),
      moodScore,
      energyScore,
      sleepScore: input.sleepScore ?? null,
      irritabilityScore: input.irritabilityScore ?? null,
    });
    const classified = classifyStateFromScores(moodScore, energyScore);

    let stateSummary: string | null = null;
    let recommendations: string[] = [];
    let analysisStatus: "available" | "unavailable" = "unavailable";

    const ai = deps.getGeminiClient();
    const skipSlowAi = input.source === "onboarding";
    if (ai && !skipSlowAi && riskSafety.route !== "crisis_protocol") {
      try {
        const prompt = [
          "Leia este check-in real da usuária em português do Brasil.",
          `Humor: ${moodScore}/10 | Energia: ${energyScore}/10 | Composto 60/40: ${(moodScore * MOOD_WEIGHT + energyScore * ENERGY_WEIGHT).toFixed(1)}/10`,
          input.sleepHours != null ? `Sono: ${input.sleepHours}h` : "",
          input.sleepScore != null ? `Qualidade do sono: ${input.sleepScore}/10` : "",
          input.factors?.length ? `Fatores: ${input.factors.join(", ")}` : "",
          input.emotions?.length ? `Emoções: ${input.emotions.join(", ")}` : "",
          input.note ? `Nota: ${input.note}` : "",
          `Risco avaliado: ${riskSafety.riskLevel} (${riskSafety.route})`,
          "Retorne JSON com analysis (1 a 2 frases calmas e práticas, sem diagnosticar nem comentar medicação) e recommendations (1 a 2 sugestões curtas possíveis).",
        ]
          .filter(Boolean)
          .join("\n");

        const geminiRes = await deps.withRetry(
          () =>
            ai.models.generateContent({
              model: deps.getGeminiModel(),
              contents: prompt,
              config: {
                systemInstruction: deps.safetyConstitution,
                thinkingConfig: { thinkingLevel: ThinkingLevel.LOW },
                responseMimeType: "application/json",
                responseSchema: {
                  type: Type.OBJECT,
                  required: ["analysis", "recommendations"],
                  properties: {
                    analysis: { type: Type.STRING },
                    recommendations: { type: Type.ARRAY, items: { type: Type.STRING } },
                  },
                },
              },
            }),
          2,
        );

        const parsedAi = parseJsonSafe<{
          analysis?: string;
          recommendations?: string[];
        }>(geminiRes.text) ?? {};
        if (typeof parsedAi.analysis === "string" && parsedAi.analysis.trim()) {
          stateSummary = parsedAi.analysis.trim();
          recommendations = Array.isArray(parsedAi.recommendations)
            ? parsedAi.recommendations.filter((r): r is string => typeof r === "string" && r.trim().length > 0).slice(0, 3)
            : [];
          analysisStatus = "available";
        }
      } catch {
        // Never block check-in persistence when Gemini is temporarily unreachable.
        analysisStatus = "unavailable";
      }
    }

    const aiState = {
      analysisStatus,
      analysis: stateSummary,
      recommendations,
      suggestedIntensity: energyScore <= 3 ? "L" : energyScore >= 8 ? "A" : "M",
      riskSafety,
      emotions: input.emotions ?? [],
    };

    try {
      await ensureProfile(config, auth);

      const rowPayload: Record<string, unknown> = {
        user_id: auth.userId,
        local_date: input.localDate,
        recorded_at: new Date().toISOString(),
        checkin_slot: input.checkinSlot,
        checkin_purpose: input.checkinPurpose ?? "window",
        mood_score: moodScore,
        energy_score: energyScore,
        source: input.source ?? "screen",
        factors: input.factors ?? [],
        emotions: input.emotions ?? [],
        state_label: classified.label,
        state_label_type: classified.type,
        state_summary: stateSummary,
        ai_state: aiState,
      };
      if (input.clarityScore != null) rowPayload.clarity_score = Math.round(input.clarityScore);
      if (input.irritabilityScore != null) rowPayload.irritability_score = Math.round(input.irritabilityScore);
      if (input.physicalScore != null) rowPayload.physical_score = Math.round(input.physicalScore);
      if (input.socialScore != null) rowPayload.social_score = Math.round(input.socialScore);
      if (input.sleepScore != null) rowPayload.sleep_score = Math.round(input.sleepScore);
      if (input.sleepHours != null) rowPayload.sleep_hours = input.sleepHours;
      if (input.idempotencyKey) rowPayload.idempotency_key = input.idempotencyKey;
      if (input.signalMetadata) rowPayload.signal_metadata = input.signalMetadata;
      if (input.note !== undefined) rowPayload.note = input.note?.trim() || null;
      if (input.isFlowing !== undefined) rowPayload.is_flowing = input.isFlowing;
      if (input.flowDay !== undefined) rowPayload.flow_day = input.flowDay;
      if (input.flowIntensity !== undefined) rowPayload.flow_intensity = input.flowIntensity;
      if (input.symptomLevels?.colica !== undefined) rowPayload.symptom_colica = input.symptomLevels.colica;
      if (input.symptomLevels?.dorCabeca !== undefined) rowPayload.symptom_dor_cabeca = input.symptomLevels.dorCabeca;
      if (input.physicalSymptoms !== undefined) rowPayload.physical_symptoms = input.physicalSymptoms;
      if (input.menstrualPhase !== undefined) rowPayload.menstrual_phase = input.menstrualPhase;
      if (input.cycleDay !== undefined) rowPayload.cycle_day = input.cycleDay;
      if (input.medicationTakenToday !== undefined) rowPayload.medication_taken_today = input.medicationTakenToday;
      if (input.focusScore !== undefined) rowPayload.focus_score = input.focusScore != null ? Math.round(input.focusScore) : null;
      if (input.hyperfocusOccurred !== undefined) rowPayload.hyperfocus_occurred = input.hyperfocusOccurred;
      if (input.mixedEpisodeNote !== undefined) rowPayload.mixed_episode_note = input.mixedEpisodeNote?.trim() || null;
      if (input.dayType !== undefined) rowPayload.day_type = input.dayType;

      const rows = await pgRestWriteResilient<Array<Record<string, unknown>>>(
        config,
        auth,
        "daily_checkins",
        rowPayload,
        {
          method: "POST",
          query: { on_conflict: "user_id,local_date,checkin_slot" },
          prefer: ["resolution=merge-duplicates", "return=representation"],
        },
      );

      const saved = rows?.[0];

      // Auto-sync cycle_start when the user confirms her period started today (day 1),
      // keeping the smart cycle window calibrated without manual edits.
      if (input.isFlowing === true && (input.flowDay === 1 || input.flowDay == null) && DATE_RE.test(input.localDate)) {
        const shouldUpdateStart = input.flowDay === 1;
        if (shouldUpdateStart) {
          await pgRestWriteResilient(
            config,
            auth,
            "profiles",
            { cycle_start: input.localDate },
            { method: "PATCH", query: { id: `eq.${auth.userId}` }, prefer: ["return=minimal"] },
          ).catch(() => undefined);
        }
      }

      res.status(201).json({
        ...(saved ? mapCheckinRow(saved) : {}),
        analysisStatus,
        riskSafety,
      });
    } catch (error) {
      sendRouteError(res, error, "Não foi possível salvar seu check-in.");
    }
  });

  // ─── Objectives & Actions (/goals) ────────────────────────────────────────

  async function fetchPrimaryObjectiveId(config: SupabasePublicConfig, auth: AuthUser): Promise<string | null> {
    try {
      const { data } = await pgRest<Array<{ primary_objective_id?: string | null }>>(
        config,
        auth,
        "user_preferences",
        {
          query: {
            select: "primary_objective_id",
            user_id: `eq.${auth.userId}`,
            limit: "1",
          },
        },
      );
      const id = data?.[0]?.primary_objective_id;
      return typeof id === "string" ? id : null;
    } catch {
      return null;
    }
  }

  async function fetchOwnedObjective(
    config: SupabasePublicConfig,
    auth: AuthUser,
    id: string,
  ): Promise<Record<string, unknown> | null> {
    const { data } = await pgRest<Array<Record<string, unknown>>>(config, auth, "objectives", {
      query: {
        select: "*",
        id: `eq.${id}`,
        user_id: `eq.${auth.userId}`,
        limit: "1",
      },
    });
    return data?.[0] ?? null;
  }

  router.get("/objectives", async (req: Request, res: Response) => {
    const ctx = await requireAuth(req, res);
    if (!ctx) return;
    const { config, auth } = ctx;

    try {
      const [{ data }, primaryId] = await Promise.all([
        pgRest<Array<Record<string, unknown>>>(config, auth, "objectives", {
          query: {
            select: "*",
            user_id: `eq.${auth.userId}`,
            archived: "eq.false",
            order: "created_at.desc",
            limit: "200",
          },
        }),
        fetchPrimaryObjectiveId(config, auth),
      ]);
      res.json((data ?? []).map((row) => mapObjectiveRow(row, primaryId)));
    } catch (error) {
      sendRouteError(res, error, "Não foi possível carregar seus objetivos.");
    }
  });

  router.post("/objectives", async (req: Request, res: Response) => {
    const ctx = await requireAuth(req, res);
    if (!ctx) return;
    const { config, auth } = ctx;

    const parsed = ObjectiveCreateSchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: "Informe um título válido para o objetivo." });
      return;
    }

    const input = parsed.data;
    const subgoals = normalizeSubgoals(input.subgoals ?? []);
    const milestones = (input.milestones ?? []).map((m, idx) => ({
      id: m.id,
      title: m.title,
      order: m.order ?? idx,
      doneWhen: (m.doneWhen ?? "").trim(),
    }));
    const progress = computeObjectiveProgress(subgoals, 0);

    try {
      await ensureProfile(config, auth);
      const payload: Record<string, unknown> = {
        user_id: auth.userId,
        title: input.title,
        description: input.description ?? null,
        category: input.category ?? "geral",
        deadline: input.deadline ?? null,
        result_definition: input.resultDefinition ?? null,
        current_reality: input.currentReality ?? null,
        milestones,
        subgoals,
        progress,
        path_version: 1,
        path_status: subgoals.length > 0 ? "ready" : "not_started",
        archived: false,
        notes: input.notes ?? [],
      };
      const rows = await pgRestWriteResilient<Array<Record<string, unknown>>>(
        config,
        auth,
        "objectives",
        payload,
        {
          method: "POST",
          prefer: ["return=representation"],
        },
      );
      const created = rows?.[0];
      res.status(201).json(created ? mapObjectiveRow(created, null) : { ok: true });
    } catch (error) {
      sendRouteError(res, error, "Não foi possível criar o objetivo.");
    }
  });

  router.post("/objectives/recover-actions", async (req: Request, res: Response) => {
    const ctx = await requireAuth(req, res);
    if (!ctx) return;
    res.json({
      eligible: 0,
      attempted: 0,
      recovered: 0,
      failed: 0,
      deferred: 0,
      retryAfterMs: null,
    });
  });

  router.patch("/objectives/:id", async (req: Request, res: Response) => {
    const ctx = await requireAuth(req, res);
    if (!ctx) return;
    const { config, auth } = ctx;

    const id = String(req.params.id ?? "");
    if (!isValidUuid(id)) {
      res.status(400).json({ error: "Identificador de objetivo inválido." });
      return;
    }

    const parsed = ObjectivePatchSchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: "Dados inválidos para atualizar o objetivo." });
      return;
    }

    const input = parsed.data;
    try {
      const existing = await fetchOwnedObjective(config, auth, id);
      if (!existing) {
        res.status(404).json({ error: "Objetivo não encontrado." });
        return;
      }

      const patch: Record<string, unknown> = {};
      if (input.title !== undefined) patch.title = input.title;
      if (input.description !== undefined) patch.description = input.description;
      if (input.category !== undefined) patch.category = input.category;
      if (input.deadline !== undefined) patch.deadline = input.deadline;
      if (input.pausedAt !== undefined) patch.paused_at = input.pausedAt;
      if (input.archived !== undefined) patch.archived = input.archived;
      if (input.resultDefinition !== undefined) patch.result_definition = input.resultDefinition;
      if (input.currentReality !== undefined) patch.current_reality = input.currentReality;
      if (input.milestones !== undefined) {
        patch.milestones = input.milestones.map((m, idx) => ({
          id: m.id,
          title: m.title,
          order: m.order ?? idx,
          doneWhen: (m.doneWhen ?? "").trim(),
        }));
      }
      if (input.subgoals !== undefined) {
        const subgoals = normalizeSubgoals(input.subgoals);
        patch.subgoals = subgoals;
        patch.progress = computeObjectiveProgress(subgoals);
        patch.path_version = (Number(existing.path_version) || 1) + 1;
      }
      if (input.notes !== undefined) patch.notes = input.notes;

      let updated = existing;
      if (Object.keys(patch).length > 0) {
        const rows = await pgRestWriteResilient<Array<Record<string, unknown>>>(
          config,
          auth,
          "objectives",
          patch,
          {
            method: "PATCH",
            query: { id: `eq.${id}`, user_id: `eq.${auth.userId}` },
            prefer: ["return=representation"],
          },
        );
        updated = rows?.[0] ?? existing;
      }

      if (input.isPrimary !== undefined) {
        await ensureProfile(config, auth);
        await pgRestWriteResilient(
          config,
          auth,
          "user_preferences",
          {
            user_id: auth.userId,
            primary_objective_id: input.isPrimary ? id : null,
          },
          {
            method: "POST",
            query: { on_conflict: "user_id" },
            prefer: ["resolution=merge-duplicates", "return=minimal"],
          },
        );
      }

      const primaryId = input.isPrimary !== undefined
        ? (input.isPrimary ? id : null)
        : await fetchPrimaryObjectiveId(config, auth);
      res.json(mapObjectiveRow(updated, primaryId));
    } catch (error) {
      sendRouteError(res, error, "Não foi possível atualizar o objetivo.");
    }
  });

  router.delete("/objectives/:id", async (req: Request, res: Response) => {
    const ctx = await requireAuth(req, res);
    if (!ctx) return;
    const { config, auth } = ctx;

    const id = String(req.params.id ?? "");
    if (!isValidUuid(id)) {
      res.status(400).json({ error: "Identificador de objetivo inválido." });
      return;
    }

    try {
      await pgRest(config, auth, "objectives", {
        method: "DELETE",
        query: { id: `eq.${id}`, user_id: `eq.${auth.userId}` },
        prefer: ["return=minimal"],
      });
      res.status(204).end();
    } catch (error) {
      sendRouteError(res, error, "Não foi possível excluir o objetivo.");
    }
  });

  router.post("/objectives/:id/actions", async (req: Request, res: Response) => {
    const ctx = await requireAuth(req, res);
    if (!ctx) return;
    const { config, auth } = ctx;

    const id = String(req.params.id ?? "");
    if (!isValidUuid(id)) {
      res.status(400).json({ error: "Identificador de objetivo inválido." });
      return;
    }

    const parsed = ActionCreateSchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: "Informe um título válido para o passo." });
      return;
    }

    try {
      const existing = await fetchOwnedObjective(config, auth, id);
      if (!existing) {
        res.status(404).json({ error: "Objetivo não encontrado." });
        return;
      }

      const subgoals = normalizeSubgoals(existing.subgoals);
      const nextVersion = (Number(existing.path_version) || 1) + 1;
      const sanitizedOptions = sanitizeSubgoalOptions(parsed.data.options);
      const newAction: StoredSubgoal = {
        id: `act-${crypto.randomUUID().slice(0, 12)}`,
        title: parsed.data.title,
        done: false,
        order: subgoals.length,
        doneWhen: parsed.data.doneWhen?.trim() || parsed.data.title,
        milestoneId: parsed.data.milestoneId ?? null,
        parentId: parsed.data.parentId ?? null,
        effortSize: parsed.data.effortSize ?? "small",
        scheduledFor: parsed.data.scheduledFor ?? null,
        basedOn: parsed.data.aiGenerated ? "inferred" : "stated",
        aiGenerated: parsed.data.aiGenerated === true,
        userEdited: parsed.data.aiGenerated !== true,
        ...(sanitizedOptions
          ? {
              stepKind: "choice" as const,
              options: sanitizedOptions,
              chosenOption: parsed.data.chosenOption?.trim() || null,
            }
          : parsed.data.stepKind
            ? { stepKind: parsed.data.stepKind }
            : {}),
      };
      const nextSubgoals = [...subgoals, newAction];
      const progress = computeObjectiveProgress(nextSubgoals);

      const rows = await pgRestWriteResilient<Array<Record<string, unknown>>>(
        config,
        auth,
        "objectives",
        {
          subgoals: nextSubgoals,
          progress,
          path_version: nextVersion,
          path_status: "ready",
        },
        {
          method: "PATCH",
          query: { id: `eq.${id}`, user_id: `eq.${auth.userId}` },
          prefer: ["return=representation"],
        },
      );

      const primaryId = await fetchPrimaryObjectiveId(config, auth);
      res.status(201).json({
        action: newAction,
        pathVersion: nextVersion,
        objective: rows?.[0] ? mapObjectiveRow(rows[0], primaryId) : null,
      });
    } catch (error) {
      sendRouteError(res, error, "Não foi possível adicionar o passo.");
    }
  });

  router.patch("/objectives/:id/actions/:actionId", async (req: Request, res: Response) => {
    const ctx = await requireAuth(req, res);
    if (!ctx) return;
    const { config, auth } = ctx;

    const id = String(req.params.id ?? "");
    const actionId = String(req.params.actionId ?? "").trim();
    if (!isValidUuid(id) || !actionId || actionId.length > 120) {
      res.status(400).json({ error: "Identificador inválido." });
      return;
    }

    const parsed = ActionPatchSchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: "Dados inválidos para atualizar a ação." });
      return;
    }

    try {
      const existing = await fetchOwnedObjective(config, auth, id);
      if (!existing) {
        res.status(404).json({ error: "Objetivo não encontrado." });
        return;
      }

      const subgoals = normalizeSubgoals(existing.subgoals);
      const index = subgoals.findIndex((item) => item.id === actionId);
      if (index === -1) {
        res.status(404).json({ error: "Ação não encontrada." });
        return;
      }

      const current = subgoals[index];
      const patchedOptions =
        parsed.data.options !== undefined ? sanitizeSubgoalOptions(parsed.data.options) : undefined;
      const updatedAction: StoredSubgoal = {
        ...current,
        ...(parsed.data.title !== undefined ? { title: parsed.data.title, userEdited: true } : {}),
        ...(parsed.data.doneWhen !== undefined ? { doneWhen: parsed.data.doneWhen || current.title, userEdited: true } : {}),
        ...(parsed.data.done !== undefined ? { done: parsed.data.done } : {}),
        ...(parsed.data.parentId !== undefined ? { parentId: parsed.data.parentId } : {}),
        ...(parsed.data.milestoneId !== undefined ? { milestoneId: parsed.data.milestoneId } : {}),
        ...(parsed.data.effortSize !== undefined ? { effortSize: parsed.data.effortSize } : {}),
        ...(parsed.data.scheduledFor !== undefined ? { scheduledFor: parsed.data.scheduledFor } : {}),
        ...(parsed.data.status !== undefined ? { status: parsed.data.status } : {}),
        ...(parsed.data.stepKind !== undefined ? { stepKind: parsed.data.stepKind } : {}),
        ...(patchedOptions ? { options: patchedOptions, stepKind: "choice" as const } : {}),
        ...(parsed.data.chosenOption !== undefined
          ? {
              chosenOption:
                typeof parsed.data.chosenOption === "string" && parsed.data.chosenOption.trim()
                  ? parsed.data.chosenOption.trim().slice(0, 80)
                  : null,
            }
          : {}),
      };
      const nextSubgoals = [...subgoals];
      nextSubgoals[index] = updatedAction;
      const nextVersion = (Number(existing.path_version) || 1) + 1;
      const progress = computeObjectiveProgress(nextSubgoals);

      await pgRestWriteResilient(
        config,
        auth,
        "objectives",
        { subgoals: nextSubgoals, progress, path_version: nextVersion },
        {
          method: "PATCH",
          query: { id: `eq.${id}`, user_id: `eq.${auth.userId}` },
          prefer: ["return=minimal"],
        },
      );

      res.json({ action: updatedAction, progress, pathVersion: nextVersion });
    } catch (error) {
      sendRouteError(res, error, "Não foi possível atualizar a ação.");
    }
  });

  router.delete("/objectives/:id/actions/:actionId", async (req: Request, res: Response) => {
    const ctx = await requireAuth(req, res);
    if (!ctx) return;
    const { config, auth } = ctx;

    const id = String(req.params.id ?? "");
    const actionId = String(req.params.actionId ?? "").trim();
    if (!isValidUuid(id) || !actionId || actionId.length > 120) {
      res.status(400).json({ error: "Identificador inválido." });
      return;
    }

    try {
      const existing = await fetchOwnedObjective(config, auth, id);
      if (!existing) {
        res.status(404).json({ error: "Objetivo não encontrado." });
        return;
      }

      const subgoals = normalizeSubgoals(existing.subgoals);
      const nextSubgoals = subgoals
        .filter((item) => item.id !== actionId)
        .map((item, idx) => ({
          ...item,
          parentId: item.parentId === actionId ? null : item.parentId,
          order: idx,
        }));
      const nextVersion = (Number(existing.path_version) || 1) + 1;
      const progress = computeObjectiveProgress(nextSubgoals);

      await pgRestWriteResilient(
        config,
        auth,
        "objectives",
        { subgoals: nextSubgoals, progress, path_version: nextVersion },
        {
          method: "PATCH",
          query: { id: `eq.${id}`, user_id: `eq.${auth.userId}` },
          prefer: ["return=minimal"],
        },
      );

      res.json({ ok: true, progress, pathVersion: nextVersion });
    } catch (error) {
      sendRouteError(res, error, "Não foi possível remover a ação.");
    }
  });

  router.post("/objectives/:id/subgoals/:subGoalId/complete", async (req: Request, res: Response) => {
    const ctx = await requireAuth(req, res);
    if (!ctx) return;
    const { config, auth } = ctx;

    const id = String(req.params.id ?? "");
    const subGoalId = String(req.params.subGoalId ?? "").trim();
    if (!isValidUuid(id) || !subGoalId || subGoalId.length > 120) {
      res.status(400).json({ error: "Identificador inválido." });
      return;
    }

    try {
      const existing = await fetchOwnedObjective(config, auth, id);
      if (!existing) {
        res.status(404).json({ error: "Objetivo não encontrado." });
        return;
      }

      const subgoals = normalizeSubgoals(existing.subgoals);
      const idx = subgoals.findIndex((item) => item.id === subGoalId);
      if (idx === -1) {
        res.status(404).json({ error: "Ação não encontrada." });
        return;
      }

      const wasDone = subgoals[idx].done;
      const prevProgress = computeObjectiveProgress(subgoals);
      const nextDone = !wasDone;
      const nextSubgoals = [...subgoals];
      nextSubgoals[idx] = { ...subgoals[idx], done: nextDone };
      const progress = computeObjectiveProgress(nextSubgoals);
      const nextVersion = (Number(existing.path_version) || 1) + 1;

      await pgRestWriteResilient(
        config,
        auth,
        "objectives",
        { subgoals: nextSubgoals, progress, path_version: nextVersion },
        {
          method: "PATCH",
          query: { id: `eq.${id}`, user_id: `eq.${auth.userId}` },
          prefer: ["return=minimal"],
        },
      );

      const completedNow = !wasDone && nextDone;
      const objectiveCompletedNow = completedNow && prevProgress < 100 && progress === 100;
      const nextOpen = nextSubgoals.find((item) => !item.done && item.status !== "rejected" && item.status !== "deferred");

      if (completedNow) {
        const localDate =
          typeof asRecord(req.body)?.localDate === "string" && DATE_RE.test(String(asRecord(req.body)?.localDate))
            ? String(asRecord(req.body)?.localDate)
            : todayIsoDate();
        void pgRestWriteResilient(
          config,
          auth,
          "event_logs",
          {
            user_id: auth.userId,
            event_name: "goal_action_completed",
            surface: "goals",
            properties: { objectiveId: id, subGoalId, localDate, progress },
          },
          { method: "POST", prefer: ["return=minimal"] },
        ).catch(() => undefined);
      }

      res.json({
        objectiveId: id,
        progress,
        nextAction: nextOpen
          ? { id: nextOpen.id, title: nextOpen.title, order: nextOpen.order, plannerBlockId: nextOpen.plannerBlockId ?? null }
          : null,
        completedNow,
        objectiveCompletedNow,
        reward: completedNow
          ? {
              xpEarned: objectiveCompletedNow ? 50 : 15,
              headline: objectiveCompletedNow ? "Objetivo concluído" : "Passo concluído",
              detail: nextOpen ? `Próximo: ${nextOpen.title}` : "Todos os passos feitos.",
              animation: objectiveCompletedNow ? "confetti" : "pop",
              intensity: objectiveCompletedNow ? "high" : "subtle",
            }
          : null,
      });
    } catch (error) {
      sendRouteError(res, error, "Não foi possível atualizar o status da ação.");
    }
  });

  router.post("/objectives/:id/path/apply-preview", async (req: Request, res: Response) => {
    const ctx = await requireAuth(req, res);
    if (!ctx) return;
    const { config, auth } = ctx;

    const id = String(req.params.id ?? "");
    if (!isValidUuid(id)) {
      res.status(400).json({ error: "Identificador de objetivo inválido." });
      return;
    }

    const parsed = ApplyPreviewSchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: "Prévia de desdobramento inválida." });
      return;
    }

    try {
      const existing = await fetchOwnedObjective(config, auth, id);
      if (!existing) {
        res.status(404).json({ error: "Objetivo não encontrado." });
        return;
      }

      const existingSubgoals = normalizeSubgoals(existing.subgoals);
      const doneExisting = existingSubgoals.filter((item) => item.done);
      const doneIds = new Set(doneExisting.map((item) => item.id));
      const incoming = normalizeSubgoals(parsed.data.subgoals).filter((item) => !doneIds.has(item.id));
      const merged = [...doneExisting, ...incoming].map((item, idx) => ({ ...item, order: idx }));
      const nextVersion = (Number(existing.path_version) || 1) + 1;
      const progress = computeObjectiveProgress(merged);

      const patch: Record<string, unknown> = {
        subgoals: merged,
        progress,
        path_version: nextVersion,
        path_status: "ready",
      };
      if (parsed.data.resultDefinition !== undefined) patch.result_definition = parsed.data.resultDefinition;
      if (parsed.data.currentReality !== undefined) patch.current_reality = parsed.data.currentReality;
      if (parsed.data.milestones !== undefined) {
        patch.milestones = parsed.data.milestones.map((m, idx) => ({
          id: m.id,
          title: m.title,
          order: m.order ?? idx,
          doneWhen: (m.doneWhen ?? "").trim(),
        }));
      }

      const rows = await pgRestWriteResilient<Array<Record<string, unknown>>>(
        config,
        auth,
        "objectives",
        patch,
        {
          method: "PATCH",
          query: { id: `eq.${id}`, user_id: `eq.${auth.userId}` },
          prefer: ["return=representation"],
        },
      );

      const primaryId = await fetchPrimaryObjectiveId(config, auth);
      res.json(rows?.[0] ? mapObjectiveRow(rows[0], primaryId) : { ok: true, pathVersion: nextVersion });
    } catch (error) {
      sendRouteError(res, error, "Não foi possível aplicar o caminho.");
    }
  });

  // ─── Home Operational Reading, Priorities, Progress, Jornada ──────────────

  router.get("/daily-priorities", async (req: Request, res: Response) => {
    const ctx = await requireAuth(req, res);
    if (!ctx) return;
    const { config, auth } = ctx;

    const localDate =
      typeof req.query.localDate === "string" && DATE_RE.test(req.query.localDate)
        ? req.query.localDate
        : todayIsoDate();

    try {
      const [{ data }, primaryId] = await Promise.all([
        pgRest<Array<Record<string, unknown>>>(config, auth, "objectives", {
          query: {
            select: "*",
            user_id: `eq.${auth.userId}`,
            archived: "eq.false",
            order: "created_at.desc",
            limit: "100",
          },
        }),
        fetchPrimaryObjectiveId(config, auth),
      ]);

      const activeObjectives = (data ?? [])
        .map((row) => mapObjectiveRow(row, primaryId))
        .filter((obj) => !obj.pausedAt && obj.progress < 100);

      const focusObj =
        activeObjectives.find((obj) => obj.isPrimary) ??
        [...activeObjectives].sort((a, b) => {
          if (a.deadline && b.deadline) return a.deadline.localeCompare(b.deadline);
          if (a.deadline) return -1;
          if (b.deadline) return 1;
          return 0;
        })[0] ??
        null;

      const items = activeObjectives.flatMap((obj) => {
        const open = obj.subgoals.filter(
          (a) => !a.done && a.status !== "rejected" && a.status !== "deferred",
        );
        return open.slice(0, 2).map((action, idx) => {
          const isDueToday = typeof action.scheduledFor === "string" && action.scheduledFor <= localDate;
          const urgency: "low" | "medium" | "high" = isDueToday
            ? "high"
            : obj.deadline && obj.deadline <= isoDateDaysAgo(-7)
              ? "medium"
              : "low";
          const importance: "low" | "medium" | "high" = obj.isPrimary || idx === 0 ? "high" : "medium";
          return {
            objectiveId: obj.id,
            objectiveTitle: obj.title,
            actionId: action.id,
            actionTitle: action.title,
            reason: isDueToday
              ? "Agendada para hoje ou atrasada."
              : obj.isPrimary
                ? "Próximo passo do seu objetivo principal."
                : "Próximo passo concreto disponível.",
            urgency,
            importance,
            scheduledFor: action.scheduledFor ?? null,
            deadline: obj.deadline ?? null,
          };
        });
      });

      res.json({
        status: "ready",
        focus: focusObj
          ? {
              objectiveId: focusObj.id,
              source: focusObj.isPrimary ? "manual" : "airia",
              reason: focusObj.isPrimary
                ? "Marcado por você como foco principal."
                : focusObj.deadline
                  ? `Prazo mais próximo (${focusObj.deadline}).`
                  : "Objetivo ativo mais recente com passos abertos.",
            }
          : null,
        priorities: items.slice(0, 3),
        canWait: items.slice(3, 8),
      });
    } catch (error) {
      sendRouteError(res, error, "Não foi possível carregar as prioridades do dia.");
    }
  });

  router.get("/airia/reading", async (req: Request, res: Response) => {
    const ctx = await requireAuth(req, res);
    if (!ctx) return;
    const { config, auth } = ctx;

    const to = typeof req.query.to === "string" && DATE_RE.test(req.query.to) ? req.query.to : todayIsoDate();
    const from =
      typeof req.query.from === "string" && DATE_RE.test(req.query.from) ? req.query.from : isoDateDaysAgo(14);

    try {
      const [{ data: checkinRows }, { data: objRows }, primaryId] = await Promise.all([
        pgRest<Array<Record<string, unknown>>>(config, auth, "daily_checkins", {
          query: {
            select: "id,local_date,recorded_at,mood_score,energy_score,sleep_score,irritability_score,note,mixed_episode_note",
            user_id: `eq.${auth.userId}`,
            local_date: `gte.${from}`,
            order: "local_date.desc,recorded_at.desc",
            limit: "120",
          },
        }),
        pgRest<Array<Record<string, unknown>>>(config, auth, "objectives", {
          query: {
            select: "*",
            user_id: `eq.${auth.userId}`,
            archived: "eq.false",
            order: "created_at.desc",
            limit: "50",
          },
        }),
        fetchPrimaryObjectiveId(config, auth),
      ]);

      const checkins = (checkinRows ?? []).filter((r) => {
        const d = typeof r.local_date === "string" ? r.local_date.slice(0, 10) : "";
        return d >= from && d <= to;
      });
      const distinctDays = new Set(
        checkins.map((r) => (typeof r.local_date === "string" ? r.local_date.slice(0, 10) : "")).filter(Boolean),
      );
      const latest = checkins[0] ?? null;
      const todayCheckins = checkins.filter(
        (r) => typeof r.local_date === "string" && r.local_date.slice(0, 10) === to,
      );

      const moodScore = latest ? Number(latest.mood_score) : null;
      const energyScore = latest ? Number(latest.energy_score) : null;
      const riskSafety = assessRiskSafety({
        text: latest ? [latest.note, latest.mixed_episode_note].filter(Boolean).join(" ") : "",
        moodScore,
        energyScore,
        sleepScore: latest?.sleep_score != null ? Number(latest.sleep_score) : null,
        irritabilityScore: latest?.irritability_score != null ? Number(latest.irritability_score) : null,
      });

      const capacity = buildCapacityFromSignals(energyScore, riskSafety);
      const windowDays = Math.max(1, Math.round((Date.parse(`${to}T00:00:00Z`) - Date.parse(`${from}T00:00:00Z`)) / 86_400_000) + 1);
      const coverage = Math.min(1, Number((distinctDays.size / windowDays).toFixed(2)));
      const confidence = distinctDays.size >= 5 ? 0.8 : distinctDays.size >= 2 ? 0.5 : 0.2;

      let direction = "stable";
      let range = 0;
      if (todayCheckins.length >= 2) {
        const composites = todayCheckins.map(
          (r) => Number(r.mood_score) * MOOD_WEIGHT + Number(r.energy_score) * ENERGY_WEIGHT,
        );
        const newest = composites[0];
        const oldest = composites[composites.length - 1];
        range = Number((Math.max(...composites) - Math.min(...composites)).toFixed(1));
        if (newest - oldest >= 1.2) direction = "rising";
        else if (oldest - newest >= 1.2) direction = "falling";
      }

      const classified =
        moodScore !== null && energyScore !== null ? classifyStateFromScores(moodScore, energyScore) : null;

      const objectives = (objRows ?? [])
        .map((r) => mapObjectiveRow(r, primaryId))
        .filter((o) => !o.pausedAt && o.progress < 100);
      const focusObj = objectives.find((o) => o.isPrimary) ?? objectives[0] ?? null;
      const nextAction =
        focusObj?.subgoals.find((a) => !a.done && a.status !== "rejected" && a.status !== "deferred") ?? null;

      const alerts: Array<{ id: string; severity: "info" | "warning" | "critical"; title: string; detail: string; route?: string }> = [];
      if (riskSafety.route === "crisis_protocol" || riskSafety.route === "human_support") {
        alerts.push({
          id: `safety-${to}`,
          severity: "critical",
          title: "Prioridade de cuidado",
          detail: riskSafety.message,
          route: riskSafety.route,
        });
      }

      res.json({
        version: "v1",
        generatedAt: new Date().toISOString(),
        capacity,
        currentState: {
          analysisStatus: latest ? "available" : "unavailable",
          phase: classified?.phase ?? "ritmo possível",
          confidence,
          observedAt: latest?.recorded_at ?? undefined,
          moodScore,
          energyScore,
          intraday: {
            observations: todayCheckins.length,
            direction,
            range,
            oscillation: range >= 2.5 ? "high" : range >= 1.2 ? "moderate" : "low",
          },
        },
        period: {
          from,
          to,
          observedDays: distinctDays.size,
          windowDays,
          coverage,
          confidence,
        },
        alerts,
        riskSafety: {
          riskLevel: riskSafety.riskLevel,
          route: riskSafety.route,
          signals: riskSafety.signals,
        },
        ...(focusObj && nextAction && riskSafety.route !== "crisis_protocol" && riskSafety.route !== "human_support"
          ? {
              decision: {
                id: `${focusObj.id}:${nextAction.id}`,
                status: "proposed",
                title: nextAction.title,
                reason: capacity.reason,
                objectiveId: focusObj.id,
                actionId: nextAction.id,
                evidenceIds: latest ? [String(latest.id)] : [],
                requiresConfirmation: true,
              },
            }
          : {}),
      });
    } catch (error) {
      sendRouteError(res, error, "Não foi possível montar a leitura da Airia.");
    }
  });

  async function buildUnifiedUserContext(
    config: SupabasePublicConfig,
    auth: AuthUser,
    referenceDate = todayIsoDate(),
  ) {
    const from14 = isoDateDaysAgo(14);
    const [{ data: checkinRows }, { data: objRows }, { data: journalRows }, primaryId] = await Promise.all([
      pgRest<Array<Record<string, unknown>>>(config, auth, "daily_checkins", {
        query: {
          select: "id,local_date,recorded_at,checkin_slot,mood_score,energy_score,sleep_score,irritability_score,factors,note,mixed_episode_note",
          user_id: `eq.${auth.userId}`,
          local_date: `gte.${from14}`,
          order: "local_date.desc,recorded_at.desc",
          limit: "40",
        },
      }).catch(() => ({ data: [] as Array<Record<string, unknown>> })),
      pgRest<Array<Record<string, unknown>>>(config, auth, "objectives", {
        query: {
          select: "*",
          user_id: `eq.${auth.userId}`,
          archived: "eq.false",
          order: "created_at.desc",
          limit: "25",
        },
      }).catch(() => ({ data: [] as Array<Record<string, unknown>> })),
      pgRest<Array<Record<string, unknown>>>(config, auth, "journal_messages", {
        query: {
          select: "content,created_at",
          user_id: `eq.${auth.userId}`,
          role: "eq.user",
          order: "created_at.desc",
          limit: "8",
        },
      }).catch(() => ({ data: [] as Array<Record<string, unknown>> })),
      fetchPrimaryObjectiveId(config, auth).catch(() => null),
    ]);

    const checkins = checkinRows ?? [];
    const latest = checkins[0] ?? null;
    const todayCheckins = checkins.filter(
      (r) => typeof r.local_date === "string" && r.local_date.slice(0, 10) === referenceDate,
    );
    const last7 = checkins.slice(0, 14);
    const avg = (nums: number[]) =>
      nums.length > 0 ? Number((nums.reduce((a, b) => a + b, 0) / nums.length).toFixed(1)) : null;
    const avgMood7d = avg(last7.map((r) => Number(r.mood_score)).filter(Number.isFinite));
    const avgEnergy7d = avg(last7.map((r) => Number(r.energy_score)).filter(Number.isFinite));

    let intradayDirection: "rising" | "falling" | "stable" = "stable";
    let intradayRange = 0;
    if (todayCheckins.length >= 2) {
      const scores = todayCheckins.map((r) => Number(r.mood_score) * MOOD_WEIGHT + Number(r.energy_score) * ENERGY_WEIGHT);
      intradayRange = Number((Math.max(...scores) - Math.min(...scores)).toFixed(1));
      if (scores[0] - scores[scores.length - 1] >= 1.2) intradayDirection = "rising";
      else if (scores[scores.length - 1] - scores[0] >= 1.2) intradayDirection = "falling";
    }

    const mappedObjectives = (objRows ?? []).map((row) => mapObjectiveRow(row, primaryId));
    const activeObjectives = mappedObjectives.filter((o) => !o.pausedAt && o.progress < 100);
    const existingActiveTitles = activeObjectives.map((o) => o.title);

    const openStepCandidates: Array<{
      objectiveId: string;
      objectiveTitle: string;
      isPrimary: boolean;
      actionId: string;
      title: string;
      effortSize: string;
      estimatedMinutes: number;
      isChoice: boolean;
    }> = [];

    for (const obj of activeObjectives) {
      const openSubs = obj.subgoals.filter(
        (s) => !s.done && s.status !== "rejected" && s.status !== "deferred",
      );
      const parentsWithOpen = new Set(
        openSubs.filter((s) => s.parentId).map((s) => String(s.parentId)),
      );
      const leaves = openSubs.filter((s) => !parentsWithOpen.has(String(s.id)));
      const pool = leaves.length > 0 ? leaves : openSubs;
      for (const sub of pool.slice(0, 4)) {
        const subRec = sub as Record<string, unknown>;
        const opts = Array.isArray(subRec.options) ? subRec.options : [];
        const isChoice = opts.length >= 2 && !subRec.chosenOption;
        openStepCandidates.push({
          objectiveId: String(obj.id),
          objectiveTitle: obj.title,
          isPrimary: Boolean(obj.isPrimary),
          actionId: String(sub.id),
          title: sub.title,
          effortSize: sub.effortSize ?? "small",
          estimatedMinutes: effortMinutesServer(sub.effortSize),
          isChoice,
        });
      }
    }

    const recentJournalSnippets = (journalRows ?? [])
      .map((r) => ({
        date: typeof r.created_at === "string" ? r.created_at.slice(0, 10) : "",
        text: typeof r.content === "string" ? r.content.trim().slice(0, 260) : "",
      }))
      .filter((item) => item.text.length >= 8);

    const checkinsSummary = checkins
      .slice(0, 7)
      .map((c) => {
        const d = String(c.local_date ?? "").slice(0, 10);
        const slot = c.checkin_slot ? ` (${String(c.checkin_slot)})` : "";
        const note = typeof c.note === "string" && c.note.trim() ? ` — "${c.note.trim().slice(0, 100)}"` : "";
        return `${d}${slot}: humor ${c.mood_score}/10, energia ${c.energy_score}/10${note}`;
      })
      .join("\n");

    const goalsSummary = activeObjectives
      .slice(0, 10)
      .map((o) => {
        const open = o.subgoals
          .filter((s) => !s.done && s.status !== "rejected" && s.status !== "deferred")
          .slice(0, 3)
          .map((s) => `[actionId=${s.id}] ${s.title} (${effortMinutesServer(s.effortSize)}m)`);
        return `- [objectiveId=${o.id}] ${o.title} (${o.progress}%): ${open.join(" | ") || "sem passos abertos"}`;
      })
      .join("\n");

    const journalSummary = recentJournalSnippets
      .slice(0, 5)
      .map((j) => `- ${j.date}: "${j.text}"`)
      .join("\n");

    return {
      latest,
      checkins,
      todayCheckins,
      avgMood7d,
      avgEnergy7d,
      intradayDirection,
      intradayRange,
      activeObjectives,
      existingActiveTitles,
      openStepCandidates,
      recentJournalSnippets,
      checkinsSummary,
      goalsSummary,
      journalSummary,
    };
  }

  function rankStepCandidatesForEnergy(
    candidates: Awaited<ReturnType<typeof buildUnifiedUserContext>>["openStepCandidates"],
    energyScore: number | null,
    moodScore: number | null,
  ) {
    const e = energyScore ?? moodScore ?? 6;
    const lowMood = moodScore !== null && moodScore <= 4;
    return [...candidates].sort((a, b) => {
      const scoreOf = (item: typeof a) => {
        let s = item.isPrimary ? 10 : 0;
        if (e <= 4 || lowMood) {
          if (item.isChoice) s += 45;
          else if (item.estimatedMinutes <= 25) s += 38;
          else if (item.estimatedMinutes <= 60) s += 15;
          else s -= 20;
        } else if (e >= 7) {
          if (item.estimatedMinutes >= 60) s += 40;
          else if (item.isChoice) s += 26;
          else s += 20;
        } else {
          if (item.isChoice) s += 32;
          else if (item.estimatedMinutes <= 60) s += 30;
          else s += 5;
        }
        return s;
      };
      return scoreOf(b) - scoreOf(a);
    });
  }

  router.post("/checkin/guidance", async (req: Request, res: Response) => {
    const ctx = await requireAuth(req, res);
    if (!ctx) return;
    const { config, auth } = ctx;

    const parsed = CheckinGuidanceSchema.safeParse(req.body ?? {});
    if (!parsed.success) {
      res.status(400).json({ error: "Dados inválidos para leitura do check-in." });
      return;
    }

    const input = parsed.data;
    const localDate = input.localDate ?? todayIsoDate();
    const hour = typeof input.hour === "number" ? input.hour : new Date().getHours();
    const period = resolveDayPeriodServer(hour, input.slot);
    const isEnglish = (input.locale ?? "pt-BR").toLowerCase().startsWith("en");
    const periodLabel =
      period === "morning"
        ? isEnglish
          ? "Start of day"
          : "Começo do dia"
        : period === "afternoon"
          ? isEnglish
            ? "Midday check"
            : "Virada da tarde"
          : isEnglish
            ? "End of day"
            : "Fechamento do dia";

    try {
      const unified = await buildUnifiedUserContext(config, auth, localDate);
      const moodScore =
        typeof input.mood === "number"
          ? input.mood
          : unified.latest?.mood_score != null
            ? Number(unified.latest.mood_score)
            : null;
      const energyScore =
        typeof input.energy === "number"
          ? input.energy
          : unified.latest?.energy_score != null
            ? Number(unified.latest.energy_score)
            : null;
      const noteText =
        input.note ??
        (unified.latest
          ? [unified.latest.note, unified.latest.mixed_episode_note].filter(Boolean).join(" ")
          : "");

      const riskSafety = assessRiskSafety({
        text: noteText,
        moodScore,
        energyScore,
        sleepScore: unified.latest?.sleep_score != null ? Number(unified.latest.sleep_score) : null,
        irritabilityScore:
          unified.latest?.irritability_score != null ? Number(unified.latest.irritability_score) : null,
      });

      const inZone = moodScore !== null && energyScore !== null && moodScore >= 7 && energyScore >= 7;

      if (riskSafety.route === "crisis_protocol" || riskSafety.route === "human_support") {
        res.json({
          period,
          periodLabel,
          headline: isEnglish ? "Take care of yourself first" : "Agora a prioridade é cuidado",
          diagnosis: riskSafety.message,
          positiveZone: {
            target: 7,
            inZone: false,
            moodScore,
            energyScore,
            note: isEnglish
              ? "Pause tasks and lean on human support today."
              : "Deixe tarefas de lado e priorize apoio humano hoje.",
          },
          objectiveStep: null,
          freshAction: null,
          alternatives: [],
          safetySuppressed: true,
        });
        return;
      }

      const rankedSteps = rankStepCandidatesForEnergy(unified.openStepCandidates, energyScore, moodScore);
      const topStep = rankedSteps[0] ?? null;
      const alternatives = rankedSteps.slice(1, 5).map((item) => ({
        objectiveId: item.objectiveId,
        objectiveTitle: item.objectiveTitle,
        actionId: item.actionId,
        title: item.title,
        estimatedMinutes: item.estimatedMinutes,
      }));

      const ai = deps.getGeminiClient();
      if (!ai) {
        res.status(503).json({
          error: "Configure GEMINI_API_KEY em Settings > Secrets para gerar o diagnóstico do dia.",
        });
        return;
      }

      const promptLines = [
        isEnglish
          ? "Generate a concise, grounded daily check-in diagnosis and one fresh presence/energy action."
          : "Gere um diagnóstico diário direto, acolhedor e ancorado nos dados reais, mais UMA ação nova de presença/energia.",
        `Período do dia: ${periodLabel} (${period}, ${hour}h).`,
        period === "morning"
          ? "Foco do diagnóstico: abertura do dia, comparando com a média recente e indicando o ritmo mais inteligente para começar."
          : period === "afternoon"
            ? "Foco do diagnóstico: recalibragem no meio do dia, observando se o estado subiu, manteve ou caiu em relação à manhã."
            : "Foco do diagnóstico: fechamento do dia, reconhecendo a oscilação/esforço de hoje e convidando a desacelerar com calma (sem cobrar tarefas pesadas à noite).",
        `Humor agora: ${moodScore ?? "não informado"}/10 | Energia agora: ${energyScore ?? "não informada"}/10.`,
        `Referência de estabilidade positiva: humor >= 7 e energia >= 7 (${inZone ? "ESTÁ na zona positiva 7+" : "ABAIXO da zona positiva 7+ — ajudar a elevar suavemente, sem culpa"}).`,
        unified.avgMood7d !== null || unified.avgEnergy7d !== null
          ? `Média recente (últimos registros): humor ${unified.avgMood7d ?? "-"}/10, energia ${unified.avgEnergy7d ?? "-"}/10. Registros hoje: ${unified.todayCheckins.length} (tendência intradia: ${unified.intradayDirection}, amplitude: ${unified.intradayRange}).`
          : "Poucos check-ins anteriores ainda.",
        input.cyclePhase ? `Fase do ciclo menstrual: ${input.cyclePhase}.` : "",
        noteText ? `Nota do check-in atual: "${noteText.slice(0, 300)}"` : "",
        unified.journalSummary ? `Trechos recentes do Diário:\n${unified.journalSummary}` : "Diário recente: sem registros.",
        topStep
          ? `Melhor passo já salvo em Objetivos para agora: "${topStep.title}" (no objetivo "${topStep.objectiveTitle}", ~${topStep.estimatedMinutes} min).`
          : "Nenhum passo aberto salvo em Objetivos no momento.",
        "",
        "Regras obrigatórias:",
        "- Nunca mencione Planner, Hábitos, Pomodoro ou Agenda.",
        "- Não explique 'o que o app faz'; fale diretamente sobre o momento real da pessoa.",
        "- headline: 4 a 8 palavras, frase natural (sem CAIXA ALTA).",
        "- diagnosis: 2 a 3 frases curtas e reais conectando humor, energia, período do dia, padrão recente e (se relevante) o que apareceu no Diário.",
        "- positiveZoneNote: 1 frase curta e gentil em relação à faixa positiva 7+.",
        "- objectiveStepReason: 1 frase curta explicando por que o passo salvo cabe (ou como deixá-lo leve) agora.",
        "- freshAction: UMA ação NOVA, concreta e imediata (3 a 20 min) para melhorar humor/energia rumo a 7+, entrar no estado presente/flow (se já 7+), ou desacelerar à noite. Exemplos concretos: tomar água e 3 min de luz natural, respiração 4-6 com ombros soltos, caminhada curta sem celular, organizar um ponto pequeno da mesa, anotar uma única intenção para as próximas 2 horas. Se tiver algo concreto no Diário, personalize a partir dele.",
      ].filter(Boolean);

      const geminiRes = await deps.withRetry(() =>
        ai.models.generateContent({
          model: deps.getGeminiModel(),
          contents: promptLines.join("\n"),
          config: {
            systemInstruction: [
              deps.safetyConstitution,
              isEnglish ? "Respond strictly in natural English JSON." : "Responda estritamente em JSON válido em português do Brasil natural.",
            ].join("\n\n"),
            thinkingConfig: { thinkingLevel: ThinkingLevel.LOW },
            responseMimeType: "application/json",
            responseSchema: {
              type: Type.OBJECT,
              properties: {
                headline: { type: Type.STRING },
                diagnosis: { type: Type.STRING },
                positiveZoneNote: { type: Type.STRING },
                objectiveStepReason: { type: Type.STRING },
                freshAction: {
                  type: Type.OBJECT,
                  properties: {
                    title: { type: Type.STRING },
                    why: { type: Type.STRING },
                    estimatedMinutes: { type: Type.INTEGER },
                    focusTag: {
                      type: Type.STRING,
                      enum: ["presenca", "energia", "humor", "flow", "desacelerar"],
                    },
                    canSaveAsObjective: { type: Type.BOOLEAN },
                  },
                  required: ["title", "why", "estimatedMinutes", "focusTag", "canSaveAsObjective"],
                },
              },
              required: ["headline", "diagnosis", "positiveZoneNote", "objectiveStepReason", "freshAction"],
            },
          },
        }),
      );

      const out = parseJsonSafe<{
        headline?: string;
        diagnosis?: string;
        positiveZoneNote?: string;
        objectiveStepReason?: string;
        freshAction?: {
          title?: string;
          why?: string;
          estimatedMinutes?: number;
          focusTag?: "presenca" | "energia" | "humor" | "flow" | "desacelerar";
          canSaveAsObjective?: boolean;
        };
      }>(geminiRes.text);

      if (!out?.headline || !out?.diagnosis || !out?.freshAction?.title) {
        res.status(502).json({ error: "Não foi possível montar o diagnóstico agora. Tente novamente." });
        return;
      }

      res.json({
        period,
        periodLabel,
        headline: out.headline.trim().slice(0, 120),
        diagnosis: out.diagnosis.trim().slice(0, 600),
        positiveZone: {
          target: 7,
          inZone,
          moodScore,
          energyScore,
          note: (out.positiveZoneNote ?? "").trim().slice(0, 180),
        },
        objectiveStep: topStep
          ? {
              objectiveId: topStep.objectiveId,
              objectiveTitle: topStep.objectiveTitle,
              actionId: topStep.actionId,
              title: topStep.title,
              estimatedMinutes: topStep.estimatedMinutes,
              reason: (out.objectiveStepReason ?? "").trim().slice(0, 220),
            }
          : null,
        freshAction: {
          title: out.freshAction.title.trim().slice(0, 140),
          why: (out.freshAction.why ?? "").trim().slice(0, 240),
          estimatedMinutes: Math.max(2, Math.min(60, Math.round(Number(out.freshAction.estimatedMinutes) || 10))),
          focusTag: out.freshAction.focusTag ?? (period === "evening" ? "desacelerar" : inZone ? "flow" : "energia"),
          canSaveAsObjective: Boolean(out.freshAction.canSaveAsObjective),
        },
        alternatives,
        safetySuppressed: false,
        source: "gemini",
      });
    } catch (error) {
      sendRouteError(res, error, "Não foi possível gerar o diagnóstico do check-in agora.");
    }
  });

  router.post("/airia/decisions/:id/feedback", async (req: Request, res: Response) => {
    const ctx = await requireAuth(req, res);
    if (!ctx) return;
    const { config, auth } = ctx;

    const id = String(req.params.id ?? "").slice(0, 120);
    const body = asRecord(req.body) ?? {};
    const status = typeof body.status === "string" ? body.status.slice(0, 40) : "accepted";

    try {
      await ensureProfile(config, auth);
      if (isValidUuid(id)) {
        await pgRest(config, auth, "airia_decisions", {
          method: "PATCH",
          query: { id: `eq.${id}`, user_id: `eq.${auth.userId}` },
          prefer: ["return=minimal"],
          body: { status, feedback: body, resolved_at: new Date().toISOString() },
        }).catch(() => undefined);
      }
      await pgRestWriteResilient(
        config,
        auth,
        "event_logs",
        {
          user_id: auth.userId,
          event_name: "airia_decision_feedback",
          surface: typeof body.surface === "string" ? body.surface.slice(0, 60) : "home",
          properties: { decisionId: id, status },
        },
        { method: "POST", prefer: ["return=minimal"] },
      ).catch(() => undefined);
      res.json({ ok: true, id, status });
    } catch (error) {
      sendRouteError(res, error, "Não foi possível registrar seu retorno.");
    }
  });

  router.get("/progress", async (req: Request, res: Response) => {
    const ctx = await requireAuth(req, res);
    if (!ctx) return;
    const { config, auth } = ctx;

    try {
      const [{ data: checkins }, { data: objectives }, { data: actionEvents }] = await Promise.all([
        pgRest<Array<{ local_date?: string }>>(config, auth, "daily_checkins", {
          query: {
            select: "local_date",
            user_id: `eq.${auth.userId}`,
            order: "local_date.desc",
            limit: "365",
          },
        }),
        pgRest<Array<{ progress?: number; subgoals?: unknown }>>(config, auth, "objectives", {
          query: {
            select: "progress,subgoals",
            user_id: `eq.${auth.userId}`,
            archived: "eq.false",
            limit: "200",
          },
        }),
        pgRest<Array<{ properties?: Record<string, unknown>; created_at?: string }>>(config, auth, "event_logs", {
          query: {
            select: "properties,created_at",
            user_id: `eq.${auth.userId}`,
            event_name: "eq.goal_action_completed",
            order: "created_at.desc",
            limit: "365",
          },
        }).catch(() => ({ data: [] as Array<{ properties?: Record<string, unknown>; created_at?: string }> })),
      ]);

      const checkinDates = (checkins ?? [])
        .map((r) => (typeof r.local_date === "string" ? r.local_date.slice(0, 10) : ""))
        .filter(Boolean);
      const streak = computeStreak(checkinDates);

      let actionsCompleted = 0;
      let goalsCompleted = 0;
      for (const obj of objectives ?? []) {
        const subs = normalizeSubgoals(obj.subgoals);
        actionsCompleted += subs.filter((s) => s.done).length;
        if (computeObjectiveProgress(subs, obj.progress ?? 0) === 100 && subs.length > 0) {
          goalsCompleted += 1;
        }
      }

      const actionDates = (actionEvents ?? [])
        .map((e) => {
          const ld = e.properties?.localDate;
          if (typeof ld === "string" && DATE_RE.test(ld)) return ld;
          return typeof e.created_at === "string" ? e.created_at.slice(0, 10) : "";
        })
        .filter(Boolean);
      const actionStreak = computeStreak(actionDates);

      const xp = checkinDates.length * 10 + actionsCompleted * 15 + goalsCompleted * 50;
      const xpPerLevel = 120;
      const level = Math.floor(xp / xpPerLevel) + 1;
      const xpIntoLevel = xp % xpPerLevel;

      res.json({
        xp,
        level,
        xpIntoLevel,
        xpForNextLevel: xpPerLevel,
        streak,
        streakMessage: streak.current >= 2 ? `${streak.current} dias de registro seguidos.` : null,
        counters: {
          actionsCompleted,
          goalsCompleted,
          actionStreak,
        },
      });
    } catch (error) {
      sendRouteError(res, error, "Não foi possível carregar seu progresso.");
    }
  });

  router.get("/jornada", async (req: Request, res: Response) => {
    const ctx = await requireAuth(req, res);
    if (!ctx) return;
    const { config, auth } = ctx;

    try {
      const { data } = await pgRest<Array<{ properties?: Record<string, unknown> }>>(
        config,
        auth,
        "event_logs",
        {
          query: {
            select: "properties",
            user_id: `eq.${auth.userId}`,
            event_name: "eq.jornada_step_completed",
            limit: "100",
          },
        },
      ).catch(() => ({ data: [] as Array<{ properties?: Record<string, unknown> }> }));

      const completedSet = new Set<number>();
      for (const row of data ?? []) {
        const step = Number(row.properties?.step);
        if (Number.isInteger(step) && step >= 1 && step <= JORNADA_STEPS.length) {
          completedSet.add(step);
        }
      }
      const completed = Array.from(completedSet).sort((a, b) => a - b);
      const currentStep =
        JORNADA_STEPS.find((s) => !completedSet.has(s.n))?.n ?? JORNADA_STEPS.length;

      // Map retired planner/habits feature targets to goals per Airia active core.
      const steps = JORNADA_STEPS.map((step) => ({
        ...step,
        feature: step.feature === "planner" || step.feature === "habits" ? "goals" : step.feature,
      }));

      res.json({ steps, currentStep, completed });
    } catch (error) {
      sendRouteError(res, error, "Não foi possível carregar a Jornada.");
    }
  });

  router.post("/jornada/:n/complete", async (req: Request, res: Response) => {
    const ctx = await requireAuth(req, res);
    if (!ctx) return;
    const { config, auth } = ctx;

    const step = Number(req.params.n);
    if (!Number.isInteger(step) || step < 1 || step > JORNADA_STEPS.length) {
      res.status(400).json({ error: "Passo da jornada inválido." });
      return;
    }

    try {
      await ensureProfile(config, auth);
      await pgRestWriteResilient(
        config,
        auth,
        "event_logs",
        {
          user_id: auth.userId,
          event_name: "jornada_step_completed",
          surface: "jornada",
          properties: { step },
        },
        { method: "POST", prefer: ["return=minimal"] },
      );

      const { data } = await pgRest<Array<{ properties?: Record<string, unknown> }>>(
        config,
        auth,
        "event_logs",
        {
          query: {
            select: "properties",
            user_id: `eq.${auth.userId}`,
            event_name: "eq.jornada_step_completed",
            limit: "100",
          },
        },
      );
      const completedSet = new Set<number>([step]);
      for (const row of data ?? []) {
        const s = Number(row.properties?.step);
        if (Number.isInteger(s) && s >= 1 && s <= JORNADA_STEPS.length) completedSet.add(s);
      }
      const completed = Array.from(completedSet).sort((a, b) => a - b);
      const currentStep =
        JORNADA_STEPS.find((s) => !completedSet.has(s.n))?.n ?? JORNADA_STEPS.length;

      res.json({ currentStep, completed });
    } catch (error) {
      sendRouteError(res, error, "Não foi possível registrar o passo da Jornada.");
    }
  });

  // ─── Padrões (Weekly Insights) & Contexto (Knowledge Graph) ───────────────

  router.get("/insights/weekly", async (req: Request, res: Response) => {
    const ctx = await requireAuth(req, res);
    if (!ctx) return;
    const { config, auth } = ctx;

    const weekStart =
      typeof req.query.weekStart === "string" && DATE_RE.test(req.query.weekStart)
        ? req.query.weekStart
        : isoDateDaysAgo(6);

    try {
      const { data } = await pgRest<Array<Record<string, unknown>>>(config, auth, "weekly_insights", {
        query: {
          select: "id,week_start,avg_mood,avg_energy,checkin_count,insights,updated_at",
          user_id: `eq.${auth.userId}`,
          week_start: `eq.${weekStart}`,
          limit: "1",
        },
      });
      const cached = data?.[0];
      const cachedInsights = asRecord(cached?.insights);
      if (cached && cachedInsights && typeof cachedInsights.aiAnalysis === "string") {
        res.json({
          id: cached.id,
          weekStart: typeof cached.week_start === "string" ? cached.week_start.slice(0, 10) : weekStart,
          avgMood: cached.avg_mood ?? null,
          avgEnergy: cached.avg_energy ?? null,
          checkinCount: cached.checkin_count ?? 0,
          insights: cachedInsights,
          aiAnalysis: cachedInsights.aiAnalysis,
          recommendations: Array.isArray(cachedInsights.recommendations) ? cachedInsights.recommendations : [],
        });
        return;
      }

      const ai = deps.getGeminiClient();
      if (!ai) {
        res.status(503).json({
          error: "GEMINI_API_KEY não configurada no servidor.",
          message: "Configure GEMINI_API_KEY em Settings > Secrets para gerar a leitura semanal.",
        });
        return;
      }

      const { data: checkins } = await pgRest<Array<Record<string, unknown>>>(config, auth, "daily_checkins", {
        query: {
          select: "local_date,mood_score,energy_score,factors,emotions",
          user_id: `eq.${auth.userId}`,
          local_date: `gte.${weekStart}`,
          order: "local_date.asc",
          limit: "100",
        },
      });
      const rows = checkins ?? [];
      const distinctDays = new Set(rows.map((r) => String(r.local_date ?? "").slice(0, 10)).filter(Boolean)).size;
      const avgMood = rows.length ? rows.reduce((acc, r) => acc + Number(r.mood_score), 0) / rows.length : null;
      const avgEnergy = rows.length ? rows.reduce((acc, r) => acc + Number(r.energy_score), 0) / rows.length : null;

      const geminiRes = await deps.withRetry(() =>
        ai.models.generateContent({
          model: deps.getGeminiModel(),
          contents: [
            `Resumo semanal a partir de ${weekStart}.`,
            `Check-ins: ${rows.length} em ${distinctDays} dias distintos.`,
            `Humor médio: ${avgMood?.toFixed(1) ?? "sem dado"} | Energia média: ${avgEnergy?.toFixed(1) ?? "sem dado"}.`,
            rows.length < 3 || distinctDays < 2
              ? "Base ainda insuficiente para concluir padrão: diga isso com clareza."
              : `Amostras: ${JSON.stringify(rows.slice(-20))}`,
            "Use escore composto 60% humor / 40% energia. Associação nunca prova causa.",
          ].join("\n"),
          config: {
            systemInstruction: deps.safetyConstitution,
            thinkingConfig: { thinkingLevel: ThinkingLevel.LOW },
            responseMimeType: "application/json",
            responseSchema: {
              type: Type.OBJECT,
              required: ["aiAnalysis", "highlights", "weeklyQuestion", "recommendations"],
              properties: {
                aiAnalysis: { type: Type.STRING },
                highlights: { type: Type.ARRAY, items: { type: Type.STRING } },
                weeklyQuestion: { type: Type.STRING },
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

      const generated = parseJsonSafe<Record<string, unknown>>(geminiRes.text);
      if (!generated) {
        res.status(502).json({ error: "Não foi possível gerar a leitura semanal agora. Tente novamente." });
        return;
      }
      await ensureProfile(config, auth);
      await pgRestWriteResilient(
        config,
        auth,
        "weekly_insights",
        {
          user_id: auth.userId,
          week_start: weekStart,
          avg_mood: avgMood !== null ? Number(avgMood.toFixed(2)) : null,
          avg_energy: avgEnergy !== null ? Number(avgEnergy.toFixed(2)) : null,
          checkin_count: rows.length,
          insights: generated,
        },
        {
          method: "POST",
          query: { on_conflict: "user_id,week_start" },
          prefer: ["resolution=merge-duplicates", "return=minimal"],
        },
      ).catch(() => undefined);

      res.json({
        weekStart,
        avgMood,
        avgEnergy,
        checkinCount: rows.length,
        insights: generated,
        aiAnalysis: generated.aiAnalysis,
        recommendations: Array.isArray(generated.recommendations) ? generated.recommendations : [],
      });
    } catch (error) {
      sendRouteError(res, error, "Não foi possível carregar sua leitura semanal.");
    }
  });

  router.get("/me/knowledge-graph/status", async (req: Request, res: Response) => {
    const ctx = await requireAuth(req, res);
    if (!ctx) return;
    const { config, auth } = ctx;

    try {
      const [
        journalMessagesTotal,
        journalSessionsTotal,
        checkinsWithNoteTotal,
        entitiesInGraph,
        factsInGraph,
        patternsInGraph,
        openDecisionsInGraph,
      ] = await Promise.all([
        pgRestCount(config, auth, "journal_messages"),
        pgRestCount(config, auth, "journal_sessions"),
        pgRestCount(config, auth, "daily_checkins", { note: "not.is.null" }),
        pgRestCount(config, auth, "user_entities"),
        pgRestCount(config, auth, "user_facts"),
        pgRestCount(config, auth, "user_patterns"),
        pgRestCount(config, auth, "user_open_decisions", { resolved_at: "is.null" }),
      ]);

      res.json({
        journalMessagesTotal,
        journalSessionsTotal,
        checkinsWithNoteTotal,
        entitiesInGraph,
        factsInGraph,
        patternsInGraph,
        openDecisionsInGraph,
        lastBackfillAt: null,
      });
    } catch (error) {
      sendRouteError(res, error, "Não foi possível carregar o status do contexto.");
    }
  });

  router.get("/me/knowledge-graph", async (req: Request, res: Response) => {
    const ctx = await requireAuth(req, res);
    if (!ctx) return;
    const { config, auth } = ctx;

    const safeSelect = async (table: string, query: Record<string, string>) => {
      try {
        const r = await pgRest<Array<Record<string, unknown>>>(config, auth, table, { query });
        return r.data ?? [];
      } catch (error) {
        if (error instanceof PostgrestError && (error.code === "42P01" || error.code === "PGRST205" || error.status === 404)) {
          return [];
        }
        throw error;
      }
    };

    try {
      const [entitiesRaw, factsRaw, patternsRaw, decisionsRaw] = await Promise.all([
        safeSelect("user_entities", {
          select: "id,canonical_name,aliases,type,status,first_mention_at,last_mention_at",
          user_id: `eq.${auth.userId}`,
          order: "last_mention_at.desc",
          limit: "100",
        }),
        safeSelect("user_facts", {
          select: "id,entity_id,statement,source,occurred_at,confidence",
          user_id: `eq.${auth.userId}`,
          order: "occurred_at.desc",
          limit: "150",
        }),
        safeSelect("user_patterns", {
          select: "id,pattern,strength,last_confirmed_at",
          user_id: `eq.${auth.userId}`,
          order: "strength.desc",
          limit: "100",
        }),
        safeSelect("user_open_decisions", {
          select: "id,question,context,raised_at,resolved_at,resolution",
          user_id: `eq.${auth.userId}`,
          order: "raised_at.desc",
          limit: "100",
        }),
      ]);

      const entityNameById = new Map<string, string>();
      const entities = entitiesRaw.map((e) => {
        const id = String(e.id);
        const canonicalName = String(e.canonical_name ?? "");
        entityNameById.set(id, canonicalName);
        return {
          id,
          canonicalName,
          aliases: Array.isArray(e.aliases) ? e.aliases : [],
          type: String(e.type ?? "context"),
          status: typeof e.status === "string" ? e.status : null,
          firstMentionAt: String(e.first_mention_at ?? ""),
          lastMentionAt: String(e.last_mention_at ?? ""),
        };
      });

      const facts = factsRaw.map((f) => {
        const eName = typeof f.entity_id === "string" ? entityNameById.get(f.entity_id) : undefined;
        return {
          id: String(f.id),
          statement: String(f.statement ?? ""),
          source: String(f.source ?? "journal"),
          occurredAt: String(f.occurred_at ?? ""),
          confidence: Number(f.confidence ?? 0.8),
          entity: eName ? { canonicalName: eName } : null,
        };
      });

      const patterns = patternsRaw.map((p) => ({
        id: String(p.id),
        pattern: String(p.pattern ?? ""),
        strength: Number(p.strength ?? 0.5),
        lastConfirmedAt: String(p.last_confirmed_at ?? ""),
      }));

      const decisions = decisionsRaw.map((d) => ({
        id: String(d.id),
        question: String(d.question ?? ""),
        context: typeof d.context === "string" ? d.context : null,
        raisedAt: String(d.raised_at ?? ""),
        resolvedAt: typeof d.resolved_at === "string" ? d.resolved_at : null,
        resolution: typeof d.resolution === "string" ? d.resolution : null,
      }));

      res.json({ entities, facts, patterns, decisions });
    } catch (error) {
      sendRouteError(res, error, "Não foi possível carregar seu grafo de contexto.");
    }
  });

  const kgDeleteMap: Record<string, string> = {
    entity: "user_entities",
    fact: "user_facts",
    pattern: "user_patterns",
  };

  router.delete("/me/knowledge-graph/:kind/:id", async (req: Request, res: Response) => {
    const ctx = await requireAuth(req, res);
    if (!ctx) return;
    const { config, auth } = ctx;

    const kind = String(req.params.kind ?? "");
    const table = kgDeleteMap[kind];
    const id = String(req.params.id ?? "");
    if (!table || !isValidUuid(id)) {
      res.status(400).json({ error: "Identificador inválido." });
      return;
    }

    try {
      await pgRest(config, auth, table, {
        method: "DELETE",
        query: { id: `eq.${id}`, user_id: `eq.${auth.userId}` },
        prefer: ["return=minimal"],
      });
      res.status(204).end();
    } catch (error) {
      sendRouteError(res, error, "Não foi possível apagar o item do contexto.");
    }
  });

  router.post("/me/knowledge-graph/decision/:id/resolve", async (req: Request, res: Response) => {
    const ctx = await requireAuth(req, res);
    if (!ctx) return;
    const { config, auth } = ctx;

    const id = String(req.params.id ?? "");
    if (!isValidUuid(id)) {
      res.status(400).json({ error: "Identificador de decisão inválido." });
      return;
    }

    const resolutionRaw = asRecord(req.body)?.resolution;
    const resolution = typeof resolutionRaw === "string" ? resolutionRaw.trim().slice(0, 1000) || null : null;

    try {
      await pgRest(config, auth, "user_open_decisions", {
        method: "PATCH",
        query: { id: `eq.${id}`, user_id: `eq.${auth.userId}` },
        prefer: ["return=minimal"],
        body: {
          resolved_at: new Date().toISOString(),
          resolution,
        },
      });
      res.json({ ok: true, id, resolution });
    } catch (error) {
      sendRouteError(res, error, "Não foi possível resolver a decisão.");
    }
  });

  // ─── Diário (/journal) ────────────────────────────────────────────────────

  router.get("/journal/sessions", async (req: Request, res: Response) => {
    const ctx = await requireAuth(req, res);
    if (!ctx) return;
    const { config, auth } = ctx;

    const rawLimit = Number(req.query.limit ?? 50);
    const limit = Number.isFinite(rawLimit) ? Math.min(Math.max(Math.ceil(rawLimit), 1), 100) : 50;

    try {
      const { data } = await pgRest<Array<Record<string, unknown>>>(config, auth, "journal_sessions", {
        query: {
          select: "id,local_date,status,summary,emotions,themes,started_at,finalized_at",
          user_id: `eq.${auth.userId}`,
          order: "started_at.desc",
          limit: String(limit),
        },
      });
      res.json(
        (data ?? []).map((row) => ({
          id: String(row.id),
          localDate: typeof row.local_date === "string" ? row.local_date.slice(0, 10) : "",
          status: String(row.status ?? "active"),
          summary: typeof row.summary === "string" ? row.summary : null,
          emotions: Array.isArray(row.emotions) ? row.emotions : [],
          themes: Array.isArray(row.themes) ? row.themes : [],
          startedAt: String(row.started_at ?? ""),
          finalizedAt: typeof row.finalized_at === "string" ? row.finalized_at : null,
        })),
      );
    } catch (error) {
      sendRouteError(res, error, "Não foi possível carregar suas sessões do diário.");
    }
  });

  router.post("/journal/start", async (req: Request, res: Response) => {
    const ctx = await requireAuth(req, res);
    if (!ctx) return;
    const { config, auth } = ctx;

    const localDate =
      typeof asRecord(req.body)?.localDate === "string" && DATE_RE.test(String(asRecord(req.body)?.localDate))
        ? String(asRecord(req.body)?.localDate)
        : todayIsoDate();

    try {
      await ensureProfile(config, auth);
      const { data: activeRows } = await pgRest<Array<Record<string, unknown>>>(config, auth, "journal_sessions", {
        query: {
          select: "id,local_date,status",
          user_id: `eq.${auth.userId}`,
          local_date: `eq.${localDate}`,
          status: "eq.active",
          order: "started_at.desc",
          limit: "1",
        },
      });

      const existing = activeRows?.[0];
      if (existing) {
        const sessionId = String(existing.id);
        const { data: msgRows } = await pgRest<Array<Record<string, unknown>>>(config, auth, "journal_messages", {
          query: {
            select: "id,role,content,order_index",
            session_id: `eq.${sessionId}`,
            user_id: `eq.${auth.userId}`,
            order: "order_index.asc",
            limit: "200",
          },
        });
        res.json({
          sessionId,
          created: false,
          openingContext: null,
          messages: (msgRows ?? []).map((m) => ({
            id: String(m.id),
            role: m.role === "user" ? "user" : "assistant",
            content: String(m.content ?? ""),
          })),
        });
        return;
      }

      const { data: createdRows } = await pgRest<Array<Record<string, unknown>>>(config, auth, "journal_sessions", {
        method: "POST",
        prefer: ["return=representation"],
        body: {
          user_id: auth.userId,
          local_date: localDate,
          status: "active",
        },
      });
      const sessionId = String(createdRows?.[0]?.id ?? "");
      res.status(201).json({
        sessionId,
        created: true,
        openingContext: null,
        messages: [],
      });
    } catch (error) {
      sendRouteError(res, error, "Não foi possível abrir o diário.");
    }
  });

  router.post("/journal/external-message", async (req: Request, res: Response) => {
    const ctx = await requireAuth(req, res);
    if (!ctx) return;
    const { config, auth } = ctx;

    const body = asRecord(req.body);
    const message = typeof body?.message === "string" ? body.message.trim().slice(0, 4000) : "";
    const referenceDate =
      typeof body?.referenceDate === "string" && DATE_RE.test(body.referenceDate)
        ? body.referenceDate
        : todayIsoDate();
    if (!message) {
      res.status(400).json({ error: "Mensagem vazia." });
      return;
    }

    try {
      await ensureProfile(config, auth);
      const { data: activeRows } = await pgRest<Array<Record<string, unknown>>>(config, auth, "journal_sessions", {
        query: {
          select: "id",
          user_id: `eq.${auth.userId}`,
          local_date: `eq.${referenceDate}`,
          status: "eq.active",
          order: "started_at.desc",
          limit: "1",
        },
      });

      let sessionId = activeRows?.[0]?.id ? String(activeRows[0].id) : "";
      if (!sessionId) {
        const { data: created } = await pgRest<Array<Record<string, unknown>>>(config, auth, "journal_sessions", {
          method: "POST",
          prefer: ["return=representation"],
          body: { user_id: auth.userId, local_date: referenceDate, status: "active" },
        });
        sessionId = String(created?.[0]?.id ?? "");
      }

      const { data: lastMsg } = await pgRest<Array<{ order_index?: number }>>(config, auth, "journal_messages", {
        query: {
          select: "order_index",
          session_id: `eq.${sessionId}`,
          user_id: `eq.${auth.userId}`,
          order: "order_index.desc",
          limit: "1",
        },
      });
      const nextIndex = (Number(lastMsg?.[0]?.order_index) || 0) + 1;

      const rawSource = typeof body?.sourceLabel === "string" ? body.sourceLabel.trim().slice(0, 40) : "";
      const prefix = rawSource ? `[${rawSource}] ` : "[Nota do check-in] ";
      await pgRest(config, auth, "journal_messages", {
        method: "POST",
        prefer: ["return=minimal"],
        body: {
          session_id: sessionId,
          user_id: auth.userId,
          role: "user",
          content: `${prefix}${message}`,
          order_index: nextIndex,
        },
      });
      res.status(201).json({ ok: true, sessionId });
    } catch (error) {
      sendRouteError(res, error, "Não foi possível salvar a nota no diário.");
    }
  });

  router.post("/journal/message/stream", async (req: Request, res: Response) => {
    const ctx = await requireAuth(req, res);
    if (!ctx) return;
    const { config, auth } = ctx;

    const parsed = JournalMessageSchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: "Mensagem inválida." });
      return;
    }

    const { sessionId, message, moodCycleContext } = parsed.data;
    try {
      const { data: sessionRows } = await pgRest<Array<{ id?: string }>>(config, auth, "journal_sessions", {
        query: { select: "id", id: `eq.${sessionId}`, user_id: `eq.${auth.userId}`, limit: "1" },
      });
      if (!sessionRows?.[0]) {
        res.status(404).json({ error: "Sessão do diário não encontrada." });
        return;
      }

      const { data: prevMsgs } = await pgRest<Array<{ role: string; content: string; order_index: number }>>(
        config,
        auth,
        "journal_messages",
        {
          query: {
            select: "role,content,order_index",
            session_id: `eq.${sessionId}`,
            user_id: `eq.${auth.userId}`,
            order: "order_index.asc",
            limit: "40",
          },
        },
      );
      const history = prevMsgs ?? [];
      const nextIndex = history.length > 0 ? Math.max(...history.map((m) => Number(m.order_index) || 0)) + 1 : 1;

      await pgRest(config, auth, "journal_messages", {
        method: "POST",
        prefer: ["return=minimal"],
        body: {
          session_id: sessionId,
          user_id: auth.userId,
          role: "user",
          content: message,
          order_index: nextIndex,
        },
      });

      const riskSafety = assessRiskSafety({ text: message });

      res.setHeader("Content-Type", "text/event-stream; charset=utf-8");
      res.setHeader("Cache-Control", "no-cache");
      res.setHeader("Connection", "keep-alive");

      let replyText = "";
      let detectedObjectives: Array<{
        id: string;
        title: string;
        firstStep: string | null;
        kind: "everyday" | "goal";
        reason: string | null;
      }> = [];

      if (riskSafety.route === "crisis_protocol") {
        replyText =
          "Seu registro foi salvo. Percebi sinais de muito sofrimento agora — por favor, não fique sozinha com isso. Se estiver no Brasil, ligue ou escreva para o CVV (188, gratuito, 24h) ou procure alguém de confiança / atendimento de emergência.";
        res.write(`data: ${JSON.stringify({ chunk: replyText })}\n\n`);
      } else {
        const ai = deps.getGeminiClient();
        if (!ai) {
          replyText =
            "Seu registro foi salvo no seu diário. Para receber respostas inteligentes da Airia aqui, adicione a chave GEMINI_API_KEY em Settings > Secrets.";
          res.write(`data: ${JSON.stringify({ chunk: replyText })}\n\n`);
        } else {
          const unified = await buildUnifiedUserContext(config, auth).catch(() => null);
          const transcript = history
            .slice(-14)
            .map((m) => `${m.role === "user" ? "Usuária" : "Airia"}: ${m.content}`)
            .concat(`Usuária: ${message}`)
            .join("\n");
          const systemInstruction = [
            deps.safetyConstitution,
            "Superfície: Diário reflexivo da Airia. Responda de forma natural, acolhedora, curta (2 a 4 frases) e sem virar chatbot genérico. Se fizer sentido, devolva UMA pergunta gentil ou leitura de padrão. Nunca sugira Planner, Hábitos, Pomodoro ou Agenda.",
            unified?.latest
              ? `Último check-in: humor ${unified.latest.mood_score}/10, energia ${unified.latest.energy_score}/10 (${String(unified.latest.local_date).slice(0, 10)}).`
              : "",
            unified?.existingActiveTitles.length
              ? `Objetivos ativos atuais: ${unified.existingActiveTitles.slice(0, 6).join(", ")}.`
              : "",
            moodCycleContext ? `Contexto de ciclo atual: ${moodCycleContext}` : "",
          ]
            .filter(Boolean)
            .join("\n\n");

          // Extract actionable everyday tasks or goals in parallel (never on crisis/human_support).
          const shouldExtract =
            riskSafety.route !== "human_support" && message.trim().length >= 10;
          const extractionPromise = shouldExtract
            ? ai.models
                .generateContent({
                  model: deps.getGeminiModel(),
                  contents: [
                    "Analise a mensagem do diário abaixo e extraia APENAS tarefas cotidianas, pendências práticas ou objetivos que a usuária claramente quer ou precisa fazer (ex.: 'ir ao mercado', 'marcar dentista', 'voltar a treinar', 'responder e-mail da cliente', 'organizar finanças').",
                    "Se for apenas desabafo, emoção, lembrança ou algo que ela JÁ concluiu, retorne lista vazia [].",
                    "Máximo 3 itens. Títulos curtos, claros, em português (verbo no infinitivo ou frase direta, 2 a 8 palavras).",
                    unified?.existingActiveTitles.length
                      ? `NÃO repita itens já existentes em Objetivos: ${unified.existingActiveTitles.join(" | ")}`
                      : "",
                    `Mensagem: "${message.slice(0, 1500)}"`,
                  ]
                    .filter(Boolean)
                    .join("\n"),
                  config: {
                    thinkingConfig: { thinkingLevel: ThinkingLevel.LOW },
                    responseMimeType: "application/json",
                    responseSchema: {
                      type: Type.OBJECT,
                      properties: {
                        items: {
                          type: Type.ARRAY,
                          items: {
                            type: Type.OBJECT,
                            properties: {
                              title: { type: Type.STRING },
                              firstStep: { type: Type.STRING },
                              kind: { type: Type.STRING, enum: ["everyday", "goal"] },
                              reason: { type: Type.STRING },
                            },
                            required: ["title", "kind"],
                          },
                        },
                      },
                      required: ["items"],
                    },
                  },
                })
                .then((extractRes) => {
                  const parsedExtract = parseJsonSafe<{
                    items?: Array<{
                      title?: string;
                      firstStep?: string;
                      kind?: "everyday" | "goal";
                      reason?: string;
                    }>;
                  }>(extractRes.text);
                  const existing = unified?.existingActiveTitles ?? [];
                  const seenLocal: string[] = [];
                  const out: typeof detectedObjectives = [];
                  for (const item of parsedExtract?.items ?? []) {
                    const cleanTitle = (item.title ?? "").trim().replace(/\s+/g, " ").slice(0, 100);
                    if (cleanTitle.length < 3) continue;
                    if (isDuplicateObjectiveTitleServer(cleanTitle, [...existing, ...seenLocal])) continue;
                    seenLocal.push(cleanTitle);
                    out.push({
                      id: `jobj-${Date.now()}-${out.length}`,
                      title: cleanTitle,
                      firstStep: item.firstStep?.trim().slice(0, 140) || null,
                      kind: item.kind === "goal" ? "goal" : "everyday",
                      reason: item.reason?.trim().slice(0, 140) || null,
                    });
                    if (out.length >= 3) break;
                  }
                  return out;
                })
                .catch(() => [])
            : Promise.resolve([]);

          const stream = await ai.models.generateContentStream({
            model: deps.getGeminiModel(),
            contents: transcript,
            config: {
              systemInstruction,
              thinkingConfig: { thinkingLevel: ThinkingLevel.LOW },
            },
          });
          for await (const chunk of stream) {
            const text = chunk.text ?? "";
            if (text) {
              replyText += text;
              res.write(`data: ${JSON.stringify({ chunk: text })}\n\n`);
            }
          }
          if (!replyText.trim()) {
            replyText = "Guardei seu registro no diário.";
            res.write(`data: ${JSON.stringify({ chunk: replyText })}\n\n`);
          }
          detectedObjectives = await extractionPromise;
        }
      }

      const { data: savedAssistant } = await pgRest<Array<{ id?: string }>>(config, auth, "journal_messages", {
        method: "POST",
        prefer: ["return=representation"],
        body: {
          session_id: sessionId,
          user_id: auth.userId,
          role: "assistant",
          content: replyText.trim(),
          order_index: nextIndex + 1,
        },
      });

      res.write(
        `data: ${JSON.stringify({
          message: {
            id: savedAssistant?.[0]?.id ? String(savedAssistant[0].id) : undefined,
            role: "assistant",
            content: replyText.trim(),
          },
          detectedObjectives,
          riskSafety: {
            riskLevel: riskSafety.riskLevel,
            route: riskSafety.route,
            signals: riskSafety.signals,
          },
        })}\n\n`,
      );
      res.end();
    } catch (error) {
      if (!res.headersSent) {
        sendRouteError(res, error, "Não foi possível continuar o diário agora.");
      } else {
        res.write(`data: ${JSON.stringify({ error: "Falha ao concluir a resposta do diário." })}\n\n`);
        res.end();
      }
    }
  });

  router.post("/journal/finalize", async (req: Request, res: Response) => {
    const ctx = await requireAuth(req, res);
    if (!ctx) return;
    const { config, auth } = ctx;

    const sessionId = String(asRecord(req.body)?.sessionId ?? "");
    if (!isValidUuid(sessionId)) {
      res.status(400).json({ error: "Sessão inválida." });
      return;
    }

    try {
      const { data: msgs } = await pgRest<Array<{ role: string; content: string }>>(
        config,
        auth,
        "journal_messages",
        {
          query: {
            select: "role,content",
            session_id: `eq.${sessionId}`,
            user_id: `eq.${auth.userId}`,
            order: "order_index.asc",
            limit: "120",
          },
        },
      );
      const userLines = (msgs ?? []).filter((m) => m.role === "user").map((m) => m.content.trim()).filter(Boolean);

      let summaryText =
        userLines.length > 0
          ? userLines.join(" ").slice(0, 320) + (userLines.join(" ").length > 320 ? "…" : "")
          : "Sessão encerrada.";
      let emotions: string[] = [];
      let themes: string[] = [];
      let suggestions: string[] = [];

      const ai = deps.getGeminiClient();
      if (ai && userLines.length > 0) {
        try {
          const geminiRes = await deps.withRetry(() =>
            ai.models.generateContent({
              model: deps.getGeminiModel(),
              contents: `Resuma esta sessão de diário em português do Brasil sem inventar fatos:\n${userLines.join("\n")}`,
              config: {
                systemInstruction: deps.safetyConstitution,
                thinkingConfig: { thinkingLevel: ThinkingLevel.LOW },
                responseMimeType: "application/json",
                responseSchema: {
                  type: Type.OBJECT,
                  required: ["text", "emotions", "themes", "suggestions"],
                  properties: {
                    text: { type: Type.STRING },
                    emotions: { type: Type.ARRAY, items: { type: Type.STRING } },
                    themes: { type: Type.ARRAY, items: { type: Type.STRING } },
                    suggestions: { type: Type.ARRAY, items: { type: Type.STRING } },
                  },
                },
              },
            }),
          );
          const parsed = parseJsonSafe<{
            text?: string;
            emotions?: string[];
            themes?: string[];
            suggestions?: string[];
          }>(geminiRes.text) ?? {};
          if (typeof parsed.text === "string" && parsed.text.trim()) summaryText = parsed.text.trim();
          if (Array.isArray(parsed.emotions)) emotions = parsed.emotions.slice(0, 6);
          if (Array.isArray(parsed.themes)) themes = parsed.themes.slice(0, 6);
          if (Array.isArray(parsed.suggestions)) suggestions = parsed.suggestions.slice(0, 3);
        } catch {
          // Keep faithful user-text summary if Gemini fails
        }
      }

      await pgRest(config, auth, "journal_sessions", {
        method: "PATCH",
        query: { id: `eq.${sessionId}`, user_id: `eq.${auth.userId}` },
        prefer: ["return=minimal"],
        body: {
          status: "completed",
          summary: summaryText,
          emotions,
          themes,
          suggestions,
          finalized_at: new Date().toISOString(),
        },
      });

      res.json({
        sessionStatus: "completed",
        summary: { text: summaryText, emotions, themes, suggestions },
        suggestedTasks: [],
      });
    } catch (error) {
      sendRouteError(res, error, "Não foi possível encerrar a sessão do diário.");
    }
  });

  // ─── Aura Chat (/aura) ────────────────────────────────────────────────────

  router.post("/aura/command/start", async (req: Request, res: Response) => {
    const ctx = await requireAuth(req, res);
    if (!ctx) return;
    const { config, auth } = ctx;

    const body = asRecord(req.body);
    const locale = typeof body?.locale === "string" ? body.locale.slice(0, 24) : "pt-BR";
    const timezone = typeof body?.timezone === "string" ? body.timezone.slice(0, 80) : "America/Sao_Paulo";

    try {
      await ensureProfile(config, auth);
      const { data } = await pgRest<Array<{ id?: string }>>(config, auth, "aura_command_sessions", {
        method: "POST",
        prefer: ["return=representation"],
        body: { user_id: auth.userId, status: "active", locale, timezone },
      });
      const sessionId = String(data?.[0]?.id ?? "");
      res.status(201).json({ sessionId });
    } catch (error) {
      sendRouteError(res, error, "Não foi possível iniciar a conversa com a Airia.");
    }
  });

  router.post("/aura/command/stream", async (req: Request, res: Response) => {
    const ctx = await requireAuth(req, res);
    if (!ctx) return;
    const { config, auth } = ctx;

    const parsed = AuraCommandStreamSchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: "Mensagem inválida." });
      return;
    }

    const { sessionId, message, history = [], moodCycleContext, locale } = parsed.data;
    try {
      const { data: sessRows } = await pgRest<Array<{ id?: string }>>(config, auth, "aura_command_sessions", {
        query: { select: "id", id: `eq.${sessionId}`, user_id: `eq.${auth.userId}`, limit: "1" },
      });
      if (!sessRows?.[0]) {
        res.status(404).json({ error: "Sessão expirada." });
        return;
      }

      await pgRest(config, auth, "aura_command_messages", {
        method: "POST",
        prefer: ["return=minimal"],
        body: { session_id: sessionId, user_id: auth.userId, role: "user", content: message },
      });

      const riskSafety = assessRiskSafety({ text: message });

      res.setHeader("Content-Type", "text/event-stream; charset=utf-8");
      res.setHeader("Cache-Control", "no-cache");
      res.setHeader("Connection", "keep-alive");

      let assistantMessage = "";
      let suggestedActions: Array<Record<string, unknown>> = [];

      if (riskSafety.route === "crisis_protocol") {
        assistantMessage =
          "Percebi sinais de sofrimento intenso na sua mensagem. Agora a prioridade é sua segurança e apoio humano — se estiver no Brasil, procure o CVV pelo 188 (gratuito, 24h) ou fale com alguém de confiança.";
      } else {
        const ai = deps.getGeminiClient();
        if (!ai) {
          res.write(
            `data: ${JSON.stringify({
              error: "Configure GEMINI_API_KEY em Settings > Secrets para conversar com a inteligência da Airia.",
            })}\n\n`,
          );
          res.end();
          return;
        }

        const unified = await buildUnifiedUserContext(config, auth);
        const latestMood = unified.latest?.mood_score != null ? Number(unified.latest.mood_score) : null;
        const latestEnergy = unified.latest?.energy_score != null ? Number(unified.latest.energy_score) : null;
        const inZone = latestMood !== null && latestEnergy !== null && latestMood >= 7 && latestEnergy >= 7;

        const isEnglish = (locale ?? "pt-BR").toLowerCase().startsWith("en");
        const systemInstruction = [
          deps.safetyConstitution,
          isEnglish ? "Reply in English." : "Responda em português do Brasil natural, direto e acolhedor.",
          "Você é a inteligência central da Airia. Você enxerga a base completa da usuária: check-ins (humor/energia), padrões, entradas recentes do Diário e Objetivos (espaço de desparalisação para metas e tarefas cotidianas como ir ao mercado).",
          "Seu norte é ajudar a usuária a destravar, ficar no estado presente/flow e sustentar estabilidade positiva de humor e energia (>= 7/10), sem culpa nos dias de baixa.",
          "NUNCA proponha Planner, Hábitos, Pomodoro ou Agenda.",
          latestMood !== null || latestEnergy !== null
            ? `Estado atual: humor ${latestMood ?? "-"}/10, energia ${latestEnergy ?? "-"}/10 (${inZone ? "na zona positiva 7+" : "abaixo de 7 — priorize leveza e elevação suave"}). Média recente: humor ${unified.avgMood7d ?? "-"}/10, energia ${unified.avgEnergy7d ?? "-"}/10.`
            : "",
          unified.checkinsSummary ? `Check-ins recentes:\n${unified.checkinsSummary}` : "",
          unified.goalsSummary ? `Objetivos ativos reais (use os IDs exatos se indicar focus_step):\n${unified.goalsSummary}` : "Objetivos ativos: nenhum ainda.",
          unified.journalSummary ? `Trechos recentes do Diário:\n${unified.journalSummary}` : "",
          moodCycleContext ? `Resumo de ciclo: ${moodCycleContext}` : "",
          "",
          "Além de responder em `assistantMessage`, preencha `suggestedActions` (0 a 3 cartões de confirmação em 1 toque) SOMENTE quando fizer sentido real com o que a usuária acabou de dizer:",
          '- `create_objective`: quando ela mencionar uma tarefa cotidiana ou objetivo novo que ainda NÃO está nos Objetivos ativos (informe `title` curto e `firstStep` concreto, `kind`: "everyday" ou "goal").',
          "- `focus_step`: quando o melhor movimento for iniciar um passo que JÁ existe nos Objetivos ativos (use `objectiveId` e `actionId` EXATOS listados acima).",
          "- `save_journal`: quando ela trouxer um desabafo, percepção emocional ou reflexão importante que vale guardar no Diário (informe `title` curto e `content` fiel ao que ela disse).",
          "- `open_checkin`: quando ela relatar uma mudança clara de humor ou energia que ainda não foi registrada agora.",
          riskSafety.route === "human_support"
            ? "IMPORTANTE: Como há sinal de sofrimento, deixe `suggestedActions` como array vazio [] e foque em acolhimento."
            : "Se for só conversa/dúvida geral sem item claro para rotear, deixe `suggestedActions` como [].",
        ]
          .filter(Boolean)
          .join("\n\n");

        const transcript = history
          .slice(-12)
          .map((h) => `${h.role === "user" ? "Usuária" : "Airia"}: ${h.content}`)
          .concat(`Usuária: ${message}`)
          .join("\n");

        const geminiRes = await deps.withRetry(() =>
          ai.models.generateContent({
            model: deps.getGeminiModel(),
            contents: transcript,
            config: {
              systemInstruction,
              thinkingConfig: { thinkingLevel: ThinkingLevel.LOW },
              responseMimeType: "application/json",
              responseSchema: {
                type: Type.OBJECT,
                properties: {
                  assistantMessage: { type: Type.STRING },
                  suggestedActions: {
                    type: Type.ARRAY,
                    items: {
                      type: Type.OBJECT,
                      properties: {
                        type: {
                          type: Type.STRING,
                          enum: ["create_objective", "focus_step", "save_journal", "open_checkin"],
                        },
                        title: { type: Type.STRING },
                        firstStep: { type: Type.STRING },
                        kind: { type: Type.STRING, enum: ["everyday", "goal"] },
                        objectiveId: { type: Type.STRING },
                        actionId: { type: Type.STRING },
                        content: { type: Type.STRING },
                        reason: { type: Type.STRING },
                      },
                      required: ["type", "title"],
                    },
                  },
                },
                required: ["assistantMessage", "suggestedActions"],
              },
            },
          }),
        );

        const structured = parseJsonSafe<{
          assistantMessage?: string;
          suggestedActions?: Array<{
            type?: string;
            title?: string;
            firstStep?: string;
            kind?: "everyday" | "goal";
            objectiveId?: string;
            actionId?: string;
            content?: string;
            reason?: string;
          }>;
        }>(geminiRes.text);

        assistantMessage =
          structured?.assistantMessage?.trim() ||
          (geminiRes.text && !geminiRes.text.trim().startsWith("{") ? geminiRes.text.trim() : "") ||
          "Estou aqui. Como posso ajudar a destravar ou aliviar seu momento agora?";

        if (riskSafety.route !== "human_support" && Array.isArray(structured?.suggestedActions)) {
          const seenCreate: string[] = [];
          const realStepMap = new Map(
            unified.openStepCandidates.map((c) => [`${c.objectiveId}:${c.actionId}`, c]),
          );
          for (const raw of structured.suggestedActions) {
            if (suggestedActions.length >= 3) break;
            const title = (raw.title ?? "").trim().slice(0, 120);
            if (title.length < 2) continue;
            const reason = raw.reason?.trim().slice(0, 160) || null;
            if (raw.type === "create_objective") {
              if (isDuplicateObjectiveTitleServer(title, [...unified.existingActiveTitles, ...seenCreate])) continue;
              seenCreate.push(title);
              suggestedActions.push({
                id: `aact-${Date.now()}-${suggestedActions.length}`,
                type: "create_objective",
                title,
                firstStep: raw.firstStep?.trim().slice(0, 140) || null,
                kind: raw.kind === "goal" ? "goal" : "everyday",
                reason,
              });
            } else if (raw.type === "focus_step" && raw.objectiveId && raw.actionId) {
              const verified = realStepMap.get(`${raw.objectiveId}:${raw.actionId}`);
              if (!verified) continue;
              suggestedActions.push({
                id: `aact-${Date.now()}-${suggestedActions.length}`,
                type: "focus_step",
                objectiveId: verified.objectiveId,
                objectiveTitle: verified.objectiveTitle,
                actionId: verified.actionId,
                title: verified.title,
                reason,
              });
            } else if (raw.type === "save_journal") {
              const content = (raw.content ?? message).trim().slice(0, 1500);
              if (content.length < 6) continue;
              suggestedActions.push({
                id: `aact-${Date.now()}-${suggestedActions.length}`,
                type: "save_journal",
                title,
                content,
                reason,
              });
            } else if (raw.type === "open_checkin") {
              suggestedActions.push({
                id: `aact-${Date.now()}-${suggestedActions.length}`,
                type: "open_checkin",
                title,
                reason,
              });
            }
          }
        }
      }

      await pgRest(config, auth, "aura_command_messages", {
        method: "POST",
        prefer: ["return=minimal"],
        body: { session_id: sessionId, user_id: auth.userId, role: "assistant", content: assistantMessage },
      });

      res.write(
        `data: ${JSON.stringify({
          response: {
            assistantMessage,
            action: "none",
            payload: {},
            suggestedActions,
            riskSafety: {
              riskLevel: riskSafety.riskLevel,
              route: riskSafety.route,
              signals: riskSafety.signals,
            },
          },
          plan: null,
          execution: null,
        })}\n\n`,
      );
      res.end();
    } catch (error) {
      if (!res.headersSent) {
        sendRouteError(res, error, "Não foi possível processar sua mensagem.");
      } else {
        res.write(`data: ${JSON.stringify({ error: "Não foi possível responder agora. Tente novamente." })}\n\n`);
        res.end();
      }
    }
  });

  router.patch("/aura/command/plans/:id", async (req: Request, res: Response) => {
    const ctx = await requireAuth(req, res);
    if (!ctx) return;
    const { config, auth } = ctx;

    const id = String(req.params.id ?? "");
    if (!isValidUuid(id)) {
      res.status(400).json({ error: "Plano inválido." });
      return;
    }

    try {
      const { data: plans } = await pgRest<Array<Record<string, unknown>>>(config, auth, "aura_command_plans", {
        query: { select: "*", id: `eq.${id}`, user_id: `eq.${auth.userId}`, limit: "1" },
      });
      if (!plans?.[0]) {
        res.status(404).json({ error: "Plano não encontrado." });
        return;
      }

      const ops = Array.isArray(asRecord(req.body)?.operations)
        ? (asRecord(req.body)?.operations as Array<Record<string, unknown>>)
        : [];
      for (const op of ops) {
        if (!isValidUuid(op.id)) continue;
        const patch: Record<string, unknown> = {};
        if (typeof op.selected === "boolean") patch.selected = op.selected;
        if (asRecord(op.payload)) patch.payload = op.payload;
        if (Object.keys(patch).length > 0) {
          await pgRest(config, auth, "aura_command_operations", {
            method: "PATCH",
            query: { id: `eq.${op.id}`, plan_id: `eq.${id}`, user_id: `eq.${auth.userId}` },
            prefer: ["return=minimal"],
            body: patch,
          });
        }
      }
      res.json({ plan: plans[0] });
    } catch (error) {
      sendRouteError(res, error, "Não foi possível atualizar o plano.");
    }
  });

  router.post("/aura/command/plans/:id/apply", async (req: Request, res: Response) => {
    const ctx = await requireAuth(req, res);
    if (!ctx) return;
    const { config, auth } = ctx;

    const id = String(req.params.id ?? "");
    if (!isValidUuid(id)) {
      res.status(400).json({ error: "Plano inválido." });
      return;
    }

    try {
      const { data: plans } = await pgRest<Array<Record<string, unknown>>>(config, auth, "aura_command_plans", {
        query: { select: "*", id: `eq.${id}`, user_id: `eq.${auth.userId}`, limit: "1" },
      });
      if (!plans?.[0]) {
        res.status(404).json({ error: "Plano não encontrado." });
        return;
      }
      await pgRest(config, auth, "aura_command_plans", {
        method: "PATCH",
        query: { id: `eq.${id}`, user_id: `eq.${auth.userId}` },
        prefer: ["return=minimal"],
        body: { status: "applied", applied_at: new Date().toISOString() },
      });
      res.json({ plan: { ...plans[0], status: "applied" }, execution: { status: "applied", results: [] } });
    } catch (error) {
      sendRouteError(res, error, "Não foi possível aplicar o plano.");
    }
  });

  router.post("/aura/complete-report", async (req: Request, res: Response) => {
    const ctx = await requireAuth(req, res);
    if (!ctx) return;
    const { config, auth } = ctx;

    const rawItems = Array.isArray(asRecord(req.body)?.items)
      ? (asRecord(req.body)?.items as Array<{ title?: unknown }>)
      : [];
    const titles = rawItems
      .map((item) => (typeof item?.title === "string" ? item.title.trim() : ""))
      .filter(Boolean)
      .slice(0, 20);

    try {
      const { data: objectives } = await pgRest<Array<Record<string, unknown>>>(config, auth, "objectives", {
        query: { select: "id,subgoals,path_version", user_id: `eq.${auth.userId}`, archived: "eq.false", limit: "100" },
      });

      const matched: string[] = [];
      for (const obj of objectives ?? []) {
        const subs = normalizeSubgoals(obj.subgoals);
        let changed = false;
        for (const sub of subs) {
          if (sub.done) continue;
          const lower = sub.title.toLowerCase();
          if (titles.some((t) => lower.includes(t.toLowerCase()) || t.toLowerCase().includes(lower))) {
            sub.done = true;
            matched.push(sub.title);
            changed = true;
          }
        }
        if (changed) {
          await pgRestWriteResilient(
            config,
            auth,
            "objectives",
            {
              subgoals: subs,
              progress: computeObjectiveProgress(subs),
              path_version: (Number(obj.path_version) || 1) + 1,
            },
            { method: "PATCH", query: { id: `eq.${String(obj.id)}`, user_id: `eq.${auth.userId}` }, prefer: ["return=minimal"] },
          );
        }
      }

      res.json({
        matched,
        created: [],
        evaluation: matched.length > 0 ? `Marquei ${matched.length} passo(s) como concluído(s).` : "Nenhuma ação aberta correspondeu exatamente.",
        rewards: [],
      });
    } catch (error) {
      sendRouteError(res, error, "Não foi possível registrar os itens concluídos.");
    }
  });

  // ─── Captures ─────────────────────────────────────────────────────────────

  router.get("/captures", async (req: Request, res: Response) => {
    const ctx = await requireAuth(req, res);
    if (!ctx) return;
    const { config, auth } = ctx;

    const statusParam = typeof req.query.status === "string" ? req.query.status : undefined;
    const validStatus =
      statusParam === "inbox" || statusParam === "completed" || statusParam === "archived"
        ? statusParam
        : undefined;

    try {
      const { data } = await pgRest<Array<Record<string, unknown>>>(config, auth, "captures", {
        query: {
          select: "id,kind,title,content,items,status,created_at",
          user_id: `eq.${auth.userId}`,
          ...(validStatus ? { status: `eq.${validStatus}` } : {}),
          order: "created_at.desc",
          limit: "100",
        },
      });
      res.json(
        (data ?? []).map((row) => ({
          id: String(row.id),
          kind: row.kind === "checklist" ? "checklist" : "note",
          title: String(row.title ?? ""),
          content: String(row.content ?? ""),
          items: Array.isArray(row.items) ? row.items : [],
          status: row.status === "completed" || row.status === "archived" ? row.status : "inbox",
          createdAt: String(row.created_at ?? ""),
        })),
      );
    } catch (error) {
      sendRouteError(res, error, "Não foi possível carregar suas capturas.");
    }
  });

  router.patch("/captures/:id", async (req: Request, res: Response) => {
    const ctx = await requireAuth(req, res);
    if (!ctx) return;
    const { config, auth } = ctx;

    const id = String(req.params.id ?? "");
    if (!isValidUuid(id)) {
      res.status(400).json({ error: "Identificador inválido." });
      return;
    }

    const parsed = CapturePatchSchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: "Alteração inválida." });
      return;
    }

    try {
      await pgRest(config, auth, "captures", {
        method: "PATCH",
        query: { id: `eq.${id}`, user_id: `eq.${auth.userId}` },
        prefer: ["return=minimal"],
        body: parsed.data,
      });
      res.json({ ok: true });
    } catch (error) {
      sendRouteError(res, error, "Não foi possível atualizar a captura.");
    }
  });

  // ─── Onboarding ───────────────────────────────────────────────────────────

  router.post("/onboarding/process", async (req: Request, res: Response) => {
    const ctx = await requireAuth(req, res);
    if (!ctx) return;
    const { config, auth } = ctx;
    const body = asRecord(req.body) ?? {};

    try {
      await ensureProfile(config, auth);
      const profilePatch: Record<string, unknown> = { onboarding_done: true };
      if (typeof body.fullName === "string" && body.fullName.trim()) {
        profilePatch.full_name = body.fullName.trim().slice(0, 160);
      }
      if (typeof body.cycleStart === "string" && DATE_RE.test(body.cycleStart)) {
        profilePatch.cycle_start = body.cycleStart;
      }
      if (typeof body.cycleLength === "number" && body.cycleLength >= 15 && body.cycleLength <= 60) {
        profilePatch.cycle_length = Math.round(body.cycleLength);
      }
      if (typeof body.lutealLength === "number" && body.lutealLength >= 7 && body.lutealLength <= 21) {
        profilePatch.luteal_length = Math.round(body.lutealLength);
      }
      await pgRestWriteResilient(config, auth, "profiles", profilePatch, {
        method: "PATCH",
        query: { id: `eq.${auth.userId}` },
        prefer: ["return=minimal"],
      });

      const onboardingPayload: Record<string, unknown> = {
        user_id: auth.userId,
        ...(Array.isArray(body.supportGoals) ? { support_goals: body.supportGoals.filter((s): s is string => typeof s === "string").slice(0, 12) } : {}),
        ...(typeof body.age === "number" && body.age >= 13 && body.age <= 120 ? { age: Math.round(body.age) } : {}),
        ...(typeof body.currentFeeling === "string" ? { current_feeling: body.currentFeeling.slice(0, 1200) } : {}),
        ...(typeof body.sleepQualityNote === "string" ? { sleep_quality_note: body.sleepQualityNote.slice(0, 1200) } : {}),
        ...(typeof body.routineText === "string" ? { routine_text: body.routineText.slice(0, 2400) } : {}),
        ...(typeof body.mainEnergyPressure === "string" ? { main_energy_pressure: body.mainEnergyPressure.slice(0, 1200) } : {}),
        ...(typeof body.primaryGoal === "string" ? { primary_goal: body.primaryGoal.slice(0, 1200) } : {}),
        ...(typeof body.contextNotes === "string" ? { context_notes: body.contextNotes.slice(0, 2400) } : {}),
        ...(typeof body.biologicalSex === "string" ? { biological_sex: body.biologicalSex.slice(0, 40) } : {}),
        ...(typeof body.medicationCurrentlyUsing === "boolean" ? { medication_currently_using: body.medicationCurrentlyUsing } : {}),
        ...(Array.isArray(body.priorDiagnoses) ? { prior_diagnoses: body.priorDiagnoses.filter((s): s is string => typeof s === "string").slice(0, 10) } : {}),
      };
      await pgRestWriteResilient(config, auth, "onboarding_responses", onboardingPayload, {
        method: "POST",
        query: { on_conflict: "user_id" },
        prefer: ["resolution=merge-duplicates", "return=minimal"],
      });

      res.json({ ok: true, saved: true });
    } catch (error) {
      sendRouteError(res, error, "Não foi possível salvar seu onboarding.");
    }
  });

  router.post("/onboarding/operational-profile", async (req: Request, res: Response) => {
    const ctx = await requireAuth(req, res);
    if (!ctx) return;
    const { config, auth } = ctx;
    const body = asRecord(req.body) ?? {};

    try {
      await ensureProfile(config, auth);
      const profilePayload: Record<string, unknown> = {
        user_id: auth.userId,
        ai_profile_payload: body,
        ...(typeof body.primaryGoal === "string" ? { primary_goal: body.primaryGoal.slice(0, 1200) } : {}),
        ...(typeof body.routineSummary === "string" ? { routine_summary: body.routineSummary.slice(0, 2400) } : {}),
      };
      await pgRestWriteResilient(config, auth, "onboarding_responses", profilePayload, {
        method: "POST",
        query: { on_conflict: "user_id" },
        prefer: ["resolution=merge-duplicates", "return=minimal"],
      });
      res.json({ profile: body });
    } catch (error) {
      sendRouteError(res, error, "Não foi possível salvar seu perfil inicial.");
    }
  });

  router.post("/onboarding/profile-traits", async (req: Request, res: Response) => {
    const ctx = await requireAuth(req, res);
    if (!ctx) return;
    const { config, auth } = ctx;
    const body = asRecord(req.body) ?? {};

    try {
      await ensureProfile(config, auth);
      const profilePatch: Record<string, unknown> = {};
      if (typeof body.fullName === "string" && body.fullName.trim()) {
        profilePatch.full_name = body.fullName.trim().slice(0, 160);
      }
      if (body.cycleStart === null) {
        profilePatch.cycle_start = null;
      } else if (typeof body.cycleStart === "string" && DATE_RE.test(body.cycleStart)) {
        profilePatch.cycle_start = body.cycleStart;
      }
      if (body.cycleLength === null) {
        profilePatch.cycle_length = null;
      } else if (typeof body.cycleLength === "number" && body.cycleLength >= 15 && body.cycleLength <= 60) {
        profilePatch.cycle_length = Math.round(body.cycleLength);
      }
      if (body.biologicalSex === "male") {
        profilePatch.cycle_start = null;
      }
      if (Object.keys(profilePatch).length > 0) {
        await pgRestWriteResilient(config, auth, "profiles", profilePatch, {
          method: "PATCH",
          query: { id: `eq.${auth.userId}` },
          prefer: ["return=minimal"],
        });
      }

      const payload: Record<string, unknown> = { user_id: auth.userId };
      if (body.biologicalSex === null) {
        payload.biological_sex = null;
      } else if (body.biologicalSex === "female" || body.biologicalSex === "male") {
        payload.biological_sex = body.biologicalSex;
      }
      if (typeof body.medicationCurrentlyUsing === "boolean") {
        payload.medication_currently_using = body.medicationCurrentlyUsing;
      } else if (body.medicationCurrentlyUsing === null) {
        payload.medication_currently_using = null;
      }
      if (Array.isArray(body.priorDiagnoses)) {
        payload.prior_diagnoses = body.priorDiagnoses.filter((s): s is string => typeof s === "string").slice(0, 10);
      }
      if (Array.isArray(body.supportGoals)) {
        payload.support_goals = body.supportGoals.filter((s): s is string => typeof s === "string").slice(0, 12);
      }
      if (typeof body.currentFeeling === "string" && body.currentFeeling.trim()) {
        payload.current_feeling = body.currentFeeling.trim().slice(0, 600);
      }
      if (typeof body.mainEnergyPressure === "string" && body.mainEnergyPressure.trim()) {
        payload.main_energy_pressure = body.mainEnergyPressure.trim().slice(0, 1200);
      }
      await pgRestWriteResilient(config, auth, "onboarding_responses", payload, {
        method: "POST",
        query: { on_conflict: "user_id" },
        prefer: ["resolution=merge-duplicates", "return=minimal"],
      });
      res.json({ saved: true });
    } catch (error) {
      sendRouteError(res, error, "Não foi possível salvar essas informações.");
    }
  });

  router.post("/onboarding/complete", async (req: Request, res: Response) => {
    const ctx = await requireAuth(req, res);
    if (!ctx) return;
    const { config, auth } = ctx;
    const body = asRecord(req.body) ?? {};

    try {
      await ensureProfile(config, auth);
      const profilePatch: Record<string, unknown> = { onboarding_done: true };
      if (typeof body.fullName === "string" && body.fullName.trim()) {
        profilePatch.full_name = body.fullName.trim().slice(0, 160);
      }
      if (typeof body.cycleStart === "string" && DATE_RE.test(body.cycleStart)) {
        profilePatch.cycle_start = body.cycleStart;
      }
      if (typeof body.cycleLength === "number" && body.cycleLength >= 15 && body.cycleLength <= 60) {
        profilePatch.cycle_length = Math.round(body.cycleLength);
      }
      await pgRestWriteResilient(
        config,
        auth,
        "profiles",
        profilePatch,
        { method: "PATCH", query: { id: `eq.${auth.userId}` }, prefer: ["return=minimal"] },
      );

      const { data: billingRows } = await pgRest<Array<Record<string, unknown>>>(
        config,
        auth,
        "billing_accounts",
        {
          query: {
            select: "billing_provider,subscription_status,subscription_plan,current_period_end,trial_ends_at",
            user_id: `eq.${auth.userId}`,
            limit: "1",
          },
        },
      ).catch(() => ({ data: [] as Array<Record<string, unknown>> }));

      res.json({
        saved: true,
        onboardingDone: true,
        billing: mapBillingAccount(billingRows?.[0] ?? null),
      });
    } catch (error) {
      sendRouteError(res, error, "Não foi possível concluir o onboarding.");
    }
  });

  // ─── Billing Status & Professional Partner (Read-Only RLS) ────────────────

  router.get("/billing/status", async (req: Request, res: Response) => {
    const ctx = await requireAuth(req, res);
    if (!ctx) return;
    const { config, auth } = ctx;

    try {
      const { data } = await pgRest<Array<Record<string, unknown>>>(config, auth, "billing_accounts", {
        query: {
          select: "billing_provider,subscription_status,subscription_plan,current_period_end,trial_ends_at",
          user_id: `eq.${auth.userId}`,
          limit: "1",
        },
      }).catch(() => ({ data: [] as Array<Record<string, unknown>> }));

      res.json(mapBillingAccount(data?.[0] ?? null));
    } catch (error) {
      sendRouteError(res, error, "Não foi possível consultar o status da assinatura.");
    }
  });

  router.get("/professional-partners/me", async (req: Request, res: Response) => {
    const ctx = await requireAuth(req, res);
    if (!ctx) return;
    const { config, auth } = ctx;

    try {
      const { data } = await pgRest<Array<Record<string, unknown>>>(config, auth, "professional_partners", {
        query: {
          select: "id,professional_name,crp_region,crp_number,verification_status,referral_code,active,verified_at",
          user_id: `eq.${auth.userId}`,
          limit: "1",
        },
      }).catch(() => ({ data: [] as Array<Record<string, unknown>> }));
      res.json({ partner: data?.[0] ?? null });
    } catch (error) {
      sendRouteError(res, error, "Não foi possível consultar o cadastro profissional.");
    }
  });

  router.get("/health-connect/latest", async (req: Request, res: Response) => {
    const ctx = await requireAuth(req, res);
    if (!ctx) return;
    res.json({ latest: null, connected: false });
  });

  // ─── Events & AI Action Feedback ──────────────────────────────────────────

  async function handleEventLog(req: Request, res: Response, defaultName: string) {
    const ctx = await requireAuth(req, res);
    if (!ctx) return;
    const { config, auth } = ctx;

    const parsed = EventLogSchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: "Evento inválido." });
      return;
    }

    const input = parsed.data;
    const eventName = input.eventName ?? input.event ?? input.name ?? defaultName;
    try {
      await ensureProfile(config, auth);
      const row: Record<string, unknown> = {
        user_id: auth.userId,
        event_name: eventName.slice(0, 120),
        properties: input.properties ?? input.payload ?? {},
        ...(input.surface ? { surface: input.surface } : {}),
        ...(input.path ? { path: input.path } : {}),
        ...(input.eventId ? { event_id: input.eventId } : {}),
        ...(input.eventVersion ? { event_version: input.eventVersion } : {}),
      };
      await pgRestWriteResilient(config, auth, "event_logs", row, {
        method: "POST",
        query: input.eventId ? { on_conflict: "user_id,event_id" } : undefined,
        prefer: input.eventId ? ["resolution=ignore-duplicates", "return=minimal"] : ["return=minimal"],
      });
      res.status(201).json({ ok: true });
    } catch (error) {
      sendRouteError(res, error, "Não foi possível registrar o evento.");
    }
  }

  router.post("/events", (req: Request, res: Response) => {
    void handleEventLog(req, res, "client_event");
  });

  router.post("/events/product", (req: Request, res: Response) => {
    void handleEventLog(req, res, "product_event");
  });

  router.post("/ai/action-feedback", async (req: Request, res: Response) => {
    const ctx = await requireAuth(req, res);
    if (!ctx) return;
    const { config, auth } = ctx;
    const body = asRecord(req.body) ?? {};

    try {
      await ensureProfile(config, auth);
      await pgRestWriteResilient(
        config,
        auth,
        "event_logs",
        {
          user_id: auth.userId,
          event_name: "ai_action_feedback",
          surface: typeof body.surface === "string" ? body.surface.slice(0, 60) : "home",
          properties: {
            title: typeof body.title === "string" ? body.title.slice(0, 280) : "",
            status: typeof body.status === "string" ? body.status.slice(0, 40) : "dismissed",
            sourceType: typeof body.sourceType === "string" ? body.sourceType.slice(0, 60) : "",
            localDate: typeof body.localDate === "string" ? body.localDate.slice(0, 20) : todayIsoDate(),
          },
        },
        { method: "POST", prefer: ["return=minimal"] },
      );
      res.status(201).json({ ok: true });
    } catch (error) {
      sendRouteError(res, error, "Não foi possível registrar seu feedback.");
    }
  });

  // ─── Privacy (LGPD Export & Auditable Deletion Request) ───────────────────

  router.get("/privacy/export", async (req: Request, res: Response) => {
    const ctx = await requireAuth(req, res);
    if (!ctx) return;
    const { config, auth } = ctx;

    try {
      const [profile, preferences, checkins, objectives, journalSessions, journalMessages, captures] =
        await Promise.all([
          pgRest<Array<Record<string, unknown>>>(config, auth, "profiles", {
            query: { select: "id,full_name,onboarding_done,cycle_start,cycle_length,luteal_length,created_at", id: `eq.${auth.userId}` },
          }).catch(() => ({ data: [] })),
          pgRest<Array<Record<string, unknown>>>(config, auth, "user_preferences", {
            query: { select: "timezone,wake_time,sleep_time,morning_checkin_time,evening_review_time,notifications_on,notification_preferences,ai_tone,updated_at", user_id: `eq.${auth.userId}` },
          }).catch(() => ({ data: [] })),
          pgRest<Array<Record<string, unknown>>>(config, auth, "daily_checkins", {
            query: { select: "*", user_id: `eq.${auth.userId}`, order: "local_date.desc" },
          }).catch(() => ({ data: [] })),
          pgRest<Array<Record<string, unknown>>>(config, auth, "objectives", {
            query: { select: "*", user_id: `eq.${auth.userId}`, order: "created_at.desc" },
          }).catch(() => ({ data: [] })),
          pgRest<Array<Record<string, unknown>>>(config, auth, "journal_sessions", {
            query: { select: "id,local_date,status,summary,emotions,themes,suggestions,started_at,finalized_at", user_id: `eq.${auth.userId}`, order: "started_at.desc" },
          }).catch(() => ({ data: [] })),
          pgRest<Array<Record<string, unknown>>>(config, auth, "journal_messages", {
            query: { select: "id,session_id,role,content,order_index,created_at", user_id: `eq.${auth.userId}`, order: "created_at.desc" },
          }).catch(() => ({ data: [] })),
          pgRest<Array<Record<string, unknown>>>(config, auth, "captures", {
            query: { select: "id,kind,title,content,items,status,created_at", user_id: `eq.${auth.userId}`, order: "created_at.desc" },
          }).catch(() => ({ data: [] })),
        ]);

      res.json({
        exportedAt: new Date().toISOString(),
        account: { id: auth.userId, email: auth.email },
        profile: profile.data?.[0] ?? null,
        preferences: preferences.data?.[0] ?? null,
        checkins: (checkins.data ?? []).map(mapCheckinRow),
        objectives: (objectives.data ?? []).map((row) => mapObjectiveRow(row, null)),
        journalSessions: journalSessions.data ?? [],
        journalMessages: journalMessages.data ?? [],
        captures: captures.data ?? [],
      });
    } catch (error) {
      sendRouteError(res, error, "Não foi possível exportar seus dados.");
    }
  });

  router.get("/privacy/deletion-status", async (req: Request, res: Response) => {
    const ctx = await requireAuth(req, res);
    if (!ctx) return;
    const { config, auth } = ctx;

    try {
      const { data } = await pgRest<Array<{ granted?: boolean; version?: string; granted_at?: string; revoked_at?: string }>>(
        config,
        auth,
        "consents",
        {
          query: {
            select: "granted,version,granted_at,revoked_at",
            user_id: `eq.${auth.userId}`,
            consent_type: "eq.account_deletion",
            order: "updated_at.desc",
            limit: "1",
          },
        },
      ).catch(() => ({ data: [] }));

      const latest = data?.[0];
      if (!latest) {
        res.json({ status: "none" });
        return;
      }
      if (latest.revoked_at) {
        res.json({ status: "cancelled", cancelledAt: latest.revoked_at });
        return;
      }
      if (latest.version === "confirmed" && latest.granted_at) {
        const scheduledFor = new Date(Date.parse(latest.granted_at) + 30 * 86_400_000).toISOString();
        res.json({ status: "confirmed", confirmedAt: latest.granted_at, scheduledFor });
        return;
      }
      res.json({ status: "none" });
    } catch (error) {
      sendRouteError(res, error, "Não foi possível consultar o status de exclusão.");
    }
  });

  router.post("/privacy/delete-request", async (req: Request, res: Response) => {
    const ctx = await requireAuth(req, res);
    if (!ctx) return;
    const { config, auth } = ctx;

    const now = new Date();
    const token = crypto.randomBytes(16).toString("hex");
    const confirmDeadline = new Date(now.getTime() + 24 * 3_600_000).toISOString();
    try {
      await ensureProfile(config, auth);
      await pgRest(config, auth, "consents", {
        method: "POST",
        query: { on_conflict: "user_id,consent_type,version" },
        prefer: ["resolution=merge-duplicates", "return=minimal"],
        body: {
          user_id: auth.userId,
          consent_type: "account_deletion",
          version: `req:${token}`,
          granted: false,
          granted_at: now.toISOString(),
          revoked_at: null,
        },
      });
      res.json({ status: "requested", token, requestedAt: now.toISOString(), confirmDeadline });
    } catch (error) {
      sendRouteError(res, error, "Não foi possível iniciar o pedido de exclusão.");
    }
  });

  router.post("/privacy/delete-confirm", async (req: Request, res: Response) => {
    const ctx = await requireAuth(req, res);
    if (!ctx) return;
    const { config, auth } = ctx;

    const token = typeof asRecord(req.body)?.token === "string" ? String(asRecord(req.body)?.token).trim() : "";
    if (!/^[a-f0-9]{32}$/.test(token)) {
      res.status(400).json({ error: "Token de confirmação inválido." });
      return;
    }

    try {
      const { data: match } = await pgRest<Array<{ id?: string }>>(config, auth, "consents", {
        query: {
          select: "id",
          user_id: `eq.${auth.userId}`,
          consent_type: "eq.account_deletion",
          version: `eq.req:${token}`,
          limit: "1",
        },
      });
      if (!match?.[0]) {
        res.status(400).json({ error: "Pedido de exclusão não encontrado ou expirado." });
        return;
      }

      const now = new Date();
      const scheduledFor = new Date(now.getTime() + 30 * 86_400_000).toISOString();
      await pgRest(config, auth, "consents", {
        method: "POST",
        query: { on_conflict: "user_id,consent_type,version" },
        prefer: ["resolution=merge-duplicates", "return=minimal"],
        body: {
          user_id: auth.userId,
          consent_type: "account_deletion",
          version: "confirmed",
          granted: true,
          granted_at: now.toISOString(),
          revoked_at: null,
        },
      });
      res.json({ status: "confirmed", confirmedAt: now.toISOString(), scheduledFor });
    } catch (error) {
      sendRouteError(res, error, "Não foi possível confirmar o pedido de exclusão.");
    }
  });

  router.post("/privacy/delete-cancel", async (req: Request, res: Response) => {
    const ctx = await requireAuth(req, res);
    if (!ctx) return;
    const { config, auth } = ctx;

    const cancelledAt = new Date().toISOString();
    try {
      await pgRest(config, auth, "consents", {
        method: "PATCH",
        query: { user_id: `eq.${auth.userId}`, consent_type: "eq.account_deletion" },
        prefer: ["return=minimal"],
        body: { granted: false, revoked_at: cancelledAt },
      });
      res.json({ status: "cancelled", cancelledAt });
    } catch (error) {
      sendRouteError(res, error, "Não foi possível cancelar o pedido de exclusão.");
    }
  });

  return router;
}
