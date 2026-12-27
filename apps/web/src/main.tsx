import React from "react";
import ReactDOM from "react-dom/client";
import { MotionConfig } from "framer-motion";
import { createBrowserRouter, RouterProvider } from "react-router-dom";
import { AuraStoreProvider } from "./features/aura/store";
import App from "./App";
import { ErrorBoundary } from "./components/ErrorBoundary";
import { ToastProvider } from "./components/Toast";
import "./styles/globals.css";
import "./styles/aura.css";
import "./styles/stitch-shell.css";
import "./styles/stitch-system.css";
import "./styles/redesign.css";
import "./i18n";
import { installSensoryButtons } from "./lib/sensory";
installSensoryButtons();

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
  navigator.serviceWorker.addEventListener("controllerchange", () => {
    if (reloadingForUpdate) return;
    // Trava só contra loop imediato (10s), não uma vez por sessão:
    // várias publicações no mesmo dia precisam trocar todas.
    const key = "airia-sw-reload-at";
    const last = Number(sessionStorage.getItem(key) || 0);
    if (Date.now() - last < 10_000) return;
    sessionStorage.setItem(key, String(Date.now()));
    reloadingForUpdate = true;
    window.location.reload();
  });
  // Força atualização: cliente antigo compara a release servida (sem cache)
  // com a embutida neste bundle. Divergiu = limpa caches e recarrega uma vez
  // por release alvo, sem depender de focus/intervalo do SW.
  void (async () => {
    try {
      const res = await fetch(`/release.json?t=${Date.now()}`, { cache: "no-store" });
      if (!res.ok) return;
      const { release } = await res.json() as { release?: string };
      const current = import.meta.env.VITE_APP_RELEASE?.trim();
      if (!release || !current || release === current) return;
      const guard = `airia-force-update-${release}`;
      if (sessionStorage.getItem(guard)) return;
      sessionStorage.setItem(guard, "1");
      if ("caches" in window) {
        const names = await caches.keys();
        await Promise.all(names.map((n) => caches.delete(n)));
      }
      const reg = await navigator.serviceWorker.getRegistration("/");
      await reg?.update().catch(() => {});
      const url = new URL(window.location.href);
      url.searchParams.set("__airia_release", release);
      window.location.replace(url.href);
    } catch { /* offline: segue com o que tem */ }
  })();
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

ReactDOM.createRoot(document.getElementById("root")!).render(
  <React.StrictMode>
    <ErrorBoundary>
      <RouterProvider router={router} />
    </ErrorBoundary>
  </React.StrictMode>
);
