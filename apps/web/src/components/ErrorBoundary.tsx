import { Component, ReactNode } from "react";
import { useTranslation } from "react-i18next";

interface Props {
  children: ReactNode;
  fallback?: ReactNode;
}

interface State {
  hasError: boolean;
  error: Error | null;
}

const CHUNK_RECOVERY_KEY = "airia-chunk-recovery-at";

export function isChunkLoadError(error: unknown): boolean {
  const message = error instanceof Error ? `${error.name} ${error.message}` : String(error ?? "");
  return /chunk|dynamically imported module|failed to fetch|loading css chunk|importing a module script failed|useContext|reading 'dispatcher'|invalid hook call/i.test(message);
}

export async function recoverFromStaleChunk(): Promise<void> {
  try {
    const last = Number(sessionStorage.getItem(CHUNK_RECOVERY_KEY) ?? 0);
    if (Date.now() - last < 60_000) return;
    sessionStorage.setItem(CHUNK_RECOVERY_KEY, String(Date.now()));
  } catch { return; }
  try {
    if ("caches" in window) {
      const keys = await caches.keys();
      await Promise.all(keys.map((key) => caches.delete(key)));
    }
    const registration = await navigator.serviceWorker?.getRegistration?.();
    await registration?.unregister().catch(() => undefined);
  } catch { /* segue para recarregar */ }
  // Bundle velho preso na origem sem www (SW antigo + assets novos = dois
  // Reacts): sair para a origem canônica limpa, sem SW nem cache herdados.
  if (window.location.hostname === "airia.pro") {
    window.location.replace(`https://www.airia.pro${window.location.pathname}${window.location.search}`);
    return;
  }
  window.location.reload();
}

function DefaultErrorFallback() {
  const { t } = useTranslation();

  return (
    <div
      style={{
        minHeight: "100vh",
        background: "var(--light-surface, #FEF8F6)", fontFamily: "'Nunito', sans-serif",
        display: "flex",
        alignItems: "center",
        justifyContent: "center",
        padding: "24px",
      }}
    >
      <div style={{ maxWidth: 360, width: "100%", padding: "32px 24px", textAlign: "center", borderRadius: 24, background: "#fff" }}>
        <div style={{ fontSize: 40, marginBottom: 12 }} aria-hidden="true">🌿</div>
        <p style={{ fontSize: 17, fontWeight: 700, color: "var(--text-primary, #1a1a1a)", marginBottom: 8 }}>
          {t("common.errorTitle")}
        </p>
        <p style={{ fontSize: 13, color: "var(--text-secondary, #666)", marginBottom: 24, lineHeight: 1.5 }}>
          {t("common.errorBody")}
        </p>
        <button
          className="btn-aura"
          style={{ background: "var(--cta-primary, #C98A9B)", color: "#fff", border: "none", width: "100%", minHeight: 52, borderRadius: 9999, fontWeight: 800, fontSize: 15, cursor: "pointer", padding: "14px 24px" }}
          onClick={() => { try { sessionStorage.removeItem(CHUNK_RECOVERY_KEY); } catch { /* ignore */ } void recoverFromStaleChunk(); }}
        >
          {t("common.errorRefresh")}
        </button>
        <button type="button" style={{ background: "transparent", color: "var(--cta-primary, #C98A9B)", border: "none", width: "100%", minHeight: 44, borderRadius: 9999, fontWeight: 700, fontSize: 14, cursor: "pointer", marginTop: 8 }} onClick={() => window.location.assign("/home")}>
          {t("common.errorHome")}
        </button>
      </div>
    </div>
  );
}

export class ErrorBoundary extends Component<Props, State> {
  constructor(props: Props) {
    super(props);
    this.state = { hasError: false, error: null };
  }

  static getDerivedStateFromError(error: Error): State {
    return { hasError: true, error };
  }

  componentDidCatch(error: Error, info: { componentStack: string }) {
    console.error("[ErrorBoundary]", error, info.componentStack);
    if (isChunkLoadError(error)) void recoverFromStaleChunk();
  }

  render() {
    if (this.state.hasError) {
      if (this.props.fallback) return this.props.fallback;

      return <DefaultErrorFallback />;
    }

    return this.props.children;
  }
}

/** errorElement do roteador: sem hooks (contexto pode ser de outra cópia do
 * React) e com recuperação automática de bundle velho. */
export class RouteErrorFallback extends Component {
  componentDidMount() { void recoverFromStaleChunk(); }
  render() {
    return (
      <div style={{ minHeight: "100vh", background: "#FEF8F6", fontFamily: "'Nunito', sans-serif", display: "flex", alignItems: "center", justifyContent: "center", padding: 24 }}>
        <div style={{ maxWidth: 360, width: "100%", padding: "32px 24px", textAlign: "center", borderRadius: 24, background: "#fff" }}>
          <p style={{ fontSize: 17, fontWeight: 700, marginBottom: 8 }}>Atualizando o Airia…</p>
          <p style={{ fontSize: 13, color: "#666", lineHeight: 1.5 }}>Uma versão nova chegou. Se não abrir sozinho, toque abaixo.</p>
          <button type="button" style={{ background: "#C98A9B", color: "#fff", border: "none", width: "100%", minHeight: 52, borderRadius: 9999, fontWeight: 800, fontSize: 15, cursor: "pointer", marginTop: 16 }}
            onClick={() => { try { sessionStorage.removeItem(CHUNK_RECOVERY_KEY); } catch { /* ignore */ } void recoverFromStaleChunk(); }}>
            Abrir o Airia
          </button>
        </div>
      </div>
    );
  }
}
