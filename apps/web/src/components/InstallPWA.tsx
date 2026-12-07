import { useEffect, useState } from "react";
import type { CSSProperties } from "react";
import { useLocation } from "react-router-dom";
import { trackInstallConversion } from "../lib/meta-pixel";
import { useLocalizedCopy } from "../i18n";
import { trackEvent } from "../lib/track";

interface BeforeInstallPromptEvent extends Event {
  prompt(): Promise<void>;
  userChoice: Promise<{ outcome: "accepted" | "dismissed" }>;
}

const DISMISS_KEY = "pwa-install-dismissed-at";
const DISMISS_TTL_DAYS = 21;
const AUTO_HIDE_MS = 12000;

type Platform = "ios" | "android" | "desktop";

function detectPlatform(): Platform {
  if (typeof navigator === "undefined") return "desktop";
  const ua = navigator.userAgent.toLowerCase();
  if (/iphone|ipad|ipod/.test(ua)) return "ios";
  // iPad com iOS 13+ se identifica como Mac com touch
  if (/macintosh/.test(ua) && navigator.maxTouchPoints > 1) return "ios";
  if (/android/.test(ua)) return "android";
  return "desktop";
}

type StandaloneNavigator = Navigator & { standalone?: boolean };

function isStandalonePwa(): boolean {
  if (typeof window === "undefined") return false;
  return (
    window.matchMedia("(display-mode: standalone)").matches ||
    (window.navigator as StandaloneNavigator).standalone === true
  );
}

function isFreshDismiss(): boolean {
  const raw = localStorage.getItem(DISMISS_KEY);
  if (!raw) return false;
  const at = Number(raw);
  if (!Number.isFinite(at) || !at) return false;
  const ageDays = (Date.now() - at) / 86400000;
  return ageDays < DISMISS_TTL_DAYS;
}

/**
 * Convite de instalação pontual. Android só oferece o diálogo nativo do navegador;
 * iOS explica a ação nativa "Adicionar à Tela de Início". Nunca aparece na Splash,
 * nem volta a cada sessão depois de ser visto ou dispensado.
 */
