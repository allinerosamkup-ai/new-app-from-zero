import { useEffect, useState, type CSSProperties, type KeyboardEvent } from "react";
import { Trans, useTranslation } from "react-i18next";
import { useNavigate, useSearchParams, Link } from "react-router-dom";
import { useAuraStore } from "../features/aura/store";
import { useLocalizedCopy } from "../i18n";
import { supabase } from "../lib/supabase";
import { trackRegistrationConversion } from "../lib/meta-pixel";
import { trackEvent } from "../lib/track";
import { capturePendingReferral, claimPendingReferral } from "../features/referrals/capture";
import { hasPendingOnboarding, loadPendingOnboarding } from "../features/story-onboarding/pending";

type Tab = "entrar" | "criar";
const REMEMBER_ME_KEY = "aura.rememberMe";
const REMEMBERED_EMAIL_KEY = "aura.rememberedEmail";

/**
 * Login literal (Stitch 13), inline onde a folha compartilhada conflita:
 * sem abas, voltar 44px para a pública, Google via OAuth do Supabase
 * (fluxo real existente; redirect para /auth/callback já roteado).
 * O modo criar conta vem de ?tab=criar (e do rodapé), sem aba extra.
 * Transição só de cor, sem terracota.
 */
const C = {
  bg: "#FEF8F6",
  ink: "#1D1B1A",
  variant: "#57423D",
  sage: "#3D674D",
  mint: "#D8F0DF",
  low: "#F8F2F0",
  outlineVariant: "#DEC0B9",
  outline: "#8B716C",
} as const;
const colorTransition =
  "background-color 200ms ease, border-color 200ms ease, color 200ms ease, opacity 200ms ease";

const inputStyle: CSSProperties = {
  width: "100%",
  boxSizing: "border-box",
  background: "#FFFFFF",
  border: `1px solid ${C.outlineVariant}`,
  borderRadius: 16,
  padding: "14px 16px",
  fontFamily: "inherit",
  fontSize: 16,
  lineHeight: "24px",
  color: C.ink,
  transition: colorTransition,
};
const labelStyle: CSSProperties = {
  fontSize: 12,
  fontWeight: 600,
  lineHeight: "16px",
  letterSpacing: "0.2px",
  color: C.variant,
};
const primaryStyle: CSSProperties = {
  width: "100%",
  minHeight: 52,
  display: "inline-flex",
  alignItems: "center",
  justifyContent: "center",
  background: C.sage,
  color: "#FFFFFF",
  border: "none",
  borderRadius: 999,
  padding: "14px 32px",
  fontFamily: "inherit",
  fontSize: 15,
  fontWeight: 700,
  lineHeight: "20px",
  letterSpacing: "0.1px",
  cursor: "pointer",
  boxShadow: "0 8px 20px rgba(61,103,77,0.28)",
  transition: colorTransition,
};

function BlobMascot() {
  return (
    <div style={{ width: 128, height: 112, display: "flex", alignItems: "center", justifyContent: "center" }} aria-hidden="true">
      <svg viewBox="0 0 180 160" style={{ width: "100%", height: "100%" }}>
        <ellipse cx="90" cy="146" rx="48" ry="8" fill="#F2EDEB" />
        <path d="M 90 18 C 128 18, 156 48, 156 88 C 156 128, 130 142, 90 142 C 50 142, 24 128, 24 88 C 24 48, 52 18, 90 18 Z" fill="#FFFDF9" stroke="#E7E1DF" strokeWidth="3" />
        <ellipse cx="52" cy="92" rx="12" ry="7.5" fill="#FDB2BF" opacity="0.9" />
        <ellipse cx="128" cy="92" rx="12" ry="7.5" fill="#FDB2BF" opacity="0.9" />
        <circle cx="68" cy="78" r="4.5" fill="#1D1B1A" />
        <circle cx="112" cy="78" r="4.5" fill="#1D1B1A" />
        <path d="M 81 92 Q 90 101 99 92" fill="none" stroke="#1D1B1A" strokeWidth="3" strokeLinecap="round" />
      </svg>
    </div>
  );
}

