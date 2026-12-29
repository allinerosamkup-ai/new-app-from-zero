import { useEffect, useState } from "react";
import { CheckCircle2, Download, Smartphone, X } from "lucide-react";
import type { CSSProperties, ReactNode } from "react";
import { trackInstallConversion } from "../lib/meta-pixel";
import { useLocalizedCopy } from "../i18n";

type Platform = "ios" | "android" | "desktop";

type BeforeInstallPromptEvent = Event & {
  prompt: () => Promise<void>;
  userChoice: Promise<{ outcome: "accepted" | "dismissed" }>;
};

function detectPlatform(): Platform {
  if (typeof window === "undefined") return "desktop";
  const ua = window.navigator.userAgent.toLowerCase();
  if (/iphone|ipad|ipod/.test(ua)) return "ios";
  if (/macintosh/.test(ua) && navigator.maxTouchPoints > 1) return "ios";
  if (/android/.test(ua)) return "android";
  return "desktop";
}

type StandaloneNavigator = Navigator & { standalone?: boolean };

function isStandalonePwa() {
  if (typeof window === "undefined") return false;
  return window.matchMedia("(display-mode: standalone)").matches || (window.navigator as StandaloneNavigator).standalone === true;
}

function isIosSafari(): boolean {
  if (typeof window === "undefined") return false;
  const ua = window.navigator.userAgent;
  return /iphone|ipad|ipod/i.test(ua) && !/crios|fxios|opios|chrome/i.test(ua) && /safari/i.test(ua);
}

export function InstallCTA({
  variant = "card",
  hideWhenInstalled = false,
}: {
  variant?: "card" | "compact" | "button";
  /** Na Home interna o botão some quando já está instalado (standalone). */
  hideWhenInstalled?: boolean;
}) {
  const l = useLocalizedCopy();
  const [platform, setPlatform] = useState<Platform>("desktop");
  const [installPrompt, setInstallPrompt] = useState<BeforeInstallPromptEvent | null>(null);
  const [isInstalled, setIsInstalled] = useState(false);
  const [sheet, setSheet] = useState<Platform | null>(null);

  useEffect(() => {
    setPlatform(detectPlatform());
    setIsInstalled(isStandalonePwa());

    const handler = (event: Event) => {
      event.preventDefault();
      setInstallPrompt(event as BeforeInstallPromptEvent);
    };
    const installedHandler = () => {
      setIsInstalled(true);
      setInstallPrompt(null);
      setSheet(null);
    };

    window.addEventListener("beforeinstallprompt", handler);
    window.addEventListener("appinstalled", installedHandler);
    return () => {
      window.removeEventListener("beforeinstallprompt", handler);
      window.removeEventListener("appinstalled", installedHandler);
    };
  }, []);

  const handleInstall = async () => {
    if (isInstalled) {
      window.location.assign("/home");
      return;
    }

    // iOS não expõe prompt programável: instruções do Safari.
    if (platform === "ios") {
      trackInstallConversion("manual_instructions");
      setSheet("ios");
      return;
    }

    // Android/Chrome com prompt capturado: diálogo nativo de instalação.
    if (installPrompt) {
      try {
        await installPrompt.prompt();
        const { outcome } = await installPrompt.userChoice;
        if (outcome === "accepted") {
          trackInstallConversion("install_cta");
          setIsInstalled(true);
        }
        setInstallPrompt(null);
        return;
      } catch {
        setInstallPrompt(null);
        // Prompt falhou: cai para as instruções manuais, nunca botão morto.
      }
    }

    // Android/desktop sem prompt: instruções claras do menu do navegador.
    trackInstallConversion("manual_instructions");
    setSheet(platform);
  };

  if (hideWhenInstalled && isInstalled) return null;

  if (variant === "button") {
    return (
      <>
        <button
          type="button"
          className="airia-install-button"
          onClick={handleInstall}
          aria-label={
            isInstalled
              ? l("Abrir o app Airia", "Open the Airia app")
              : l("Instalar a Airia na tela inicial", "Install Airia on your Home Screen")
          }
          aria-haspopup={isInstalled ? undefined : "dialog"}
          style={installButtonStyle}
        >
          {isInstalled ? <CheckCircle2 size={16} aria-hidden="true" /> : <Download size={16} aria-hidden="true" />}
          <span>{isInstalled ? l("Abrir app", "Open app") : l("Instalar", "Install")}</span>
        </button>
        {sheet && <InstallSheet platform={sheet} onClose={() => setSheet(null)} />}
      </>
    );
  }

  const isIos = platform === "ios";
  const title = isInstalled ? l("Aplicativo instalado", "App installed") : l("Baixar aplicativo", "Download app");
  
  const description = isInstalled
    ? l("A Airia já está salva neste celular. Toque para abrir.", "Airia is already saved on this phone. Tap to open it.")
    : isIos
    ? l("Instale a Airia na tela inicial e acesse direto pelo ícone.", "Install Airia on your Home Screen and open it directly from the icon.")
    : l("Instale a Airia no celular e abra direto pela tela inicial.", "Install Airia on your phone and open it directly from the Home Screen.");

  return (
    <>
      <InstallCard
        variant={variant}
        eyebrow={l("Instalação rápida", "Quick install")}
        title={title}
        description={description}
        primaryLabel={isInstalled ? l("Abrir app", "Open app") : l("Baixar aplicativo", "Download app")}
        primaryIcon={
          isInstalled
            ? <CheckCircle2 size={18} />
            : isIos
            ? <Smartphone size={18} />
            : installPrompt
            ? <Download size={18} />
            : <Smartphone size={18} />
        }
        onPrimary={handleInstall}
        secondaryLabel={l("Usar no navegador", "Use in browser")}
        onSecondary={() => window.location.assign("/login?tab=criar")}
      />

      {sheet && <InstallSheet platform={sheet} onClose={() => setSheet(null)} />}
    </>
  );
}

