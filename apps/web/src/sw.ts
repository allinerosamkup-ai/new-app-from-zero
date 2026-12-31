/// <reference lib="webworker" />
import { cacheNames, clientsClaim } from 'workbox-core';
import {
  cleanupOutdatedCaches,
  createHandlerBoundToURL,
  precacheAndRoute,
} from 'workbox-precaching';
import { NavigationRoute, registerRoute } from 'workbox-routing';
import { CacheFirst } from 'workbox-strategies';
import { ExpirationPlugin } from 'workbox-expiration';
import { canonicalWwwUrl, isApexHost, navigateClientsToRelease } from './features/pwa/release-update';
import { FEATURES, FEATURE_FALLBACK_ROUTE } from './config/features';

declare const self: ServiceWorkerGlobalScope;

/** Para onde o clique na notificação leva. Segue a chave do produto. */
const NOTIFICATION_TARGET = FEATURES.planner ? '/planner' : FEATURE_FALLBACK_ROUTE;

const appRelease = import.meta.env.VITE_APP_RELEASE?.trim() ?? '';

type AiriaNotificationData = {
  blockId?: string;
  url?: string;
};

self.skipWaiting();
clientsClaim();

// Apex (airia.pro sem www) não é mais casa do app: o canônico é o www.
// SW antigo instalado nessa origem servia a casca em cache, o redirect do
// servidor nunca era visto e, com os chunks daquela casca já apagados do
// deploy novo, a abertura caía numa tela bege vazia. Aqui o SW do apex se
// aposenta: não precacheia, não intercepta navegação, apaga os caches,
// desregistra e leva as clientes abertas para o www na mesma rota.
const isApex = isApexHost(self.location.hostname);

if (!isApex) {
  cleanupOutdatedCaches();
  precacheAndRoute(self.__WB_MANIFEST);
  registerRoute(new NavigationRoute(createHandlerBoundToURL('index.html'), {
    denylist: [/^\/api\//, /^\/release\.json$/, /^\/sw\.js$/],
  }));
}

/**
 * Mascote: cache depois de exibido, nunca no precache.
 *
 * `globPatterns` não inclui `webp` de propósito — as 16 imagens somam ~420 KB e
 * ninguém precisa das oito fases baixadas para ver a primeira tela. Aqui elas
 * entram no cache na primeira exibição, o que resolve o offline sem cobrar nada
 * na instalação. A imagem é decorativa: falhar offline antes do primeiro acesso
 * não esconde informação, porque o nome da fase está sempre em texto.
 */
if (!isApex) registerRoute(
  ({ url }) => url.pathname.startsWith('/mascot/phases/'),
  new CacheFirst({
    cacheName: 'airia-mascot-v1',
    plugins: [new ExpirationPlugin({ maxEntries: 20, maxAgeSeconds: 60 * 60 * 24 * 90 })],
  }),
);

self.addEventListener('install', () => {
  void self.skipWaiting();
});

self.addEventListener('activate', (event) => {
  event.waitUntil((async () => {
    if (isApex) {
      const names = await caches.keys();
      await Promise.all(names.map((name) => caches.delete(name)));
      await self.registration.unregister().catch(() => undefined);
      const clients = await self.clients.matchAll({
        type: 'window',
        includeUncontrolled: true,
      }) as WindowClient[];
      await Promise.allSettled(
        clients.map((client) => {
          const target = canonicalWwwUrl(client.url);
          return target ? client.navigate(target) : Promise.resolve();
        }),
      );
      return;
    }
    // Limpa TODOS os caches antigos, mantendo só o precache desta release
    // e o cache do mascote. Sem isso, CSS/JS de releases anteriores
    // sobrevivem e a barra antiga volta.
    const keep = new Set([cacheNames.precache, 'airia-mascot-v1']);
    const names = await caches.keys();
    await Promise.all(names.filter((name) => !keep.has(name)).map((name) => caches.delete(name)));
    await self.clients.claim();
    if (!appRelease) return;
    const clients = await self.clients.matchAll({
      type: 'window',
      includeUncontrolled: true,
    }) as WindowClient[];

    await navigateClientsToRelease(clients, appRelease);
  })());
});

// Handle push events
self.addEventListener('push', (event) => {
  if (!event.data) return;
  let payload: {
    title?: string;
    body?: string;
    url?: string;
    tag?: string;
    blockId?: string;
    actions?: Array<{ action: string; title: string }>;
  } = {};
  try { payload = event.data.json(); } catch { payload = { title: 'Airia', body: event.data.text() }; }

  const title = payload.title || 'Airia';
  const tag = payload.tag || 'airia-push';

  // renotify/timestamp/actions são válidos no spec mas ainda fora do lib.dom; estendemos o tipo.
  const options: NotificationOptions & {
    renotify?: boolean;
    timestamp?: number;
    actions?: Array<{ action: string; title: string }>;
  } = {
    body: payload.body || '',
    icon: '/icons/icon-192.png',
    badge: '/icons/icon-192.png',
    tag,
    data: { url: payload.url || '/', blockId: payload.blockId },
    requireInteraction: false,
    renotify: true,
    timestamp: Date.now(),
  };

  // Adiciona botões de ação se o payload trouxer
  if (payload.actions?.length) {
    options.actions = payload.actions;
  }

  event.waitUntil(
    self.registration.getNotifications({ tag })
      .then((notifications) => {
        notifications.forEach((n) => n.close());
        return self.registration.showNotification(title, options);
      }),
  );
});

// Handle notification click (tap no body ou em um botão de ação)
self.addEventListener('notificationclick', (event: NotificationEvent) => {
  event.notification.close();

  const notificationData = event.notification.data as AiriaNotificationData | undefined;
  const action = event.action || '';
  const blockId = notificationData?.blockId;
  const url = notificationData?.url || '/';

  // Para ações done/started/help: postMessage ao cliente ativo (que tem o token de auth)
  // e navega para /planner
  if (blockId && (action === 'done' || action === 'started' || action === 'help')) {
    event.waitUntil(
      self.clients.matchAll({ type: 'window', includeUncontrolled: true })
        .then((matchedClients) => {
          const clients = matchedClients.filter((client): client is WindowClient => client.type === 'window');
          const message = { type: 'NOTIFICATION_ACTION', action, blockId };

          // Envia para todos os clientes abertos
          clients.forEach((client) => client.postMessage(message));

          // Navega para dar feedback visual. Com o Planner desligado o destino
          // é a Home — notificação não pode abrir tela que saiu do produto.
          const target = clients.find((client) => client.url.includes(NOTIFICATION_TARGET) || client.focused);
          if (target) return target.focus();
          return self.clients.openWindow(NOTIFICATION_TARGET);
        }),
    );
    return;
  }

  // Clique simples no corpo da notificação: abre/foca a URL
  event.waitUntil(
    self.clients.matchAll({ type: 'window', includeUncontrolled: true })
      .then((matchedClients) => {
        const clients = matchedClients.filter((client): client is WindowClient => client.type === 'window');
        const existing = clients.find((client) => client.url.includes(url) || url === '/');
        if (existing) return existing.focus();
        return self.clients.openWindow(url);
      }),
  );
});