function GoogleMark() {
  return (
    <svg width="20" height="20" viewBox="0 0 24 24" aria-hidden="true">
      <path fill="#4285F4" d="M23.52 12.27c0-.79-.07-1.54-.2-2.27H12v4.51h6.47c-.29 1.52-1.14 2.8-2.4 3.66v3.03h3.88c2.27-2.09 3.57-5.17 3.57-8.93z" />
      <path fill="#34A853" d="M12 24c3.24 0 5.95-1.08 7.93-2.91l-3.88-3.03c-1.07.72-2.45 1.15-4.05 1.15-3.12 0-5.77-2.11-6.72-4.96H1.29v3.11C3.26 21.3 7.31 24 12 24z" />
      <path fill="#FBBC05" d="M5.28 14.25c-.24-.72-.38-1.49-.38-2.25s.14-1.53.38-2.25V6.64H1.29C.47 8.27 0 10.09 0 12s.47 3.73 1.29 5.36l3.99-3.11z" />
      <path fill="#EA4335" d="M12 4.79c1.76 0 3.34.61 4.58 1.8l3.44-3.44C17.95 1.19 15.24 0 12 0 7.31 0 3.26 2.7 1.29 6.64l3.99 3.11c.95-2.85 3.6-4.96 6.72-4.96z" />
    </svg>
  );
}