export function InstallPWA() {
  const l = useLocalizedCopy();
  const location = useLocation();
  const [show, setShow] = useState(false);
  const [installEvent, setInstallEvent] = useState<BeforeInstallPromptEvent | null>(null);
  const [sheet, setSheet] = useState<Platform | null>(null);

  useEffect(() => {
    if (typeof window === "undefined") return;
    if (isStandalonePwa()) return;
    const platform = detectPlatform();
    const isProductRoute = ["/home", "/goals", "/journal", "/insights", "/aura", "/preferences", "/jornada", "/captures"]
      .some((route) => location.pathname === route || location.pathname.startsWith(`${route}/`));
    if (!isProductRoute || platform === "desktop" || isFreshDismiss()) return;

    const handler = (e: Event) => {
      e.preventDefault();
      // Em Android, a única ação principal é o próprio prompt do navegador.
      // Se ele não estiver disponível, não simulamos um botão de instalação.
      if (platform === "android") {
        setInstallEvent(e as BeforeInstallPromptEvent);
        setShow(true);
      }
    };
    const installedHandler = () => {
      localStorage.setItem(DISMISS_KEY, String(Date.now()));
      setInstallEvent(null);
      setShow(false);
      setSheet(null);
      trackInstallConversion("standalone_open");
      trackEvent("app_installed_pwa", { platform });
    };
    window.addEventListener("beforeinstallprompt", handler);
    window.addEventListener("appinstalled", installedHandler);

    // A Apple não expõe um prompt programável: uma explicação curta e dispensável
    // aponta para o controle nativo do Safari, uma vez a cada intervalo.
    if (platform === "ios") setShow(true);

    return () => {
      window.removeEventListener("beforeinstallprompt", handler);
      window.removeEventListener("appinstalled", installedHandler);
    };
  }, [location.pathname]);

  useEffect(() => {
    if (!show || typeof window === "undefined") return;
    const autoHideTimer = window.setTimeout(() => {
      setShow(false);
      localStorage.setItem(DISMISS_KEY, String(Date.now()));
    }, AUTO_HIDE_MS);
    return () => window.clearTimeout(autoHideTimer);
  }, [show]);

  if (!show) return null;

  const platform = detectPlatform();

  const handleInstall = async () => {
    // Se o Chrome capturou o evento, usa o diálogo nativo do sistema
    if (installEvent && installEvent.prompt) {
      try {
        await installEvent.prompt();
        const { outcome } = await installEvent.userChoice;
        setInstallEvent(null);
        if (outcome === "accepted") {
          trackInstallConversion("pwa_prompt");
          trackEvent("app_installed_pwa", { platform });
          setShow(false);
        }
        return;
      } catch {
        // Se o prompt nativo falhar, cai pra instruções
      }
    }
    // iOS não oferece prompt programável; abre somente a explicação do gesto nativo.
    trackInstallConversion("manual_instructions");
    setSheet(platform);
  };

  const handleDismiss = () => {
    localStorage.setItem(DISMISS_KEY, String(Date.now()));
    setShow(false);
  };

  return (
    <>
      <div style={bannerStyle}>
        <style>{`
          @keyframes pwaSlideDown {
            from { transform: translate(-50%, -120%); opacity: 0; }
            to { transform: translate(-50%, 0); opacity: 1; }
          }
        `}</style>
        <img
          src="/icons/icon-192.png"
          alt=""
          style={{ width: 38, height: 38, borderRadius: 9, flexShrink: 0 }}
        />
        <div style={{ flex: 1, minWidth: 0 }}>
          <div style={titleStyle}>{platform === "ios" ? l("Adicionar à Tela de Início", "Add to Home Screen") : l("Instalar Airia", "Install Airia")}</div>
          <div style={subtitleStyle}>{l("Convite exibido só de vez em quando", "Shown only occasionally")}</div>
        </div>
        <button onClick={handleInstall} style={installButtonStyle}>
          {platform === "ios" ? l("Ver como", "How to") : l("Instalar", "Install")}
        </button>
        <button onClick={handleDismiss} style={dismissButtonStyle} aria-label={l("Fechar", "Close")}>
          ✕
        </button>
      </div>

      {sheet === "ios" && <IosInstallSheet onClose={() => setSheet(null)} />}
      {sheet === "android" && <AndroidInstallSheet onClose={() => setSheet(null)} />}
      {sheet === "desktop" && <DesktopInstallSheet onClose={() => setSheet(null)} />}
    </>
  );
}

function IosInstallSheet({ onClose }: { onClose: () => void }) {
  const l = useLocalizedCopy();
  return (
    <SheetWrapper onClose={onClose} title={l("Instalar no iPhone/iPad", "Install on iPhone/iPad")}>
      <ol style={stepsListStyle}>
        <li style={stepItemStyle}>
          <span style={stepNumStyle}>1</span>
          <span>
            {l("Abra esta página no", "Open this page in")} <strong>Safari</strong> {l("(outros navegadores não permitem).", "(other browsers are not supported).")}
          </span>
        </li>
        <li style={stepItemStyle}>
          <span style={stepNumStyle}>2</span>
          <span>
            {l("Toque no ícone de", "Tap the")} <strong>{l("Compartilhar", "Share")}</strong> <span style={{ fontSize: 16 }}>⎙</span> {l("na barra inferior.", "icon in the bottom toolbar.")}
          </span>
        </li>
        <li style={stepItemStyle}>
          <span style={stepNumStyle}>3</span>
          <span>
            {l("Role e toque em", "Scroll and tap")} <strong>{l('"Adicionar à Tela de Início"', '"Add to Home Screen"')}</strong>.
          </span>
        </li>
        <li style={stepItemStyle}>
          <span style={stepNumStyle}>4</span>
          <span>
            {l("Confirme tocando em", "Confirm by tapping")} <strong>{l('"Adicionar"', '"Add"')}</strong> {l("no canto superior direito.", "in the upper-right corner.")}
          </span>
        </li>
      </ol>
    </SheetWrapper>
  );
}