function InstallSheet({ platform, onClose }: { platform: Platform; onClose: () => void }) {
  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      if (event.key === "Escape") onClose();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [onClose]);

  if (platform === "ios") return <IosInstallSheet inSafari={isIosSafari()} onClose={onClose} />;
  return <ManualInstallSheet platform={platform} onClose={onClose} />;
}

/**
 * Android/desktop quando o navegador não ofereceu o prompt nativo:
 * o caminho real é o menu do navegador. Sem prometer loja — instala
 * direto na tela inicial a partir desta página.
 */
function ManualInstallSheet({ platform, onClose }: { platform: "android" | "desktop"; onClose: () => void }) {
  const l = useLocalizedCopy();
  return (
    <>
      <div
        onClick={onClose}
        style={{
          position: "fixed", inset: 0, background: "rgba(0,0,0,.4)",
          zIndex: 900, backdropFilter: "blur(2px)",
        }}
      />
      <div style={sheetStyle} role="dialog" aria-modal="true" aria-label={l("Instalar Airia", "Install Airia")}>
        <button type="button" onClick={onClose} style={closeButtonStyle} aria-label={l("Fechar", "Close")}>
          <X size={18} />
        </button>

        <div style={{ display: "flex", alignItems: "center", gap: 10, marginBottom: 4 }}>
          <img src="/icons/icon-192.png" alt="Airia" style={{ width: 36, height: 36, borderRadius: 8 }} />
          <div>
            <p style={{ margin: 0, fontSize: 16, fontWeight: 800, color: "#37453D" }}>{l("Instalar Airia", "Install Airia")}</p>
            <p style={{ margin: 0, fontSize: 12, color: "#7C6D68" }}>
              {l("Direto na tela inicial, sem loja de aplicativos", "Straight to your Home Screen, no app store")}
            </p>
          </div>
        </div>

        <ol style={stepsListStyle}>
          <li style={stepItemStyle}>
            <span style={stepNumStyle}>1</span>
            <span>
              {platform === "android"
                ? <>{l("Toque no", "Tap the")} <strong>{l("menu ⋮", "⋮ menu")}</strong> {l("no canto superior direito do navegador.", "in the upper-right corner of the browser.")}</>
                : <>{l("Clique no", "Click the")} <strong>{l("menu ⋮", "⋮ menu")}</strong> {l("do navegador, ou no ícone de instalação na barra de endereço.", "in the browser, or the install icon in the address bar.")}</>}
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
            <span>{l("Confirme em", "Confirm with")} <strong>{l('"Instalar"', '"Install"')}</strong> {l("e a Airia fica na sua tela, como um aplicativo.", "and Airia stays on your screen, like an app.")}</span>
          </li>
        </ol>
      </div>
    </>
  );
}