export function LoginPage() {
  const { t } = useTranslation();
  const l = useLocalizedCopy();
  const navigate = useNavigate();
  const [searchParams, setSearchParams] = useSearchParams();
  const { state, setName, setEmail } = useAuraStore();
  // ?tab=criar abre direto no modo criar conta; qualquer outro valor é entrar.
  const tab: Tab = searchParams.get("tab") === "criar" ? "criar" : "entrar";
  const setTab = (next: Tab) => {
    setError(null);
    setSearchParams(next === "criar" ? { tab: "criar" } : {}, { replace: true });
  };
  const [password, setPassword] = useState("");
  const [showPassword, setShowPassword] = useState(false);
  const [rememberMe] = useState(() => {
    if (typeof window === "undefined") return true;
    const saved = window.localStorage.getItem(REMEMBER_ME_KEY);
    return saved ? saved === "true" : true;
  });
  const [loading, setLoading] = useState(false);
  const [googleLoading, setGoogleLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [showConfirmEmail, setShowConfirmEmail] = useState(false);

  useEffect(() => {
    capturePendingReferral();
    const draft = loadPendingOnboarding();
    if (draft?.name && !state.name) setName(draft.name);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  useEffect(() => {
    let active = true;

    supabase.auth.getSession().then(({ data: { session } }) => {
      if (!active || !session) return;
      void claimPendingReferral().finally(() => {
        if (active) navigate(hasPendingOnboarding() ? "/comecar" : "/home", { replace: true });
      });
    });

    const { data: { subscription } } = supabase.auth.onAuthStateChange((event, session) => {
      if (!active || !session || event === "SIGNED_OUT") return;
      void claimPendingReferral().finally(() => {
        if (active) navigate(hasPendingOnboarding() ? "/comecar" : "/home", { replace: true });
      });
    });

    return () => {
      active = false;
      subscription.unsubscribe();
    };
  }, [navigate]);

  useEffect(() => {
    if (typeof window === "undefined") return;
    if (!rememberMe || state.email) return;
    const rememberedEmail = window.localStorage.getItem(REMEMBERED_EMAIL_KEY);
    if (rememberedEmail) setEmail(rememberedEmail);
  }, [rememberMe, setEmail, state.email]);

  const handleEnterSubmit = (event: KeyboardEvent<HTMLInputElement>) => {
    if (event.key !== "Enter" || loading) return;
    event.preventDefault();
    void handleLogin();
  };

  const handleGoogle = async () => {
    if (googleLoading || loading) return;
    setError(null);
    setGoogleLoading(true);
    try {
      const { error: err } = await supabase.auth.signInWithOAuth({
        provider: "google",
        options: { redirectTo: `${window.location.origin}/auth/callback` },
      });
      if (err) throw err;
      // Sucesso redireciona para o Google; a volta cai em /auth/callback.
    } catch {
      setError(t("auth.errors.generic"));
      setGoogleLoading(false);
    }
  };

  const handleLogin = async () => {
    if (loading) return;
    setError(null);
    if (!state.email.trim() || !password || (tab === "criar" && !state.name.trim())) {
      setError(t("auth.errors.required"));
      return;
    }
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(state.email.trim())) {
      setError(t("auth.errors.invalidEmail"));
      return;
    }
    setLoading(true);
    try {
      let authenticated = false;
      if (tab === "entrar") {
        const { data, error: err } = await supabase.auth.signInWithPassword({
          email: state.email.trim(),
          password,
        });
        if (err) throw err;
        authenticated = Boolean(data.session);
      } else {
        const { data, error: err } = await supabase.auth.signUp({
          email: state.email.trim(),
          password,
          options: { data: { full_name: state.name } },
        });
        if (err) throw err;
        authenticated = Boolean(data.session);
      }
      if (rememberMe) {
        window.localStorage.setItem(REMEMBER_ME_KEY, "true");
        window.localStorage.setItem(REMEMBERED_EMAIL_KEY, state.email);
      } else {
        window.localStorage.setItem(REMEMBER_ME_KEY, "false");
        window.localStorage.removeItem(REMEMBERED_EMAIL_KEY);
      }
      if (tab === "criar") {
        trackRegistrationConversion("email");
        trackEvent("user_signed_up", { method: "email" });
        if (authenticated) await claimPendingReferral();
        if (authenticated && hasPendingOnboarding()) { navigate("/comecar", { replace: true }); return; }
        setShowConfirmEmail(true);
        return;
      }
      if (authenticated) await claimPendingReferral();
      navigate(hasPendingOnboarding() ? "/comecar" : "/home");
    } catch (err: unknown) {
      const msg = err instanceof Error ? err.message : t("auth.errors.generic");
      if (msg.includes("Invalid login credentials")) setError(t("auth.errors.credentials"));
      else if (msg.includes("already registered")) setError(t("auth.errors.registered"));
      else if (msg.includes("Password should be")) setError(t("auth.errors.shortPassword"));
      else setError(t("auth.errors.generic"));
    } finally {
      setLoading(false);
    }
  };

  const busy = loading || googleLoading;

  return (
    <div
      className="stitch-login"
      style={{
        minHeight: "100dvh",
        background: C.bg,
        color: C.ink,
        fontFamily: "'Plus Jakarta Sans', sans-serif",
        display: "flex",
        justifyContent: "center",
      }}
    >
      <div
        style={{
          width: "100%",
          maxWidth: 448,
          minHeight: "100dvh",
          boxSizing: "border-box",
          padding: "32px 24px",
          display: "flex",
          flexDirection: "column",
          justifyContent: "space-between",
          gap: 32,
        }}
      >
        <main style={{ display: "flex", flexDirection: "column", gap: 32 }}>
          <header style={{ display: "flex", alignItems: "center", justifyContent: "space-between" }}>
            <button
              type="button"
              aria-label={l("Voltar para início", "Back to start")}
              onClick={() => navigate("/")}
              style={{
                width: 44,
                height: 44,
                borderRadius: 999,
                border: "none",
                background: C.low,
                color: C.ink,
                display: "inline-flex",
                alignItems: "center",
                justifyContent: "center",
                cursor: "pointer",
                transition: colorTransition,
              }}
            >
              <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
                <path d="M19 12H5" />
                <path d="m12 19-7-7 7-7" />
              </svg>
            </button>
            <span className="auth-hero-eyebrow" style={{ fontSize: 18, fontWeight: 700, lineHeight: "24px", letterSpacing: "-0.15px" }}>
              airia
            </span>
            <div style={{ width: 44 }} aria-hidden="true" />
          </header>

          <section style={{ display: "flex", flexDirection: "column", alignItems: "center", textAlign: "center", gap: 16 }}>
            <BlobMascot />
            <div style={{ display: "flex", flexDirection: "column", gap: 4 }}>
              <h1 style={{ margin: 0, fontSize: 32, fontWeight: 800, lineHeight: "38px", letterSpacing: "-0.5px", textWrap: "balance" }}>
                {tab === "criar"
                  ? l("Vamos criar sua conta", "Let's create your account")
                  : l("Que bom te ver de novo", "Good to see you again")}
              </h1>
              <p style={{ margin: 0, fontSize: 14, lineHeight: "21px", color: C.variant, textWrap: "pretty" }}>
                {searchParams.get("from") === "onboarding" || hasPendingOnboarding()
                  ? l("Suas respostas estão guardadas neste aparelho. Crie sua conta ou entre para salvar tudo e começar seus 14 dias grátis.", "Your answers are saved on this device. Create your account or sign in to save everything and start your 14 free days.")
                  : tab === "criar"
                    ? l("Comece a acompanhar seu estado emocional.", "Start tracking your emotional state.")
                    : l("Entre para continuar acompanhando seu estado emocional.", "Sign in to keep tracking your emotional state.")}
              </p>
            </div>
          </section>

          <form
            onSubmit={(event) => {
              event.preventDefault();
              void handleLogin();
            }}
            style={{ display: "flex", flexDirection: "column", gap: 16 }}
          >
            {tab === "criar" && (
              <label htmlFor="auth-name" style={{ display: "flex", flexDirection: "column", gap: 4 }}>
                <span style={labelStyle}>{l("Nome", "Name")}</span>
                <input
                  id="auth-name"
                  type="text"
                  value={state.name}
                  onChange={(e) => setName(e.target.value)}
                  onKeyDown={handleEnterSubmit}
                  placeholder={l("Como quer ser chamada(o)?", "What should we call you?")}
                  style={inputStyle}
                  autoComplete="name"
                />
              </label>
            )}

            <label htmlFor="auth-email" style={{ display: "flex", flexDirection: "column", gap: 4 }}>
              <span style={labelStyle}>{l("E-mail", "Email")}</span>
              <input
                id="auth-email"
                type="email"
                value={state.email}
                onChange={(e) => setEmail(e.target.value)}
                onKeyDown={handleEnterSubmit}
                placeholder={l("seu@email.com", "you@email.com")}
                style={inputStyle}
                autoComplete="email"
              />
            </label>

            <div style={{ display: "flex", flexDirection: "column", gap: 4 }}>
              <label htmlFor="auth-password" style={{ display: "flex", flexDirection: "column", gap: 4 }}>
                <span style={labelStyle}>{l("Senha", "Password")}</span>
                <div style={{ position: "relative" }}>
                  <input
                    id="auth-password"
                    type={showPassword ? "text" : "password"}
                    value={password}
                    onChange={(e) => setPassword(e.target.value)}
                    onKeyDown={handleEnterSubmit}
                    placeholder={l("Sua senha", "Your password")}
                    style={{ ...inputStyle, paddingRight: 48 }}
                    autoComplete={tab === "criar" ? "new-password" : "current-password"}
                  />
                  <button
                    type="button"
                    onClick={() => setShowPassword((prev) => !prev)}
                    aria-label={showPassword ? t("auth.hidePassword") : t("auth.showPassword")}
                    style={{
                      position: "absolute",
                      right: 12,
                      top: "50%",
                      transform: "translateY(-50%)",
                      width: 36,
                      height: 36,
                      borderRadius: 999,
                      border: "none",
                      background: "transparent",
                      color: C.variant,
                      display: "inline-flex",
                      alignItems: "center",
                      justifyContent: "center",
                      cursor: "pointer",
                      transition: colorTransition,
                    }}
                  >
                    <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
                      <path d="M2 12s3-7 10-7 10 7 10 7-3 7-10 7-10-7-10-7Z" />
                      <circle cx="12" cy="12" r="3" />
                      {showPassword && <line x1="3" y1="21" x2="21" y2="3" />}
                    </svg>
                  </button>
                </div>
              </label>
              {tab === "entrar" && (
                <div style={{ display: "flex", justifyContent: "flex-end" }}>
                  <Link
                    to="/forgot-password"
                    style={{
                      fontSize: 12,
                      fontWeight: 600,
                      lineHeight: "16px",
                      letterSpacing: "0.2px",
                      color: C.sage,
                      textDecoration: "none",
                      padding: "4px 0",
                      transition: colorTransition,
                    }}
                  >
                    {l("Esqueci minha senha", "Forgot my password")}
                  </Link>
                </div>
              )}
            </div>

            {error && (
              <p
                role="alert"
                style={{
                  margin: 0,
                  borderRadius: 16,
                  padding: "12px 16px",
                  background: "#FFDAD6",
                  color: "#93000A",
                  fontSize: 14,
                  fontWeight: 600,
                  lineHeight: "21px",
                }}
              >
                {error}
              </p>
            )}

            <button type="submit" disabled={busy} style={{ ...primaryStyle, opacity: busy ? 0.65 : 1 }}>
              {loading
                ? tab === "criar"
                  ? t("auth.creating")
                  : t("auth.signingIn")
                : tab === "criar"
                  ? l("Criar conta", "Create account")
                  : l("Entrar", "Sign in")}
            </button>

            <div style={{ display: "flex", alignItems: "center", gap: 16, padding: "4px 0" }} aria-hidden="true">
              <div style={{ height: 1, flex: 1, background: C.outlineVariant }} />
              <span style={labelStyle}>{l("ou", "or")}</span>
              <div style={{ height: 1, flex: 1, background: C.outlineVariant }} />
            </div>

            <button
              type="button"
              onClick={() => void handleGoogle()}
              disabled={busy}
              style={{
                width: "100%",
                minHeight: 52,
                display: "inline-flex",
                alignItems: "center",
                justifyContent: "center",
                gap: 8,
                background: "#FFFFFF",
                color: C.ink,
                border: `1px solid ${C.outlineVariant}`,
                borderRadius: 999,
                padding: "14px 32px",
                fontFamily: "inherit",
                fontSize: 15,
                fontWeight: 700,
                lineHeight: "20px",
                letterSpacing: "0.1px",
                cursor: "pointer",
                opacity: busy ? 0.65 : 1,
                transition: colorTransition,
              }}
            >
              <GoogleMark />
              {googleLoading ? l("Abrindo o Google...", "Opening Google...") : l("Continuar com Google", "Continue with Google")}
            </button>
          </form>
        </main>

        <footer style={{ paddingTop: 32, textAlign: "center" }}>
          <p style={{ margin: 0, fontSize: 14, lineHeight: "21px", color: C.variant }}>
            {tab === "criar" ? l("Já tem conta?", "Already have an account?") : l("Ainda não tem conta?", "Don't have an account yet?")}
            <button
              type="button"
              onClick={() => setTab(tab === "criar" ? "entrar" : "criar")}
              style={{
                background: "none",
                border: "none",
                marginLeft: 4,
                padding: 0,
                fontFamily: "inherit",
                fontSize: 15,
                fontWeight: 700,
                lineHeight: "20px",
                color: C.sage,
                textDecoration: "underline",
                textUnderlineOffset: 4,
                cursor: "pointer",
                transition: colorTransition,
              }}
            >
              {tab === "criar" ? l("Entrar", "Sign in") : l("Criar conta", "Create account")}
            </button>
          </p>
          <p style={{ margin: "16px 0 0", fontSize: 12, lineHeight: "16px", color: C.outline }}>
            <Link to="/terms" style={{ color: "inherit", textDecoration: "none" }}>{t("auth.terms")}</Link>
            {" · "}
            <Link to="/privacy" style={{ color: "inherit", textDecoration: "none" }}>{t("auth.privacy")}</Link>
          </p>
        </footer>
      </div>

      {showConfirmEmail && (
        <div
          style={{
            position: "fixed",
            inset: 0,
            zIndex: 1000,
            backgroundColor: "rgba(254,248,246,0.92)",
            display: "flex",
            alignItems: "center",
            justifyContent: "center",
            padding: 24,
          }}
        >
          <div
            style={{
              maxWidth: 340,
              width: "100%",
              boxSizing: "border-box",
              textAlign: "center",
              background: "#FFFFFF",
              borderRadius: 24,
              padding: 24,
              boxShadow: "0 16px 40px rgba(29,27,26,0.12)",
            }}
          >
            <div
              style={{
                width: 64,
                height: 64,
                background: C.mint,
                borderRadius: 22,
                display: "flex",
                alignItems: "center",
                justifyContent: "center",
                margin: "0 auto 20px",
                color: C.sage,
              }}
            >
              <svg width="32" height="32" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
                <rect x="2" y="4" width="20" height="16" rx="3" />
                <path d="m2 7 10 7 10-7" />
              </svg>
            </div>
            <h2 style={{ margin: "0 0 12px", fontSize: 22, fontWeight: 700, lineHeight: "28px" }}>{t("auth.almostThere")}</h2>
            <p style={{ margin: "0 0 24px", fontSize: 14, lineHeight: "21px", color: C.variant }}>
              <Trans i18nKey="auth.confirmEmail" values={{ email: state.email }} components={{ 1: <b /> }} />
            </p>
            <button
              type="button"
              style={primaryStyle}
              onClick={() => {
                setShowConfirmEmail(false);
                setTab("entrar");
              }}
            >
              {t("auth.goToLogin")}
            </button>
            <button
              type="button"
              onClick={() => setShowConfirmEmail(false)}
              style={{
                marginTop: 16,
                background: "none",
                border: "none",
                color: C.variant,
                fontFamily: "inherit",
                fontSize: 12,
                fontWeight: 600,
                cursor: "pointer",
                transition: colorTransition,
              }}
            >
              {t("auth.correctEmail")}
            </button>
          </div>
        </div>
      )}
    </div>
  );
}