function AndroidInstallSheet({ onClose }: { onClose: () => void }) {
  const l = useLocalizedCopy();
  return (
    <SheetWrapper onClose={onClose} title={l("Instalar no Android", "Install on Android")}>
      <ol style={stepsListStyle}>
        <li style={stepItemStyle}>
          <span style={stepNumStyle}>1</span>
          <span>
            {l("Toque no", "Tap the")} <strong>{l("menu ⋮", "⋮ menu")}</strong> {l("no canto superior direito do navegador.", "in the upper-right corner of the browser.")}
          </span>
        </li>
        <li style={stepItemStyle}>
          <span style={stepNumStyle}>2</span>
          <span>
            {l("Toque em", "Tap")} <strong>{l('"Instalar app"', '"Install app"')}</strong> {l("ou", "or")} <strong>{l('"Adicionar à tela inicial"', '"Add to Home Screen"')}</strong>.
          </span>
        </li>
        <li style={stepItemStyle}>
          <span style={stepNumStyle}>3</span>
          <span>{l("Confirme tocando em", "Confirm by tapping")} <strong>{l('"Instalar"', '"Install"')}</strong>.</span>
        </li>
      </ol>
      <p style={{ margin: "12px 0 0", fontSize: 12, color: "#7C6D68", lineHeight: 1.4 }}>
        {l("Funciona em Chrome, Edge e Samsung Internet.", "Works in Chrome, Edge, and Samsung Internet.")}
      </p>
    </SheetWrapper>
  );
}

function DesktopInstallSheet({ onClose }: { onClose: () => void }) {
  const l = useLocalizedCopy();
  return (
    <SheetWrapper onClose={onClose} title={l("Instalar no computador", "Install on computer")}>
      <p style={{ margin: 0, fontSize: 14, color: "#37453D", lineHeight: 1.5 }}>
        {l("No Chrome ou Edge, procure o ícone de instalação", "In Chrome or Edge, look for the install icon")} <strong>⊕</strong> {l("no canto direito da barra de endereço e clique em", "on the right side of the address bar and click")} <strong>{l('"Instalar"', '"Install"')}</strong>.
      </p>
      <p style={{ margin: "12px 0 0", fontSize: 12, color: "#7C6D68" }}>
        {l("Se não aparecer, abra o menu", "If it does not appear, open the menu")} <strong>⋮</strong> → <strong>{l("Instalar Airia", "Install Airia")}</strong>.
      </p>
    </SheetWrapper>
  );
}

function SheetWrapper({
  children,
  onClose,
  title,
}: {
  children: React.ReactNode;
  onClose: () => void;
  title: string;
}) {
  const l = useLocalizedCopy();
  return (
    <>
      <div onClick={onClose} style={backdropStyle} />
      <div style={sheetStyle}>
        <button type="button" onClick={onClose} style={closeButtonStyle} aria-label={l("Fechar", "Close")}>
          ✕
        </button>
        <div style={{ display: "flex", alignItems: "center", gap: 10, marginBottom: 4 }}>
          <img
            src="/icons/icon-192.png"
            alt="Airia"
            style={{ width: 36, height: 36, borderRadius: 8 }}
          />
          <div>
            <p style={{ margin: 0, fontSize: 15, fontWeight: 800, color: "#37453D" }}>{title}</p>
            <p style={{ margin: 0, fontSize: 12, color: "#7C6D68" }}>{l("Adicionar à tela inicial", "Add to Home Screen")}</p>
          </div>
        </div>
        {children}
      </div>
    </>
  );
}

