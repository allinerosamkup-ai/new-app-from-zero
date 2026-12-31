import { X } from "lucide-react";
import { motion } from "framer-motion";
// Aura Layout v2 — bottom nav (valor + camadas) + Phase Transition Alert + Follow-up Card
import { Outlet, Navigate, useNavigate, useLocation } from "react-router-dom";
import { startTransition, useEffect, useMemo, useRef, useState, type CSSProperties, } from "react";
import { createPortal } from "react-dom";
import { useTranslation } from "react-i18next";
import { useAuraStore } from "../features/aura/store";
import { tapHaptic } from "../utils/haptics";
import { supabase } from "../lib/supabase";
import { ErrorBoundary } from "../components/ErrorBoundary";
import { AutonomousAIEngine } from "../components/AutonomousAIEngine";
import { AuraIcon } from "../components/AuraIcon";
import { useHabitReminders } from "../hooks/useHabitReminders";
import { getActivationState } from "../features/aura/activation";
import { requiresMandatoryOnboarding } from "../features/aura/onboarding-route-guard";
import { resolveActiveBanner } from "./aura-layout.helpers";
import { resolveUnlockedNav, type NavKey } from "./nav-access.helpers";
import { FEATURES } from "../config/features";
import { useLocalizedCopy } from "../i18n";
import { getMoodPhaseTheme, toMoodPhaseCssVars } from "../utils/mood-phase-theme";
import { QuickObjectiveSheet } from "../components/airia/QuickObjectiveSheet";
import "../styles/aura.css";
import "../styles/editorial.css";
import "../styles/stitch-shell.css";

type NavItem = {
  key: NavKey;
  labelKey: string;
  route: string;
  iconName: string;
  side?: "left" | "right";
  center?: boolean;
};

// Ordem Stitch: Hoje · Objetivos · mascote (centro) · Padrões · Diário.
// Centro = acesso rápido a objetivos (falar/escrever, monta na hora);
// não manda para check-in.
// Config saiu da barra e virou o gear no header da Home.
//
// Planner segue declarado aqui de propósito, mesmo desligado: a filtragem por
// FEATURES acontece logo abaixo, então religar é uma linha em config/features.ts
// e a barra volta a ter o item no lugar de sempre.
const NAV_ITEMS: NavItem[] = [
  {
    key: "home",
    side: "left",
    labelKey: "nav.home",
    route: "/home",
    iconName: "home",
  },
  {
    key: "goals",
    side: "left",
    labelKey: "nav.metas",
    route: "/goals",
    iconName: "auto_awesome",
  },
  {
    key: "planner",
    side: "left",
    labelKey: "nav.planner",
    route: "/planner",
    iconName: "calendar_month",
  },
  {
    // Centro Stitch (mascote) abre a folha de objetivo rápido — falar ou
    // escrever e a Airia monta. Não é rota e não manda para check-in.
    key: "aura",
    center: true,
    labelKey: "nav.metas",
    route: "/goals",
    iconName: "aura",
  },
  {
    key: "insights",
    side: "right",
    labelKey: "nav.insights",
    route: "/insights",
    iconName: "insights",
  },
  {
    key: "journal",
    side: "right",
    labelKey: "nav.journal",
    route: "/journal",
    iconName: "book_2",
  },
];

const SEVERITY_CONFIG = {
  info:     { color: "var(--phase-accent-text)", bg: "var(--phase-accent-soft)", border: "var(--phase-border)", emoji: "✨" },
  warning:  { color: "var(--phase-accent-text)", bg: "var(--phase-accent-soft)", border: "var(--phase-border)", emoji: "📉" },
  critical: { color: "var(--phase-accent-text)", bg: "color-mix(in srgb, var(--phase-accent) 22%, transparent)", border: "var(--phase-accent)", emoji: "🌙" },
};

const PHASE_ALERT_CONFIG: Record<string, { color: string; bg: string; border: string; emoji: string }> = {
  elevated: { color: "var(--phase-accent)", bg: "var(--phase-accent-soft)", border: "var(--phase-border)", emoji: "🚀" },
  flowing: { color: "var(--phase-accent)", bg: "var(--phase-accent-soft)", border: "var(--phase-border)", emoji: "✨" },
  stable: { color: "var(--phase-accent)", bg: "var(--phase-accent-soft)", border: "var(--phase-border)", emoji: "💚" },
  falling: { color: "var(--phase-accent)", bg: "var(--phase-accent-soft)", border: "var(--phase-border)", emoji: "📉" },
  low: { color: "var(--phase-accent)", bg: "var(--phase-accent-soft)", border: "var(--phase-border)", emoji: "🌙" },
  depleted: { color: "var(--phase-accent)", bg: "var(--phase-accent-soft)", border: "var(--phase-border)", emoji: "😴" },
  recovering: { color: "var(--phase-accent)", bg: "var(--phase-accent-soft)", border: "var(--phase-border)", emoji: "🌱" },
  mixed: { color: "var(--phase-accent)", bg: "var(--phase-accent-soft)", border: "var(--phase-border)", emoji: "⚡" },
};

