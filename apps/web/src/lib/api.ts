import { supabase } from './supabase';
import type { Session } from '@supabase/supabase-js';
import { getCurrentLanguage } from '../i18n';

export const API_URL = (import.meta.env.VITE_API_URL || '/api').replace(/\/+$/, '');

function buildApiUrl(endpoint: string): string {
  if (/^https?:\/\//i.test(endpoint)) return endpoint;
  const normalized = endpoint.startsWith('/') ? endpoint : `/${endpoint}`;
  return `${API_URL}${normalized}`;
}

function isHtmlPayload(text: string, contentType: string): boolean {
  if (contentType.includes('text/html') || contentType.includes('application/xhtml+xml')) {
    return true;
  }
  return /^\s*<(?:!doctype\s+html|html\b|head\b|body\b)/i.test(text);
}

export class ApiRequestError extends Error {
  constructor(
    public readonly status: number,
    message: string,
    public readonly details?: Record<string, unknown>,
  ) {
    super(message);
    this.name = "ApiRequestError";
  }
}

/**
 * Retorna {currentHour, currentMinute} do relógio LOCAL do dispositivo.
 * Usado pra calibrar sugestões da Aura sem depender do relógio do servidor (pode estar em UTC).
 * Auto-injetado em todo POST/PATCH/PUT pelo helper api. Pra chamadas com fetch direto (SSE),
 * importe e adicione manualmente ao body.
 */
export function getClientTimeContext(): { currentHour: number; currentMinute: number; localDate: string } {
  const now = new Date();
  const pad = (n: number) => String(n).padStart(2, '0');
  const localDate = `${now.getFullYear()}-${pad(now.getMonth() + 1)}-${pad(now.getDate())}`;
  return { currentHour: now.getHours(), currentMinute: now.getMinutes(), localDate };
}

/**
 * Snapshot adaptativo: fase atual + warningFlags + forecast 7d resumido + momentum semanal.
 * Páginas que computam cycleReport (home, planner, insights) chamam setAdaptiveSnapshot()
 * após compute. api.ts spreaduja no body de todo POST/PATCH/PUT pra Aura calibrar sugestões
 * por carga, buffer, pausa de hábitos e pre-queda.
 */
type AdaptiveSnapshot = {
  phase?: string | null;
  warningFlags?: string[] | null;
  forecast7dSummary?: string | null;
  taskMomentum7d?: number | null;
};
let _adaptiveSnapshot: AdaptiveSnapshot = {};

export function setAdaptiveSnapshot(snapshot: AdaptiveSnapshot) {
  _adaptiveSnapshot = { ..._adaptiveSnapshot, ...snapshot };
}

export function getAdaptiveSnapshot(): AdaptiveSnapshot {
  return _adaptiveSnapshot;
}

/**
 * Cabeçalhos da requisição, com o token quando existe sessão.
 *
 * `insistir` faz a diferença entre "não tem sessão, tudo bem" e "deveria ter".
 * Sem sessão em mãos, isto **renova antes de desistir** em vez de mandar a
 * requisição pelada.
 *
 * Por que importa: mandar sem `Authorization` para rota autenticada é gastar
 * uma ida ao servidor sabendo que vai voltar 401. Foi o que aconteceu em
 * produção — o app abriu e disparou seis chamadas sem token. O log não deixa
 * dúvida sobre qual dos dois 401 era: a resposta tinha 44 bytes, o tamanho
 * exato de `{"error":"Token de autenticação ausente."}`. Token inválido teria
 * 40. Ou seja, não era token recusado: era token que nunca foi.
 *
 * O efeito para quem usa é o pior possível: cada chamada do store tem `.catch()`
 * próprio, então o erro some e o app abre como se a conta não tivesse nada.
 */
async function readCurrentSession(): Promise<Session | null> {
  if (!_sessionReadInFlight) {
    _sessionReadInFlight = supabase.auth.getSession()
      .then(({ data }) => data.session)
      .finally(() => { _sessionReadInFlight = null; });
  }
  return _sessionReadInFlight;
}

async function getAuthHeaders(insistir = false): Promise<Record<string, string>> {
  const language = getCurrentLanguage();
  const base = {
    'Accept': 'application/json',
    'Content-Type': 'application/json',
    'Accept-Language': language,
    'Content-Language': language,
  };

  let session = await readCurrentSession();

  if (!session && insistir) {
    // Pode ser corrida de inicialização: o SDK ainda está restaurando a sessão
    // do armazenamento, ou renovando um token vencido. Espera a renovação real
    // em vez de concluir que não há login.
    const renovada = await recoverSession();
    if (renovada) session = await readCurrentSession();
  }

  if (!session) return base;
  return { ...base, Authorization: `Bearer ${session.access_token}` };
}

function getLocaleContext() {
  const language = getCurrentLanguage();
  return {
    language,
    locale: language === 'en' ? 'en-US' : 'pt-BR',
  };
}

/**
 * A renovação em curso, compartilhada por quem chegar durante ela.
 *
 * Antes isto era um booleano com espera fixa de 400 ms: quem chegasse no meio
 * dormia 400 ms e devolvia `!_recoveringSession`. Como renovar sessão é uma ida
 * à rede — normalmente mais que 400 ms —, os concorrentes acordavam cedo, viam
 * a renovação ainda em curso e **desistiam**, devolvendo `false`, que o chamador
 * lê como "sessão morta".
 *
 * O efeito em produção: o app abre disparando seis chamadas de uma vez
 * (`refreshData`). Com o token vencido, as seis tomam 401, uma renova e as
 * outras cinco desistem. Cada uma tem `.catch()` próprio, então o erro some e a
 * tela abre **vazia, sem mensagem nenhuma** — como se a conta não tivesse
 * histórico. O log confirmava: `GET /checkins?days=90` 401 vinte e duas vezes
 * sem um único 200, enquanto chamadas isoladas depois disso passavam.
 *
 * Agora todo mundo espera a **mesma** promessa. Sem tempo arbitrário, e o
 * resultado é o real, não um palpite sobre quanto a rede demora.
 */
let _refreshInFlight: Promise<boolean> | null = null;
let _sessionReadInFlight: Promise<Session | null> | null = null;
const _getInFlight = new Map<string, Promise<Response>>();

/**
 * Renova a sessão e diz se a requisição pode ser refeita.
 *
 * Devolve `true` quando o refresh deu certo — aí a chamada original vale a pena
 * de novo. `false` quando a sessão morreu de vez (já deslogou e redirecionou).
 */
function recoverSession(): Promise<boolean> {
  if (!_refreshInFlight) {
    _refreshInFlight = doRecoverSession().finally(() => {
      _refreshInFlight = null;
    });
  }
  return _refreshInFlight;
}

async function doRecoverSession(): Promise<boolean> {
  /**
   * Nunca deslogar quem nunca esteve logado.
   *
   * Sem esta porta, uma chamada anônima — a splash é pública — dispararia
   * `refreshSession()`, que falha por não haver o que renovar, cairia no ramo de
   * "sessão morta" e **mandaria o visitante para /login**. Ausência de login não
   * é sessão expirada.
   */
  const { data: { session: existente } } = await supabase.auth.getSession();
  if (!existente) {
    const guardado = typeof window !== 'undefined'
      && Object.keys(window.localStorage).some((chave) => chave.startsWith('sb-'));
    if (!guardado) return false;
  }

  let sessionDead = false;
  try {
    // refreshSession() pode pendurar (token malformado / rede ruim). Nunca deixar a
    // recuperação travar: corre contra um timeout que, se vencer, trata como sessão morta.
    const timeout = new Promise<{ data: { session: null }; error: Error }>((resolve) =>
      setTimeout(() => resolve({ data: { session: null }, error: new Error('refresh timeout') }), 8000),
    );
    const { data, error } = await Promise.race([supabase.auth.refreshSession(), timeout]);
    sessionDead = Boolean(error) || !data?.session;
  } catch {
    sessionDead = true;
  }

  if (sessionDead) {
    // Sessão realmente morta: limpa e manda pro login. Redirect duro (não só signOut)
    // porque com a sessão já inválida no servidor o evento SIGNED_OUT pode não disparar,
    // deixando o app "logado-zumbi". O reload ainda zera o estado em memória.
    await supabase.auth.signOut().catch(() => {});
    if (typeof window !== 'undefined' && !window.location.pathname.startsWith('/login')) {
      window.location.assign('/login');
    }
    return false;
  }

  return true;
}

/**
 * Faz a requisição e, num 401 recuperável, refaz UMA vez com o token novo.
 *
 * Por que existe: o access token do Supabase dura ~1h. Antes, a resposta 401
 * disparava o refresh mas a chamada original rejeitava mesmo assim — o app
 * ficava com sessão boa e a tela com erro. No onboarding guiado, que busca o
 * catálogo uma vez no mount, isso virava "Não consegui carregar as opções" numa
 * sessão perfeitamente válida, e só saía dali clicando em "Tentar de novo".
 *
 * Uma tentativa só: se o 401 persiste com token novo, o problema não é o token.
 */
async function requestWithAuth(
  build: (headers: Record<string, string>) => Promise<Response> | Response,
  // `any` de propósito: mantém o contrato que `handleResponse` já tinha
  // (response.json()), senão toda chamada do app precisaria de cast novo.
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
): Promise<any> {
  // `insistir`: na primeira tentativa, sessão ausente é motivo para renovar,
  // não para mandar a requisição sem token e colher um 401 previsível.
  const response = await build(await getAuthHeaders(true));
  if (response.status !== 401) return handleResponse(response);

  const recovered = await recoverSession();
  if (!recovered) {
    throw new ApiRequestError(401, 'Sessão expirada ou inválida. Se o erro persistir, tente sair e entrar novamente.');
  }

  // Token novo em mãos: refaz a chamada que falhou.
  return handleResponse(await build(await getAuthHeaders(true)));
}

async function parseResponseBodySafely(
  response: Response,
  contentType: string,
): Promise<{ kind: 'empty' } | { kind: 'html' } | { kind: 'json'; value: unknown } | { kind: 'invalid' }> {
  if (typeof response.text === 'function') {
    const raw = await response.text();
    if (!raw.trim()) return { kind: 'empty' };
    if (isHtmlPayload(raw, contentType)) return { kind: 'html' };
    try {
      return { kind: 'json', value: JSON.parse(raw) };
    } catch {
      return { kind: 'invalid' };
    }
  }
  if (contentType.includes('text/html') || contentType.includes('application/xhtml+xml')) {
    return { kind: 'html' };
  }
  try {
    return { kind: 'json', value: await response.json() };
  } catch {
    return { kind: 'invalid' };
  }
}

async function handleResponse(response: Response) {
  const contentType =
    typeof response.headers?.get === 'function'
      ? (response.headers.get('content-type') ?? '').toLowerCase()
      : '';

  if (response.ok) {
    if (response.status === 204 || response.status === 205) return null;
    const parsed = await parseResponseBodySafely(response, contentType);
    if (parsed.kind === 'empty') return null;
    if (parsed.kind === 'json') return parsed.value;
    if (parsed.kind === 'html') {
      throw new ApiRequestError(
        502,
        'O servidor respondeu temporariamente em HTML em vez de JSON. Tente novamente em instantes.',
        { code: 'non_json_response', contentType: contentType || 'text/html' },
      );
    }
    throw new ApiRequestError(
      502,
      'Não foi possível ler a resposta do servidor. Tente novamente em instantes.',
      { code: 'invalid_json_response' },
    );
  }

  if (response.status === 401) {
    // Chegou aqui já tendo passado por requestWithAuth: o token foi renovado e
    // a chamada refeita, e ainda assim voltou 401. Não é mais problema de token.
    await recoverSession();
    throw new ApiRequestError(401, 'Sessão expirada ou inválida. Se o erro persistir, tente sair e entrar novamente.');
  }

  let message: string = `Erro ${response.status}`;
  let payload: Record<string, unknown> | undefined;
  const parsedError = await parseResponseBodySafely(response, contentType);
  if (parsedError.kind === 'json') {
    const body = parsedError.value;
    payload = body && typeof body === 'object' && !Array.isArray(body)
      ? (body as Record<string, unknown>)
      : undefined;
    if (typeof payload?.message === 'string') {
      const firstDetail = Array.isArray(payload.details) && typeof payload.details[0]?.message === 'string'
        ? ` ${payload.details[0].message}`
        : '';
      message = `${payload.message}${firstDetail}`.trim();
    } else if (typeof payload?.error === 'string') {
      message = payload.error;
    }
  } else if (parsedError.kind === 'html') {
    message = `Erro ${response.status}: resposta inesperada do servidor. Tente novamente em instantes.`;
  } else if (response.statusText) {
    message = `Erro ${response.status}: ${response.statusText}`;
  }
  throw new ApiRequestError(response.status, message, payload);
}

function uploadContentType(file: File): string {
  if (file.type && file.type !== 'application/octet-stream') return file.type;
  const extension = file.name.toLowerCase().split('.').pop();
  const byExtension: Record<string, string> = {
    txt: 'text/plain',
    md: 'text/markdown',
    pdf: 'application/pdf',
    docx: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
    xlsx: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
  };
  return (extension && byExtension[extension]) || 'application/octet-stream';
}

function enrichWriteBody(endpoint: string, body: unknown): unknown {
  if (!body || typeof body !== 'object' || Array.isArray(body)) return body;

  // Objetivos possuem contratos versionados e estritos. O contexto relevante
  // é recuperado no backend a partir de Diário, Check-in, Aura e memória; o
  // envelope global do cliente não pertence a essas mutações.
  if (endpoint === '/objectives' || endpoint.startsWith('/objectives/')) return body;

  return { ...getClientTimeContext(), ...getAdaptiveSnapshot(), ...getLocaleContext(), ...(body as Record<string, unknown>) };
}

export const api = {
  async get(endpoint: string) {
    const url = buildApiUrl(endpoint);
    const pending = _getInFlight.get(url);
    if (pending) return pending;
    const runGet = async () => {
      try {
        return await requestWithAuth((headers) => fetch(url, { headers, signal: AbortSignal.timeout(12000) }));
      } catch (error) {
        if (error instanceof ApiRequestError && error.details?.code === 'non_json_response') {
          await new Promise((resolve) => setTimeout(resolve, 450));
          return requestWithAuth((headers) => fetch(url, { headers, signal: AbortSignal.timeout(12000) }));
        }
        throw error;
      }
    };
    const request = runGet().finally(() => { _getInFlight.delete(url); });
    _getInFlight.set(url, request);
    return request;
  },

  async post(endpoint: string, body: unknown) {
    const enrichedBody = enrichWriteBody(endpoint, body);
    return requestWithAuth((headers) => fetch(buildApiUrl(endpoint), {
      method: 'POST',
      headers,
      body: JSON.stringify(enrichedBody),
      signal: AbortSignal.timeout(30000),
    }));
  },

  async patch(endpoint: string, body: unknown) {
    const enrichedBody = enrichWriteBody(endpoint, body);
    return requestWithAuth((headers) => fetch(buildApiUrl(endpoint), {
      method: 'PATCH',
      headers,
      body: JSON.stringify(enrichedBody),
      signal: AbortSignal.timeout(30000),
    }));
  },

  async put(endpoint: string, body: unknown) {
    const enrichedBody = enrichWriteBody(endpoint, body);
    return requestWithAuth((headers) => fetch(buildApiUrl(endpoint), {
      method: 'PUT',
      headers,
      body: JSON.stringify(enrichedBody),
      signal: AbortSignal.timeout(30000),
    }));
  },

  async delete(endpoint: string) {
    return requestWithAuth((headers) => fetch(buildApiUrl(endpoint), {
      method: 'DELETE',
      headers,
      signal: AbortSignal.timeout(30000),
    }));
  },

  async upload(endpoint: string, file: File) {
    return requestWithAuth((headers) => {
      delete headers['Content-Type'];
      headers['Content-Type'] = uploadContentType(file);
      headers['X-File-Name'] = encodeURIComponent(file.name);
      return fetch(buildApiUrl(endpoint), {
        method: 'POST',
        headers,
        body: file,
        signal: AbortSignal.timeout(60000),
      });
    });
  },
};