function IosInstallSheet({ inSafari, onClose }: { inSafari: boolean; onClose: () => void }) {
  const l = useLocalizedCopy();
  return (
    <>
      <div
        onClick={onClose}
        style={{
          position: "fixed", inset: 0, background: "rgba(0,0,0,.4)",
          zIndex: 900, backdropFilter: "blur(2px)",
        }}
      />
      <div style={sheetStyle} role="dialog" aria-modal="true" aria-label={l("Instalar Airia", "Install Airia")}>
        <button type="button" onClick={onClose} style={closeButtonStyle} aria-label={l("Fechar", "Close")}>
          <X size={18} />
        </button>

        <div style={{ display: "flex", alignItems: "center", gap: 10, marginBottom: 4 }}>
          <img src="/icons/icon-192.png" alt="Airia" style={{ width: 36, height: 36, borderRadius: 8 }} />
          <div>
            <p style={{ margin: 0, fontSize: 16, fontWeight: 800, color: "#37453D" }}>{l("Instalar Airia", "Install Airia")}</p>
            <p style={{ margin: 0, fontSize: 12, color: "#7C6D68" }}>{l("Adicionar à tela inicial", "Add to Home Screen")}</p>
          </div>
        </div>

        {inSafari ? (
          <ol style={stepsListStyle}>
            <li style={stepItemStyle}>
              <span style={stepNumStyle}>1</span>
              <span>{l("Toque no ícone de compartilhar", "Tap the Share icon")}
                <span style={{ display: "inline-block", margin: "0 4px", fontSize: 16 }}>⎙</span>
                {l("na barra inferior do Safari", "in Safari's bottom toolbar")}
              </span>
            </li>
            <li style={stepItemStyle}>
              <span style={stepNumStyle}>2</span>
              <span>{l("Role para baixo e toque", "Scroll down and tap")} <strong>{l('"Adicionar à Tela de Início"', '"Add to Home Screen"')}</strong></span>
            </li>
            <li style={stepItemStyle}>
              <span style={stepNumStyle}>3</span>
              <span>{l("Toque", "Tap")} <strong>{l('"Adicionar"', '"Add"')}</strong> {l("no canto superior direito", "in the upper-right corner")}</span>
            </li>
          </ol>
        ) : (
          <div style={{ padding: "12px 0 4px" }}>
            <p style={{ margin: 0, fontSize: 14, color: "#37453D", lineHeight: 1.5 }}>
              {l("Para instalar no iPhone, abra este link no", "To install on iPhone, open this link in")} <strong>Safari</strong>.
            </p>
            <p style={{ margin: "8px 0 0", fontSize: 12, color: "#7C6D68" }}>
              {l("Outros navegadores não permitem instalar PWA no iOS.", "Other browsers do not allow PWA installation on iOS.")}
            </p>
          </div>
        )}
      </div>
    </>
  );
}

/** Botãozinho persistente do topo: pill creme/rosa, tocável (≥40px), sem empurrar o conteúdo. */
const installButtonStyle: CSSProperties = {
  minHeight: 40,
  padding: "8px 14px",
  borderRadius: 999,
  border: "1px solid #EFC3CE",
  background: "#FFF1F4",
  color: "#7A4658",
  fontFamily: "'Nunito', sans-serif",
  fontSize: 13,
  fontWeight: 800,
  lineHeight: 1,
  display: "inline-flex",
  alignItems: "center",
  gap: 6,
  cursor: "pointer",
  whiteSpace: "nowrap",
  flexShrink: 0,
  boxShadow: "0 6px 16px rgba(201,138,155,.18)",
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
  zIndex: 901,
  boxShadow: "0 -8px 40px rgba(17,24,39,.14)",
};

const closeButtonStyle: CSSProperties = {
  position: "absolute",
  top: 16,
  right: 16,
  background: "rgba(17,24,39,.06)",
  border: "none",
  borderRadius: "50%",
  width: 40,
  height: 40,
  display: "flex",
  alignItems: "center",
  justifyContent: "center",
  cursor: "pointer",
  color: "#6B5B57",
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
};

