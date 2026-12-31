import { describe, expect, it } from "vitest";
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import {
  getReleaseNavigationUrl,
  navigateClientsToRelease,
} from "./release-update";

describe("getReleaseNavigationUrl", () => {
  it("does not navigate a client that is already on the current release", () => {
    expect(
      getReleaseNavigationUrl(
        "https://airia.pro/home?__airia_release=release-2",
        "release-2",
      ),
    ).toBeNull();
  });

  it("adds the current release to an unidentified client", () => {
    expect(
      getReleaseNavigationUrl("https://airia.pro/home", "release-2"),
    ).toBe("https://airia.pro/home?__airia_release=release-2");
  });

  it("replaces an older release while preserving route, query and hash", () => {
    expect(
      getReleaseNavigationUrl(
        "https://airia.pro/aura?source=pwa&__airia_release=release-1#message",
        "release-2",
      ),
    ).toBe(
      "https://airia.pro/aura?source=pwa&__airia_release=release-2#message",
    );
  });

  it("disables forced navigation when the build id is empty", () => {
    expect(
      getReleaseNavigationUrl("https://airia.pro/home?source=pwa", "  "),
    ).toBeNull();
  });

  it("updates every eligible client even when one navigation rejects", async () => {
    const navigated: string[] = [];
    const clients = [
      {
        url: "https://airia.pro/home?__airia_release=release-1",
        navigate: async () => {
          throw new Error("client closed during activation");
        },
      },
      {
        url: "https://airia.pro/aura?source=pwa",
        navigate: async (url: string) => {
          navigated.push(url);
        },
      },
      {
        url: "https://airia.pro/planner?__airia_release=release-2",
        navigate: async () => {
          throw new Error("current client must not navigate");
        },
      },
    ];

    await expect(
      navigateClientsToRelease(clients, "release-2"),
    ).resolves.toBeUndefined();
    expect(navigated).toEqual([
      "https://airia.pro/aura?source=pwa&__airia_release=release-2",
    ]);
  });

  it("keeps deep links available offline without intercepting API navigation", () => {
    const serviceWorkerSource = readFileSync(
      resolve(process.cwd(), "src/sw.ts"),
      "utf8",
    );

    expect(serviceWorkerSource).toContain("createHandlerBoundToURL('index.html')");
    expect(serviceWorkerSource).toContain("new NavigationRoute");
    expect(serviceWorkerSource).toContain("denylist: [/^\\/api\\//, /^\\/release\\.json$/, /^\\/sw\\.js$/]");
    expect(serviceWorkerSource).toContain("await navigateClientsToRelease");
  });

  it("keeps the release-aware service worker as the only navigation authority", () => {
    const mainSource = readFileSync(
      resolve(process.cwd(), "src/main.tsx"),
      "utf8",
    );
    const viteConfigSource = readFileSync(
      resolve(process.cwd(), "vite.config.ts"),
      "utf8",
    );
    const serviceWorkerSource = readFileSync(
      resolve(process.cwd(), "src/sw.ts"),
      "utf8",
    );

    expect(mainSource).not.toContain("virtual:pwa-register");
    expect(mainSource).toContain("controllerchange");
    expect(mainSource).toContain("airia-sw-reload-at");
    expect(mainSource).toContain('updateViaCache: "none"');
    expect(mainSource).not.toContain("updateSW");
    expect(viteConfigSource).toContain("injectRegister: false");
    // Release única por build: env fixa antiga não pode prender o visual.
    expect(viteConfigSource).not.toContain("process.env.VITE_APP_RELEASE");
    expect(viteConfigSource).toContain("VERCEL_GIT_COMMIT_SHA");
    expect(serviceWorkerSource).toContain("caches.delete");
  });

  it("requires rollback, public gates and scoped immutable caching in production", () => {
    const deploySource = readFileSync(
      resolve(process.cwd(), "../../deploy/airia/deploy.sh"),
      "utf8",
    );
    const composeSource = readFileSync(
      resolve(process.cwd(), "../../deploy/airia/compose.yml"),
      "utf8",
    );
    const nginxSource = readFileSync(
      resolve(process.cwd(), "../../deploy/airia/nginx.conf"),
      "utf8",
    );

    expect(composeSource).toContain("image: airia-web:current");
    expect(composeSource).toContain("image: airia-backend:current");
    expect(deploySource).toContain("PREVIOUS_WEB_IMAGE=");
    expect(deploySource).toContain("PREVIOUS_BACKEND_IMAGE=");
    expect(deploySource).toContain("rollback_on_error()");
    expect(deploySource).toContain("trap rollback_on_error EXIT");
    expect(deploySource).toContain("DESTRUCTIVE_MIGRATION_PATTERN=");
    // A lista de rotas validadas cresce; o que não pode cair é a cobertura.
    // Casar a linha inteira travava a lista num tamanho fixo e quebrava a cada
    // rota nova — e a rota nova é justamente o que precisa de validação.
    for (const rota of ["/home", "/aura", "/sw.js", "/robots.txt", "/sitemap.xml", "/?lang=en"]) {
      expect(deploySource, `${rota} precisa ser validada no deploy`).toContain(rota);
    }
    expect(deploySource).toContain("for PUBLIC_PATH in");
    expect(deploySource).toContain("PUBLIC_SW=");
    expect(nginxSource).toContain("location ^~ /assets/");
    expect(nginxSource).toContain("location = /manifest.webmanifest");
    expect(nginxSource).toContain("location ^~ /icons/");
    expect(nginxSource).toContain("location ^~ /screenshots/");
    expect(nginxSource.match(/immutable/g)).toHaveLength(1);
  });
});

