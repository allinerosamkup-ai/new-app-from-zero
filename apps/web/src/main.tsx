import React from "react";
import ReactDOM from "react-dom/client";
import { MotionConfig } from "framer-motion";
import { createBrowserRouter, RouterProvider } from "react-router-dom";
import { AuraStoreProvider } from "./features/aura/store";
import App from "./App";
import { ErrorBoundary, RouteErrorFallback, recoverFromStaleChunk } from "./components/ErrorBoundary";
import { ToastProvider } from "./components/Toast";
import "./styles/globals.css";
import "./styles/aura.css";
import "./styles/stitch-shell.css";
import "./styles/stitch-system.css";
import "./styles/redesign.css";
import "./i18n";
import { installSensoryButtons } from "./lib/sensory";
import {
  parseForceUpdateAttempt,
  planForceUpdateAttempt,
} from "./features/pwa/release-update";
installSensoryButtons();
// Chunk de release anterior (cache/SW velho): recupera em vez de crashar.
window.addEventListener("vite:preloadError", (event) => {
  event.preventDefault();
  void recoverFromStaleChunk();
});

// O roteador é criado UMA VEZ, fora da árvore React, com o histórico do
// navegador como única autoridade de navegação. Componentes que re-montam
// (transições de página com `key={pathname}`) herdam o mesmo contexto de
// roteamento, sem risco de o listener de história se desconectar do estado.
// Marcador de release: a validação na VPS usa este valor para distinguir o
// Data Router do `BrowserRouter` histórico e das rotas internas de App.tsx.
const AIRIA_ROUTER_BUILD_MARKER = "airia-data-router-v1";
document.documentElement.dataset.airiaRouter = AIRIA_ROUTER_BUILD_MARKER;
const router = createBrowserRouter([
  {
    path: "*",
    errorElement: <RouteErrorFallback />,
    element: (
      <MotionConfig reducedMotion="user">
        <AuraStoreProvider>
          <ToastProvider>
            <App />
          </ToastProvider>
        </AuraStoreProvider>
      </MotionConfig>
    ),
  },
]);

// O service worker é a única autoridade de navegação entre releases. A página
// apenas registra e procura atualizações, evitando uma segunda navegação.
if (import.meta.env.PROD && typeof window !== "undefined" && "serviceWorker" in navigator) {
  let reloadingForUpdate = false;
  const reloadForUpdate = () => {
    if (reloadingForUpdate) return;
    reloadingForUpdate = true;
    sessionStorage.setItem("airia-sw-reload-at", String(Date.now()));
    window.location.reload();
  };
  navigator.serviceWorker.addEventListener("controllerchange", () => {
    if (reloadingForUpdate) return;
    // Trava só contra loop imediato (10s): se cair dentro da janela, agenda
    // o reload em vez de descartar — descartar prendia o app na release velha.
    const last = Number(sessionStorage.getItem("airia-sw-reload-at") || 0);
    const wait = 10_000 - (Date.now() - last);
    if (wait > 0) {
      window.setTimeout(reloadForUpdate, wait);
      return;
    }
    reloadForUpdate();
  });

  // Força atualização: cliente antigo compara a release servida (sem cache)
  // com a embutida neste bundle. Roda na abertura E a cada retorno ao app
  // (PWA retomado do fundo não recarrega a página). A trava é por tempo com
  // teto de tentativas — nunca "uma vez por sessão", que prendia o aparelho.
  let forceUpdateRunning = false;
  const forceUpdateIfStale = async () => {
    if (forceUpdateRunning || document.visibilityState !== "visible") return;
    forceUpdateRunning = true;
    try {
      const res = await fetch(`/release.json?t=${Date.now()}`, { cache: "no-store" });
      if (!res.ok) return;
      const { release } = await res.json() as { release?: string };
      const current = import.meta.env.VITE_APP_RELEASE?.trim() ?? "";
      const storageKey = "airia-force-update-attempt";
      const attempt = planForceUpdateAttempt(
        release ?? "",
        current,
        parseForceUpdateAttempt(localStorage.getItem(storageKey)),
        Date.now(),
      );
      if (!attempt || !release) return;
      localStorage.setItem(storageKey, JSON.stringify(attempt));

      const reg = await navigator.serviceWorker.getRegistration("/");
      await reg?.update().catch(() => {});
      // Espera o SW novo ATIVAR antes de navegar: navegar no meio da troca
      // era servido pelo SW velho com o precache já apagado e caía de volta
      // no bundle antigo.
      const incoming = reg?.installing ?? reg?.waiting;
      if (incoming && incoming.state !== "activated") {
        await new Promise<void>((resolve) => {
          const timeout = window.setTimeout(resolve, 8_000);
          incoming.addEventListener("statechange", () => {
            if (incoming.state === "activated" || incoming.state === "redundant") {
              window.clearTimeout(timeout);
              resolve();
            }
          });
        });
      }
      // Da segunda tentativa em diante, o caminho normal já falhou neste
      // aparelho: limpa caches e desregistra o SW para a próxima navegação
      // vir direto da rede. O registro é refeito na abertura seguinte.
      if (attempt.count >= 2) {
        if ("caches" in window) {
          const names = await caches.keys();
          await Promise.all(names.map((n) => caches.delete(n)));
        }
        await reg?.unregister().catch(() => {});
      }
      const url = new URL(window.location.href);
      url.searchParams.set("__airia_release", release);
      window.location.replace(url.href);
    } catch { /* offline: segue com o que tem */ } finally {
      forceUpdateRunning = false;
    }
  };
  void forceUpdateIfStale();
  window.addEventListener("focus", () => void forceUpdateIfStale());
  document.addEventListener("visibilitychange", () => void forceUpdateIfStale());
  window.setInterval(() => void forceUpdateIfStale(), 15 * 60 * 1000);

  void navigator.serviceWorker
    .register("/sw.js", { scope: "/", updateViaCache: "none" })
    .then((registration) => {
      const checkForUpdate = () => {
        if (document.visibilityState === "visible") {
          void registration.update().catch((error) => {
            console.error("SW Update Error:", error);
          });
        }
      };
      checkForUpdate();
      window.addEventListener("focus", checkForUpdate);
      document.addEventListener("visibilitychange", checkForUpdate);
      window.setInterval(checkForUpdate, 15 * 60 * 1000);
    })
    .catch((error) => {
      console.error("SW Registration Error:", error);
    });
}

document.documentElement.dataset.airiaBooted = "1";
ReactDOM.createRoot(document.getElementById("root")!).render(
  <React.StrictMode>
    <ErrorBoundary>
      <RouterProvider router={router} />
    </ErrorBoundary>
  </React.StrictMode>
);