function InstallCard({
  variant = "card",
  eyebrow,
  title,
  description,
  primaryLabel,
  primaryIcon,
  onPrimary,
  secondaryLabel,
  onSecondary,
}: {
  variant?: "card" | "compact";
  eyebrow: string;
  title: string;
  description: string;
  primaryLabel: string;
  primaryIcon: ReactNode;
  onPrimary: () => void;
  secondaryLabel?: string;
  onSecondary?: () => void;
}) {
  const l = useLocalizedCopy();
  if (variant === "compact") {
    return (
      <section style={compactCardStyle}>
        <div style={{ minWidth: 0, display: "flex", flexDirection: "column", gap: 3 }}>
          <span style={compactEyebrowStyle}>{eyebrow}</span>
          <strong style={compactTitleStyle}>{title}</strong>
        </div>
        <div style={{ display: "flex", alignItems: "center", gap: 8, flexShrink: 0 }}>
          <button type="button" onClick={onPrimary} style={compactButtonStyle}>
            {primaryIcon}
            <span>{primaryLabel.replace(" aplicativo", "")}</span>
          </button>
          {secondaryLabel && onSecondary ? (
            <button type="button" onClick={onSecondary} style={compactSecondaryButtonStyle}>
              {l("Navegador", "Browser")}
            </button>
          ) : null}
        </div>
      </section>
    );
  }

  return (
    <section style={cardStyle}>
      <span style={eyebrowStyle}>{eyebrow}</span>
      <div style={{ display: "flex", flexDirection: "column", gap: 6 }}>
        <h3 style={titleStyle}>{title}</h3>
        <p style={descriptionStyle}>{description}</p>
      </div>
      <div style={{ display: "flex", flexDirection: "column", gap: 8, marginTop: "auto" }}>
        <button
          type="button"
          onClick={onPrimary}
          style={buttonStyle}
        >
          {primaryIcon}
          {primaryLabel}
        </button>
        {secondaryLabel && onSecondary ? (
          <button type="button" onClick={onSecondary} style={secondaryButtonStyle}>
            {secondaryLabel}
          </button>
        ) : null}
      </div>
    </section>
  );
}

const cardStyle: CSSProperties = {
  border: "1px solid var(--phase-border)",
  borderRadius: 8,
  padding: 13,
  display: "flex",
  flexDirection: "column",
  gap: 9,
  minHeight: 0,
  boxShadow: "0 14px 32px var(--phase-aura-glow)",
  background: "linear-gradient(180deg, var(--airia-surface-strong), var(--phase-accent-soft))",
};

const eyebrowStyle: CSSProperties = {
  fontSize: 10,
  lineHeight: 1,
  fontWeight: 900,
  letterSpacing: ".16em",
  textTransform: "uppercase",
  color: "var(--phase-accent-text)",
};

const titleStyle: CSSProperties = {
  margin: 0,
  fontSize: 15,
  lineHeight: 1.18,
  fontWeight: 800,
  color: "#37453D",
};

const descriptionStyle: CSSProperties = {
  margin: 0,
  fontSize: 12,
  lineHeight: 1.5,
  color: "#7C6D68",
};

const buttonStyle: CSSProperties = {
  border: "none",
  borderRadius: 8,
  padding: "10px 14px",
  fontSize: 13,
  fontWeight: 800,
  cursor: "pointer",
  display: "inline-flex",
  alignItems: "center",
  gap: 8,
  width: "100%",
  justifyContent: "center",
  background: "var(--phase-accent-solid)",
  color: "#fff",
  boxShadow: "0 18px 28px var(--phase-aura-glow)",
};

const secondaryButtonStyle: CSSProperties = {
  border: "1px solid rgba(17,24,39,.08)",
  borderRadius: 8,
  padding: "9px 12px",
  fontSize: 12,
  fontWeight: 800,
  cursor: "pointer",
  color: "#6B5B57",
  background: "rgba(255,255,255,.76)",
};

const compactCardStyle: CSSProperties = {
  border: "1px solid var(--phase-border)",
  borderRadius: 999,
  padding: "8px 8px 8px 14px",
  display: "flex",
  alignItems: "center",
  justifyContent: "space-between",
  gap: 10,
  boxShadow: "0 12px 24px var(--phase-aura-glow)",
  background: "var(--airia-surface)",
  backdropFilter: "blur(14px)",
  maxWidth: 520,
};

const compactEyebrowStyle: CSSProperties = {
  fontSize: 9,
  lineHeight: 1,
  fontWeight: 900,
  letterSpacing: ".14em",
  textTransform: "uppercase",
  color: "var(--phase-accent-text)",
};

const compactTitleStyle: CSSProperties = {
  fontSize: 12,
  lineHeight: 1.1,
  color: "#44544A",
  whiteSpace: "nowrap",
  overflow: "hidden",
  textOverflow: "ellipsis",
};

const compactButtonStyle: CSSProperties = {
  border: "none",
  borderRadius: 999,
  padding: "9px 12px",
  fontSize: 12,
  fontWeight: 900,
  cursor: "pointer",
  display: "inline-flex",
  alignItems: "center",
  gap: 6,
  justifyContent: "center",
  background: "var(--phase-accent-solid)",
  color: "#fff",
  boxShadow: "0 12px 22px var(--phase-aura-glow)",
};

const compactSecondaryButtonStyle: CSSProperties = {
  border: "1px solid rgba(17,24,39,.08)",
  borderRadius: 999,
  padding: "8px 10px",
  fontSize: 11,
  fontWeight: 800,
  cursor: "pointer",
  color: "#6B5B57",
  background: "rgba(255,255,255,.62)",
};