describe("planForceUpdateAttempt", () => {
  const now = 1_700_000_000_000;

  it("tenta na primeira divergência e ignora release igual", async () => {
    const { planForceUpdateAttempt } = await import("./release-update");
    expect(planForceUpdateAttempt("r2", "r1", null, now)).toEqual({
      release: "r2", at: now, count: 1,
    });
    expect(planForceUpdateAttempt("r1", "r1", null, now)).toBeNull();
    expect(planForceUpdateAttempt("", "r1", null, now)).toBeNull();
  });

  it("não prende o aparelho: tenta de novo depois do cooldown", async () => {
    const { planForceUpdateAttempt, FORCE_UPDATE_COOLDOWN_MS } =
      await import("./release-update");
    const first = { release: "r2", at: now, count: 1 };
    expect(planForceUpdateAttempt("r2", "r1", first, now + 1_000)).toBeNull();
    expect(
      planForceUpdateAttempt("r2", "r1", first, now + FORCE_UPDATE_COOLDOWN_MS),
    ).toEqual({ release: "r2", at: now + FORCE_UPDATE_COOLDOWN_MS, count: 2 });
  });

  it("para no teto, mas reseta horas depois e em release nova", async () => {
    const { planForceUpdateAttempt, FORCE_UPDATE_MAX_ATTEMPTS, FORCE_UPDATE_RESET_MS } =
      await import("./release-update");
    const capped = { release: "r2", at: now, count: FORCE_UPDATE_MAX_ATTEMPTS };
    expect(planForceUpdateAttempt("r2", "r1", capped, now + 120_000)).toBeNull();
    expect(
      planForceUpdateAttempt("r2", "r1", capped, now + FORCE_UPDATE_RESET_MS + 1),
    ).toMatchObject({ count: 1 });
    expect(planForceUpdateAttempt("r3", "r1", capped, now + 1_000)).toMatchObject({
      release: "r3", count: 1,
    });
  });

  it("main confere release ao retomar o app, sem trava de sessão", () => {
    const mainSource = readFileSync(
      resolve(process.cwd(), "src/main.tsx"),
      "utf8",
    );
    expect(mainSource).toContain("planForceUpdateAttempt");
    expect(mainSource).toContain("forceUpdateIfStale");
    expect(mainSource).not.toContain("airia-force-update-${release}");
    expect(mainSource).toContain("visibilitychange");
  });
});

describe("migração do apex para o www (tela bege vazia)", () => {
  it("reconhece o apex e monta a URL canônica na mesma rota", async () => {
    const { canonicalWwwUrl, isApexHost } = await import("./release-update");
    expect(isApexHost("airia.pro")).toBe(true);
    expect(isApexHost("www.airia.pro")).toBe(false);
    expect(canonicalWwwUrl("https://airia.pro/home?__airia_release=r1#x")).toBe(
      "https://www.airia.pro/home#x",
    );
    expect(canonicalWwwUrl("https://www.airia.pro/home")).toBeNull();
    expect(canonicalWwwUrl("não é url")).toBeNull();
  });

  it("SW do apex se aposenta e vigia de abertura não depende do bundle", () => {
    const swSource = readFileSync(resolve(process.cwd(), "src/sw.ts"), "utf8");
    expect(swSource).toContain("isApexHost(self.location.hostname)");
    expect(swSource).toContain("self.registration.unregister()");
    expect(swSource).toContain("canonicalWwwUrl(client.url)");

    const indexSource = readFileSync(resolve(process.cwd(), "index.html"), "utf8");
    expect(indexSource).toContain("airia-boot-watchdog");
    expect(indexSource).toContain('window.location.hostname === "airia.pro"');
    expect(indexSource).toContain("data-airia-booted");

    const mainSource = readFileSync(resolve(process.cwd(), "src/main.tsx"), "utf8");
    expect(mainSource).toContain("dataset.airiaBooted");

    // Casca completa no precache: sem o chunk vendor o shell não abre
    // consistente a partir do cache.
    const viteSource = readFileSync(resolve(process.cwd(), "vite.config.ts"), "utf8");
    expect(viteSource).toContain("/assets\\/(main|vendor)-/");
  });

  it("dependências num chunk vendor único, sem ciclo entre chunks", () => {
    // 30/12/2026: React separado (vendor-framework) + resto
    // (vendor-shared) gerou import circular entre os chunks;
    // framer-motion chamou React.createContext com React undefined e
    // o app abriu em tela bege vazia em navegador limpo.
    const viteSource = readFileSync(resolve(process.cwd(), "vite.config.ts"), "utf8");
    expect(viteSource).toContain('return "vendor";');
    expect(viteSource).not.toContain('return "vendor-framework";');
    expect(viteSource).not.toContain('return "vendor-shared";');
    expect(viteSource).not.toContain('return "vendor-supabase";');
    expect(viteSource).not.toContain('return "vendor-icons";');
  });
});
