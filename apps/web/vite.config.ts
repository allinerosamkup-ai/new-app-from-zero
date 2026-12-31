import { defineConfig, type Plugin } from "vite";
import react from "@vitejs/plugin-react";
import { VitePWA } from "vite-plugin-pwa";
import path from "path";

// Release ÚNICA por build. VITE_APP_RELEASE fixa na Vercel (997cb37) fazia
// toda publicação parecer a mesma release: o SW novo via o cliente já na
// "mesma" release e não navegava — visual antigo preso. Ignorar a env.
const commitSha = (process.env.VERCEL_GIT_COMMIT_SHA || "").trim().slice(0, 12);
const appRelease = `${commitSha || "build"}-${Date.now().toString(36)}`;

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

// Public browser config only — NEVER read SUPABASE_SECRET_KEY or SERVICE_ROLE_KEY here.
const resolvedPublicSupabaseUrl =
  originFromUrl(process.env.VITE_SUPABASE_URL) ||
  originFromUrl(process.env.SUPABASE_URL) ||
  originFromUrl(process.env.EXPO_PUBLIC_SUPABASE_URL) ||
  originFromUrl(process.env.SUPABASE_JWKS_URL);

const resolvedPublicSupabaseKey =
  process.env.VITE_SUPABASE_PUBLISHABLE_KEY?.trim() ||
  process.env.VITE_SUPABASE_ANON_KEY?.trim() ||
  process.env.SUPABASE_PUBLISHABLE_KEY?.trim() ||
  process.env.SUPABASE_ANON_KEY?.trim() ||
  process.env.EXPO_PUBLIC_SUPABASE_ANON_KEY?.trim() ||
  "";

const releaseMetadataPlugin = (): Plugin => ({
  name: "airia-release-metadata",
  generateBundle() {
    this.emitFile({
      type: "asset",
      fileName: "release.json",
      source: `${JSON.stringify({ release: appRelease, builtAt: new Date().toISOString() })}\n`,
    });
  },
});

export default defineConfig({
  envDir: path.resolve(__dirname, "../.."),
  plugins: [
    react(),
    releaseMetadataPlugin(),
    VitePWA({
      strategies: 'injectManifest',
      srcDir: 'src',
      filename: 'sw.ts',
      injectRegister: false,
      // O SW navega clientes antigos para a release exata. O modo automático
      // também recarregaria no evento activated e poderia disputar essa navegação.
      registerType: 'prompt',
      includeAssets: ['mascot/phases/airia-orbital-stable@640.webp'],
      manifest: {
        id: '/',
        name: 'Airia — Manifestação pelo seu estado',
        short_name: 'Airia',
        lang: 'pt-BR',
        dir: 'ltr',
        description: 'Manifestação pelo seu estado: o algoritmo lê humor, energia e sono; a IA traduz e direciona o dia entre flow e queda energética.',
        theme_color: '#FDF9F5',
        background_color: '#FDF9F5',
        display: 'standalone',
        display_override: ['window-controls-overlay', 'standalone', 'minimal-ui'],
        orientation: 'portrait',
        scope: '/',
        start_url: '/?source=pwa',
        prefer_related_applications: false,
        categories: ['health', 'lifestyle', 'productivity'],
        icons: [
          {
            src: '/mascot/phases/airia-orbital-stable@640.webp',
            sizes: '640x640',
            type: 'image/webp',
            purpose: 'any maskable',
          },
          {
            src: '/icons/icon.svg',
            sizes: 'any',
            type: 'image/svg+xml',
            purpose: 'any',
          },
        ],
        shortcuts: [
          {
            name: 'Hoje',
            short_name: 'Hoje',
            description: 'Ver seu estado, seu flow e o próximo passo do dia',
            url: '/home',
            icons: [{ src: '/icons/icon.svg', sizes: '192x192' }]
          },
          {
            name: 'Check-in',
            short_name: 'Check-in',
            description: 'Fazer meu check-in de humor e energia',
            url: '/checkin',
            icons: [{ src: '/icons/icon.svg', sizes: '192x192' }]
          },
          {
            name: 'Diário',
            short_name: 'Diário',
            description: 'Conversar com a Airia no Journal',
            url: '/journal',
            icons: [{ src: '/icons/icon.svg', sizes: '192x192' }]
          },
          {
            name: 'Padrões',
            short_name: 'Padrões',
            description: 'Explorar padrões a partir dos seus check-ins',
            url: '/insights',
            icons: [{ src: '/icons/icon.svg', sizes: '192x192' }]
          }
        ],
        screenshots: [
          { src: '/screenshots/home-page.png', sizes: '390x844', type: 'image/png', form_factor: 'narrow', label: 'Home — Manifestação pelo seu estado' },
          { src: '/screenshots/checkin-page.png', sizes: '390x844', type: 'image/png', form_factor: 'narrow', label: 'Check-in Diário' },
          { src: '/screenshots/insights-page.png', sizes: '390x844', type: 'image/png', form_factor: 'narrow', label: 'Analytics & Insights' },
          { src: '/screenshots/aura-page.png', sizes: '390x844', type: 'image/png', form_factor: 'narrow', label: 'Airia — próximo passo' },
        ],
      },
      injectManifest: {
        globPatterns: ['**/*.{js,css,html,ico,png,svg,woff2}'],
        // Precache só do shell: rotas entram sob demanda (runtime), não
        // 1,9MB de uma vez na primeira abertura.
        manifestTransforms: [
          (entries: Array<{ url: string; revision?: string | null; size?: number }>) => ({
            manifest: [...new Map(entries.filter((e) =>
              e.url === 'index.html' ||
              /assets\/(main|vendor-framework|vendor-supabase|vendor-shared)-/.test(e.url) ||
              e.url.endsWith('.css') ||
              e.url.startsWith('icons/'),
            ).map((e) => [e.url, e] as const)).values()],
            warnings: [],
          }),
        ],
      },
    }),
  ],
  define: {
    "import.meta.env.VITE_APP_RELEASE": JSON.stringify(appRelease),
    ...(resolvedPublicSupabaseUrl
      ? { "import.meta.env.VITE_SUPABASE_URL": JSON.stringify(resolvedPublicSupabaseUrl) }
      : {}),
    ...(resolvedPublicSupabaseKey
      ? { "import.meta.env.VITE_SUPABASE_PUBLISHABLE_KEY": JSON.stringify(resolvedPublicSupabaseKey) }
      : {}),
  },
  resolve: {
    alias: {
      "@": path.resolve(__dirname, "./src"),
    },
  },
  optimizeDeps: {
    entries: ['index.html'],
  },
  build: {
    rollupOptions: {
      input: {
        main: path.resolve(__dirname, 'index.html'),
      },
      output: {
        manualChunks(id) {
          if (!id.includes("node_modules")) {
            return;
          }

          if (
            id.includes("react-router") ||
            id.includes("\\react\\") ||
            id.includes("\\react-dom\\") ||
            id.includes("/react/") ||
            id.includes("/react-dom/") ||
            id.includes("scheduler")
          ) {
            return "vendor-framework";
          }

          if (id.includes("@supabase/") || id.includes("tslib")) {
            return "vendor-supabase";
          }

          if (id.includes("lucide-react")) {
            return "vendor-icons";
          }

          return "vendor-shared";
        },
      },
    },
  },
  server: {
    host: "0.0.0.0",
    port: Number(process.env.PORT) || 3000,
    strictPort: true,
    allowedHosts: true,
    hmr: process.env.DISABLE_HMR === "true" ? false : undefined,
  }
});
