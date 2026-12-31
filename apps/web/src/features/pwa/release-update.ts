export const AIRIA_RELEASE_QUERY_PARAM = "__airia_release";

export interface ReleaseWindowClient {
  url: string;
  navigate(url: string): Promise<unknown>;
}

export function getReleaseNavigationUrl(
  clientUrl: string,
  buildId: string,
): string | null {
  const release = buildId.trim();
  if (!release) return null;

  const url = new URL(clientUrl);
  if (url.searchParams.get(AIRIA_RELEASE_QUERY_PARAM) === release) {
    return null;
  }

  url.searchParams.set(AIRIA_RELEASE_QUERY_PARAM, release);
  return url.href;
}

export async function navigateClientsToRelease(
  clients: ReleaseWindowClient[],
  buildId: string,
): Promise<void> {
  await Promise.allSettled(
    clients.map(async (client) => {
      const navigationUrl = getReleaseNavigationUrl(client.url, buildId);
      if (navigationUrl) await client.navigate(navigationUrl);
    }),
  );
}

/**
 * Tentativas de forçar a atualização no aparelho.
 *
 * A trava antiga era "uma vez por sessão" (sessionStorage): se a primeira
 * tentativa caísse de volta no bundle antigo, o PWA instalado nunca mais
 * tentava enquanto a sessão vivesse — e sessão de PWA no Android pode viver
 * dias. Agora a trava é por tempo: tenta de novo após o cooldown, com teto
 * de tentativas por release e reset depois de horas, para nunca prender o
 * aparelho numa release velha nem entrar em loop de reload.
 */
export const FORCE_UPDATE_COOLDOWN_MS = 60_000;
export const FORCE_UPDATE_MAX_ATTEMPTS = 5;
export const FORCE_UPDATE_RESET_MS = 6 * 60 * 60 * 1000;

export interface ForceUpdateAttempt {
  release: string;
  at: number;
  count: number;
}

export function parseForceUpdateAttempt(raw: string | null): ForceUpdateAttempt | null {
  if (!raw) return null;
  try {
    const parsed = JSON.parse(raw) as Partial<ForceUpdateAttempt>;
    if (
      typeof parsed.release !== "string" ||
      typeof parsed.at !== "number" ||
      typeof parsed.count !== "number"
    ) {
      return null;
    }
    return { release: parsed.release, at: parsed.at, count: parsed.count };
  } catch {
    return null;
  }
}

/**
 * Decide se vale tentar forçar a troca para `servedRelease` agora.
 * Retorna o registro da tentativa a gravar, ou null para não tentar.
 */
export function planForceUpdateAttempt(
  servedRelease: string,
  currentRelease: string,
  previous: ForceUpdateAttempt | null,
  now: number,
): ForceUpdateAttempt | null {
  const served = servedRelease.trim();
  const current = currentRelease.trim();
  if (!served || !current || served === current) return null;

  if (!previous || previous.release !== served || now - previous.at > FORCE_UPDATE_RESET_MS) {
    return { release: served, at: now, count: 1 };
  }
  if (now - previous.at < FORCE_UPDATE_COOLDOWN_MS) return null;
  if (previous.count >= FORCE_UPDATE_MAX_ATTEMPTS) return null;
  return { release: served, at: now, count: previous.count + 1 };
}

/**
 * O domínio canônico é www.airia.pro. O app instalado antigo abre em
 * airia.pro (sem www), onde o service worker velho serve a casca em cache
 * e o redirect do servidor nunca é visto — tela bege vazia quando os
 * chunks daquela casca já não existem. A saída é migrar: SW do apex se
 * aposenta e leva a cliente para o www, mesma rota.
 */
export function isApexHost(hostname: string): boolean {
  return hostname.trim().toLowerCase() === "airia.pro";
}

export function canonicalWwwUrl(url: string): string | null {
  try {
    const parsed = new URL(url);
    if (!isApexHost(parsed.hostname)) return null;
    parsed.hostname = "www.airia.pro";
    parsed.searchParams.delete(AIRIA_RELEASE_QUERY_PARAM);
    return parsed.href;
  } catch {
    return null;
  }
}