const ONBOARDING_PROMPT_MAX_SHOWS = 2;

function getOnboardingPromptKey(userId: string | null) {
  return userId ? `aura.onboardingPrompt.${userId}` : null;
}

export function AuraLayout() {
  const { t } = useTranslation();
  const l = useLocalizedCopy();
  const { hydrated, refreshData, state, moodPhase, dismissPhaseTransitionAlert, resolveFollowUp } = useAuraStore();
  const navigate = useNavigate();
  const location = useLocation();
  const [authChecked, setAuthChecked] = useState(false);
  const [hasSession, setHasSession] = useState(false);
  const [sessionUserId, setSessionUserId] = useState<string | null>(null);
  const [showOnboardingPrompt, setShowOnboardingPrompt] = useState(false);
  const [quickObjectiveOpen, setQuickObjectiveOpen] = useState(false);

  useEffect(() => { window.scrollTo({ top: 0 }); }, [location.pathname]);

  useHabitReminders(
    FEATURES.habits ? state.habits ?? [] : [],
    FEATURES.planner ? state.tasks ?? [] : [],
    state.notificationPreferences,
  );

  useEffect(() => {
    supabase.auth.getSession().then(({ data: { session } }) => {
      setHasSession(!!session);
      setSessionUserId(session?.user?.id ?? null);
      setAuthChecked(true);
      if (session) refreshData();
    });

    const { data: { subscription } } = supabase.auth.onAuthStateChange((event, session) => {
      if (session) {
        setHasSession(true);
        setSessionUserId(session.user.id);
      } else if (event === 'SIGNED_OUT') {
        setHasSession(false);
        setSessionUserId(null);
      }
    });

    return () => subscription.unsubscribe();
  }, [refreshData, navigate]);

  const onboardingPromptEligible = useMemo(
    () => requiresMandatoryOnboarding(state),
    [state.accountCreatedAt, state.onboardingDone, state.checkinHistory.length, state.goals.length],
  );

  const activation = useMemo(() => getActivationState(state), [state]);
  const unlockedNav = useMemo(
    () => resolveUnlockedNav({ checkinCount: activation.checkinCount, isNewUser: activation.isNewUser }),
    [activation.checkinCount, activation.isNewUser],
  );
  const visibleNavItems = NAV_ITEMS.filter((item) => (
    item.key === "planner" ? FEATURES.planner : true
  ));
  const phaseThemeStyle = useMemo(
    () => toMoodPhaseCssVars(getMoodPhaseTheme(moodPhase)) as CSSProperties,
    [moodPhase],
  );
  const leftNavItems = visibleNavItems.filter((item) => item.side === "left" && unlockedNav.has(item.key));
  const rightNavItems = visibleNavItems.filter((item) => item.side === "right" && unlockedNav.has(item.key));
  const centerNavItem = visibleNavItems.find((item) => item.center)!;

  // Barra inferior: estilos INLINE literais do código Stitch (tela Hoje).
  // Folha externa não manda mais aqui — regras conflitantes das três folhas
  // foram removidas; o que está no JSX é o que renderiza, sem desencontro
  // JS/CSS de cache. Só a transição de cor por fase segue sendo do Airia.
  const navTapRef = useRef<{ route: string; at: number }>({ route: "", at: 0 });
  // Resposta visual IMEDIATA no toque (31/12/2026: delay, não dava pra
  // saber se respondeu): a pílula e a cor mudam no pointerdown, antes de
  // a página nova montar; barra de progresso no topo até a rota trocar.
  const [pendingRoute, setPendingRoute] = useState<string | null>(null);
  useEffect(() => { setPendingRoute(null); }, [location.pathname]);
  function goNav(route: string) {
    if (route === location.pathname) { setPendingRoute(null); return; }
    const now = Date.now();
    if (navTapRef.current.route === route && now - navTapRef.current.at < 600) return;
    navTapRef.current = { route, at: now };
    tapHaptic();
    setPendingRoute(route);
    // Pinta o feedback primeiro, navega no frame seguinte em transição:
    // a página pesada não bloqueia o toque nem apaga a resposta visual.
    requestAnimationFrame(() => {
      startTransition(() => { navigate(route); });
    });
    // Só em último caso (router morto) recarrega — 350ms disparava reload
    // completo no meio da troca e era o delay enorme que ela sentia.
    window.setTimeout(() => {
      if (window.location.pathname !== route && navTapRef.current.route === route) {
        window.location.assign(route);
      }
    }, 2500);
  }
  function renderNavItem(item: NavItem) {
    const isActive = (pendingRoute ?? location.pathname) === item.route;
    const isPending = pendingRoute === item.route;
    // Botão comum, sem framer-motion no caminho do toque (31/12/2026: só o
    // centro respondia no aparelho dela). A pílula ativa é CSS; o clique é
    // o clique nativo do navegador, nada intercepta.
    return (
      <a
        key={item.key}
        href={item.route}
        className={`airia-nav-item${isActive ? ' active' : ''}${isPending ? ' pending' : ''}`}
        data-tour={`nav-${item.key}`}
        aria-current={isActive ? "page" : undefined}
        aria-busy={isPending || undefined}
        style={{
          appearance: "none", WebkitAppearance: "none",
          display: "flex", flexDirection: "column", alignItems: "center", justifyContent: "center",
          position: "relative", zIndex: 2, pointerEvents: "auto",
          gap: 4, flex: "1 1 0", minWidth: 56, minHeight: 56, touchAction: "manipulation", WebkitTapHighlightColor: "transparent",
          padding: 0, margin: 0, background: "transparent", border: "none",
          borderRadius: 0, boxShadow: "none", cursor: "pointer", textDecoration: "none",
          color: isActive ? "#C98A9B" : "#5c665e",
          fontFamily: "'Nunito', sans-serif",
        }}
        onPointerDown={(event) => {
          // Definitivo (31/12/2026: Diário/Padrões não respondiam):
          // navega já no toque (pointerdown), sem depender do click;
          // se o router não trocar, o navegador assume a rota.
          if (event.button !== undefined && event.button !== 0) return;
          goNav(item.route);
        }}
        onClick={(event) => {
          event.preventDefault();
          goNav(item.route);
        }}
      >
        {isActive && <span className="airia-nav-active-pill" aria-hidden="true" />}
        <span
          className="material-symbols-outlined airia-nav-icon"
          aria-hidden="true"
          style={{
            display: "block", fontSize: 22, lineHeight: "28px", width: 24, height: 28,
            fontFamily: "'Material Symbols Outlined'", fontWeight: "normal", fontStyle: "normal",
            letterSpacing: "normal", textTransform: "none", whiteSpace: "nowrap",
            overflow: "hidden", color: "inherit", pointerEvents: "none", position: "relative", zIndex: 1,
            transform: isActive ? "scale(1.1) translateY(-1px)" : "none",
            transition: "transform 180ms cubic-bezier(.22,1,.36,1)",
            fontVariationSettings: isActive ? "'FILL' 1" : "'FILL' 0",
          }}
        >
          {item.iconName}
        </span>
        <span
          className="airia-nav-label"
          style={{
            display: "block", fontSize: 12, lineHeight: "16px", fontWeight: isActive ? 800 : 600, position: "relative", zIndex: 1,
            letterSpacing: ".2px", color: "inherit", whiteSpace: "nowrap", pointerEvents: "none",
          }}
        >
          {t(item.labelKey)}
        </span>
      </a>
    );
  }

  useEffect(() => {
    if (
      !hydrated
      || !hasSession
      || !onboardingPromptEligible
      || location.pathname.startsWith('/comecar')
      || location.pathname.startsWith('/onboarding')
    ) {
      setShowOnboardingPrompt(false);
      return;
    }

    const key = getOnboardingPromptKey(sessionUserId);
    if (!key) return;
    const sessionKey = `${key}.shownThisSession`;
    if (sessionStorage.getItem(sessionKey) === "true") {
      return;
    }

    try {
      const stored = JSON.parse(localStorage.getItem(key) || "{}") as { count?: number; dismissed?: boolean };
      if (stored.dismissed || (stored.count ?? 0) >= ONBOARDING_PROMPT_MAX_SHOWS) {
        setShowOnboardingPrompt(false);
        return;
      }

      localStorage.setItem(key, JSON.stringify({ ...stored, count: (stored.count ?? 0) + 1, lastShownAt: new Date().toISOString() }));
      sessionStorage.setItem(sessionKey, "true");
      setShowOnboardingPrompt(true);
    } catch {
      sessionStorage.setItem(sessionKey, "true");
      setShowOnboardingPrompt(true);
    }
  }, [hasSession, hydrated, location.pathname, onboardingPromptEligible, sessionUserId]);

  function dismissOnboardingPrompt(permanent = false) {
    const key = getOnboardingPromptKey(sessionUserId);
    if (key && permanent) {
      try {
        const stored = JSON.parse(localStorage.getItem(key) || "{}");
        localStorage.setItem(key, JSON.stringify({ ...stored, dismissed: true }));
      } catch {
        localStorage.setItem(key, JSON.stringify({ dismissed: true, count: ONBOARDING_PROMPT_MAX_SHOWS }));
      }
    }
    setShowOnboardingPrompt(false);
  }

  if (!authChecked) {
    return (
      <div className="aura-loader-container">
        <div className="aura-loader-spinner" />
      </div>
    );
  }

  if (!hasSession) {
    return <Navigate to="/login" replace />;
  }

  if (!hydrated) {
    return (
      <div className="aura-loader-container">
        <div className="aura-loader-spinner" />
      </div>
    );
  }

  if (onboardingPromptEligible) {
    return <Navigate to="/comecar" replace />;
  }

  const hideBottomNav = location.pathname === "/checkin" || location.pathname === "/checkin-result";
  const hasPhaseAlert = Boolean(state.phaseTransitionAlert && !state.phaseTransitionAlert.dismissed);
  const hasFollowUp = Boolean(state.pendingFollowUp?.followUpMessage && state.pendingFollowUp.response === null);
  const activeBanner = resolveActiveBanner({ hasPhaseAlert, showOnboarding: false && showOnboardingPrompt, hasFollowUp });

  return (
    <div
      className="aura-layout-root min-h-screen overflow-x-hidden"
      data-airia-phase={moodPhase}
      style={{ ...phaseThemeStyle, color: "var(--on-surface)" }}
    >
      <div className="airia-phase-atmosphere" aria-hidden="true" />
      <AutonomousAIEngine />

      {activeBanner === "onboarding" && (
        <div style={{
          position: "fixed",
          top: "calc(10px + env(safe-area-inset-top))",
          left: 0,
          right: 0,
          zIndex: 520,
          width: "min(calc(100% - 24px), 424px)",
          marginLeft: "auto",
          marginRight: "auto",
          background: "rgba(255,255,255,.96)",
          border: "1px solid var(--phase-border)",
          borderRadius: 18,
          boxShadow: "0 18px 32px rgba(17,24,39,.10)",
          backdropFilter: "blur(16px)",
          padding: "12px 14px",
        }}>
          <div style={{ display: "flex", gap: 10, alignItems: "flex-start" }}>
            <AuraIcon size={22} />
            <div style={{ flex: 1 }}>
              <p style={{ fontSize: 12, fontWeight: 800, color: "var(--text-1)", margin: "0 0 3px" }}>
                {t("onboarding.prompt.title")}
              </p>
              <p style={{ fontSize: 11, color: "var(--text-2)", lineHeight: 1.45, margin: 0 }}>
                {t("onboarding.prompt.body")}
              </p>
              <div style={{ display: "flex", gap: 8, marginTop: 10 }}>
                <button
                  onClick={() => {
                    dismissOnboardingPrompt(true);
                    navigate("/comecar");
                  }}
                  style={{ flex: 1, height: 32, border: "none", borderRadius: 10, background: "var(--cta-primary, #C98A9B)", color: "#fff", fontSize: 11, fontWeight: 800, cursor: "pointer" }}
                >
                  {t("onboarding.prompt.doNow")}
                </button>
                <button
                  onClick={() => dismissOnboardingPrompt(false)}
                  style={{ flex: 1, height: 32, border: "1px solid var(--warm-border-2)", borderRadius: 10, background: "transparent", color: "var(--text-2)", fontSize: 11, fontWeight: 700, cursor: "pointer" }}
                >
                  {l("Depois", "Later")}
                </button>
                <button
                  onClick={() => dismissOnboardingPrompt(true)}
                  style={{ height: 32, border: "none", background: "transparent", color: "var(--text-3)", fontSize: 11, fontWeight: 700, cursor: "pointer" }}
                >
                  {t("onboarding.prompt.notShow")}
                </button>
              </div>
            </div>
          </div>
        </div>
      )}

      {activeBanner === "phase" && (() => {
        const alert = state.phaseTransitionAlert!;
        const cfg = PHASE_ALERT_CONFIG[alert.toPhase] ?? SEVERITY_CONFIG[alert.severity];
        return (
          <div style={{
            position: "fixed", top: 0, left: 0, right: 0, zIndex: 500,
            background: "rgba(255,255,255,.94)", borderBottom: `1px solid ${cfg.border}`,
            backdropFilter: "blur(16px)",
            padding: "10px 16px 12px",
            width: "min(100%, 480px)", marginLeft: "auto", marginRight: "auto",
            boxShadow: "0 10px 24px rgba(17,24,39,.05)",
          }}>
            <div style={{ display: "flex", alignItems: "flex-start", gap: 8 }}>
              <span style={{ fontSize: 18, flexShrink: 0, lineHeight: 1 }}>{cfg.emoji}</span>
              <div style={{ flex: 1 }}>
                <div style={{ display: "flex", alignItems: "center", gap: 6, marginBottom: 2 }}>
                  <span style={{ fontSize: 10, fontWeight: 800, color: cfg.color, textTransform: "uppercase", letterSpacing: ".1em" }}>
                    {t("alerts.phaseTransition", "Mudança de fase")}
                  </span>
                  <span style={{ fontSize: 10, color: "var(--text-3)" }}>
                    {alert.fromLabel} → {alert.toLabel}
                  </span>
                </div>
                <p style={{ fontSize: 12, color: "var(--text-1)", margin: "0 0 4px", lineHeight: 1.5, fontStyle: "italic" }}>
                  "{alert.message}"
                </p>
                {alert.tip && (
                  <p style={{ fontSize: 11, color: cfg.color, margin: 0, lineHeight: 1.4, fontWeight: 600 }}>
                    💡 {alert.tip}
                  </p>
                )}
              </div>
              <button
                onClick={dismissPhaseTransitionAlert}
                style={{ flexShrink: 0, width: 22, height: 22, borderRadius: 6, border: `1px solid ${cfg.border}`, background: "transparent", cursor: "pointer", display: "flex", alignItems: "center", justifyContent: "center" }}
              >
                <X size={12} color={cfg.color} />
              </button>
            </div>
          </div>
        );
      })()}

      {activeBanner === "followup" && (() => {
        const followUp = state.pendingFollowUp!;
        return (
          <div style={{
            position: "fixed", bottom: "calc(80px + env(safe-area-inset-bottom))", left: 0, right: 0, zIndex: 450,
            width: "min(calc(100% - 24px), 424px)", marginLeft: "auto", marginRight: "auto",
            background: "rgba(255,255,255,.96)", borderRadius: 22, border: "1px solid rgba(17,24,39,.06)",
            boxShadow: "0 18px 30px rgba(17,24,39,.08)", backdropFilter: "blur(16px)",
            padding: "12px 14px",
          }}>
            <div style={{ display: "flex", alignItems: "flex-start", gap: 8, marginBottom: 10 }}>
              <span style={{ fontSize: 18, flexShrink: 0 }}>✨</span>
              <div style={{ flex: 1 }}>
                <p style={{ fontSize: 10, fontWeight: 800, color: "var(--accent-peach)", textTransform: "uppercase", letterSpacing: ".1em", margin: "0 0 3px" }}>
                  {t("alerts.auraAsks", "Airia pergunta")}
                </p>
                <p style={{ fontSize: 12, color: "var(--text-1)", margin: 0, lineHeight: 1.5, fontStyle: "italic" }}>
                  "{followUp.followUpMessage}"
                </p>
                <p style={{ fontSize: 10, color: "var(--text-3)", margin: "3px 0 0" }}>
                  {l("Sobre", "About")}: {followUp.suggestionTitle}
                </p>
              </div>
            </div>
            <div style={{ display: "flex", gap: 8 }}>
              <button
                onClick={() => resolveFollowUp("done")}
                style={{ flex: 1, height: 34, borderRadius: 9, border: "none", background: "var(--cta-primary, #C98A9B)", color: "white", fontSize: 12, fontWeight: 700, cursor: "pointer" }}
              >
                {t("alerts.doneButton")}
              </button>
              <button
                onClick={() => resolveFollowUp("skip")}
                style={{ flex: 1, height: 34, borderRadius: 9, border: "1.5px solid var(--warm-border-2)", background: "transparent", color: "var(--text-2)", fontSize: 12, fontWeight: 600, cursor: "pointer" }}
              >
                {t("alerts.skipButton")}
              </button>
            </div>
          </div>
        );
      })()}

      <div className="aura-layout-content" style={{
        paddingTop: activeBanner === "phase"
          ? "calc(80px + env(safe-area-inset-top))"
          : "calc(18px + env(safe-area-inset-top))",
        paddingBottom: hideBottomNav ? "calc(24px + env(safe-area-inset-bottom))" : "calc(96px + env(safe-area-inset-bottom))",
      }}>
        <ErrorBoundary key={location.pathname}>
          <motion.div
            key={location.pathname}
            initial={{ opacity: 0, y: 6 }}
            animate={{ opacity: 1, y: 0 }}
            transition={{ duration: 0.16, ease: [0.22, 1, 0.36, 1] }}
          >
            <Outlet />
          </motion.div>
        </ErrorBoundary>

      </div>

      {!hideBottomNav && createPortal(
      <div
        className="bottom-nav airia-bottom-nav"
        data-tour="nav"
        style={{
          position: "fixed", bottom: 0, left: 0, right: 0,
          width: "100%", maxWidth: 480, margin: "0 auto",
          height: "calc(80px + env(safe-area-inset-bottom))", minHeight: 80,
          padding: "0 16px env(safe-area-inset-bottom)",
          boxSizing: "border-box",
          display: "flex", alignItems: "center", justifyContent: "space-between",
          background: "#ffffff", border: "none", borderTop: "1px solid #e7e1df",
          borderRadius: 0, boxShadow: "none", zIndex: 2147483000, pointerEvents: "auto", touchAction: "manipulation",
        }}
      >
        {pendingRoute && <span className="airia-nav-progress" aria-hidden="true" />}
        <div className="airia-nav-side" style={{ display: "flex", flex: "1 1 0", minWidth: 0, justifyContent: "space-around", alignItems: "center" }}>
          {leftNavItems.map(renderNavItem)}
        </div>
        <button
          key={centerNavItem.route}
          type="button"
          className={`airia-nav-center${location.pathname === centerNavItem.route ? " active" : ""}`}
          data-tour="nav-center"
          aria-label={l("Novo objetivo rápido: falar ou escrever", "Quick new goal: speak or write")}
          style={{
            appearance: "none", WebkitAppearance: "none",
            flex: "0 0 64px", width: 64, minWidth: 64, height: 64, minHeight: 64,
            marginTop: -24, padding: 0,
            display: "flex", alignItems: "center", justifyContent: "center",
            borderRadius: 9999, background: "#fffdf9",
            border: "2px solid #D8B7C8",
            boxShadow: "0 4px 6px -1px rgba(0,0,0,.1), 0 2px 4px -2px rgba(0,0,0,.1)",
            cursor: "pointer",
          }}
          onClick={() => { tapHaptic(); setQuickObjectiveOpen(true); }}
        >
          <svg viewBox="0 0 64 64" className="airia-nav-center-mascot" aria-hidden="true" style={{ display: "block", width: 48, height: 48, flex: "none" }}>
            <path d="M 32 8 C 48 8, 56 20, 56 35 C 56 50, 46 56, 32 56 C 18 56, 8 50, 8 35 C 8 20, 16 8, 32 8 Z" fill="#FFFDF9" />
            <ellipse cx="18" cy="37" rx="5" ry="3" fill="#FDB2BF" />
            <ellipse cx="46" cy="37" rx="5" ry="3" fill="#FDB2BF" />
            <circle cx="24" cy="30" r="2.5" fill="#1D1B1A" />
            <circle cx="40" cy="30" r="2.5" fill="#1D1B1A" />
            <path d="M 28 36 Q 32 40 36 36" fill="none" stroke="#1D1B1A" strokeWidth="2" strokeLinecap="round" />
          </svg>
        </button>
        <div className="airia-nav-side" style={{ display: "flex", flex: "1 1 0", minWidth: 0, justifyContent: "space-around", alignItems: "center" }}>
          {rightNavItems.map(renderNavItem)}
        </div>
      </div>
      , document.body)}
      <QuickObjectiveSheet open={quickObjectiveOpen} onClose={() => setQuickObjectiveOpen(false)} />
    </div>
  );
}