const bannerStyle: CSSProperties = {
  position: "fixed",
  top: "calc(env(safe-area-inset-top, 0px) + 12px)",
  left: "50%",
  transform: "translateX(-50%)",
  width: "calc(100% - 24px)",
  maxWidth: "440px",
  background: "rgba(255, 255, 255, 0.96)",
  backdropFilter: "blur(24px)",
  WebkitBackdropFilter: "blur(24px)",
  border: "1px solid rgba(150, 170, 155, 0.18)",
  borderRadius: 14,
  padding: "10px 12px",
  boxShadow: "0 10px 32px rgba(0, 0, 0, 0.10)",
  display: "flex",
  alignItems: "center",
  gap: 10,
  zIndex: 10000,
  animation: "pwaSlideDown 0.4s cubic-bezier(0.16, 1, 0.3, 1)",
};

const titleStyle: CSSProperties = {
  fontSize: 13,
  fontWeight: 700,
  color: "#37453D",
  lineHeight: 1.2,
  whiteSpace: "nowrap",
  overflow: "hidden",
  textOverflow: "ellipsis",
};

const subtitleStyle: CSSProperties = {
  fontSize: 11,
  color: "#8B7B77",
  lineHeight: 1.3,
  marginTop: 1,
  whiteSpace: "nowrap",
  overflow: "hidden",
  textOverflow: "ellipsis",
};

const installButtonStyle: CSSProperties = {
  background: "var(--phase-accent-solid)",
  color: "#fff",
  border: "none",
  borderRadius: 8,
  padding: "7px 12px",
  fontSize: 12,
  fontWeight: 700,
  cursor: "pointer",
  whiteSpace: "nowrap",
  flexShrink: 0,
  boxShadow: "0 6px 14px var(--phase-aura-glow)",
};

const dismissButtonStyle: CSSProperties = {
  background: "transparent",
  border: "none",
  color: "#A8B8AE",
  cursor: "pointer",
  padding: 4,
  fontSize: 14,
  lineHeight: 1,
  flexShrink: 0,
};

const backdropStyle: CSSProperties = {
  position: "fixed",
  inset: 0,
  background: "rgba(0, 0, 0, 0.4)",
  zIndex: 10001,
  backdropFilter: "blur(2px)",
};

const sheetStyle: CSSProperties = {
  position: "fixed",
  bottom: 0,
  left: "50%",
  transform: "translateX(-50%)",
  width: "min(100%, 480px)",
  background: "#FEFEFE",
  borderRadius: "20px 20px 0 0",
  padding: "24px 20px calc(env(safe-area-inset-bottom, 0px) + 24px)",
  zIndex: 10002,
  boxShadow: "0 -8px 40px rgba(17, 24, 39, 0.14)",
};

const closeButtonStyle: CSSProperties = {
  position: "absolute",
  top: 14,
  right: 14,
  background: "rgba(17, 24, 39, 0.06)",
  border: "none",
  borderRadius: "50%",
  width: 30,
  height: 30,
  display: "flex",
  alignItems: "center",
  justifyContent: "center",
  cursor: "pointer",
  color: "#6B5B57",
  fontSize: 14,
};

const stepsListStyle: CSSProperties = {
  listStyle: "none",
  margin: "16px 0 0",
  padding: 0,
  display: "flex",
  flexDirection: "column",
  gap: 12,
};

const stepItemStyle: CSSProperties = {
  display: "flex",
  alignItems: "flex-start",
  gap: 10,
  fontSize: 14,
  color: "#37453D",
  lineHeight: 1.5,
};

const stepNumStyle: CSSProperties = {
  minWidth: 22,
  height: 22,
  borderRadius: "50%",
  background: "var(--phase-accent-solid)",
  color: "#fff",
  fontSize: 12,
  fontWeight: 800,
  display: "flex",
  alignItems: "center",
  justifyContent: "center",
  marginTop: 1,
  flexShrink: 0,
};
