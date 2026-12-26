import { useCallback, useEffect, useState } from "react";
import { AnimatePresence, motion } from "framer-motion";
import { ArrowRight, X } from "lucide-react";
import { tapHaptic } from "../../utils/haptics";
import { useLocalizedCopy } from "../../i18n";
import { AiriaMascot } from "./AiriaMascot";

type TourStep = {
  target: string;
  titlePt: string;
  titleEn: string;
  hintPt: string;
  hintEn: string;
};

const STEPS: TourStep[] = [
  { target:"presence", titlePt:"Hoje, sua área central", titleEn:"Today, your home base", hintPt:"Eu sou a Airia. Aqui você vê como está, sua frase do estado e a próxima ação. Seu gráfico já nasceu das suas respostas.", hintEn:"I am Airia. Here you see your state, your sentence and next action. Your chart was born from your answers." },
  { target:"nav-journal", titlePt:"Diário: falar e escrever", titleEn:"Journal: speak and write", hintPt:"Aqui você se expressa falando ou escrevendo, sem precisar organizar tudo antes. Eu guardo e cruzo com seu estado.", hintEn:"Express yourself by speaking or writing. I keep it and cross it with your state." },
  { target:"nav-goals", titlePt:"Objetivos", titleEn:"Goals", hintPt:"Seu objetivo do começo já está aqui, em passos pequenos que cabem no seu humor e na sua energia de cada dia.", hintEn:"Your starting goal is here, in small steps that fit your daily mood and energy." },
  { target:"nav-insights", titlePt:"Padrões", titleEn:"Patterns", hintPt:"Aqui seu padrão nasce preenchido e fica mais firme: melhores dias, janela de cuidado e o que ajuda ou pesa.", hintEn:"Your pattern starts filled in and grows steadier: best days, care window and what helps or weighs." },
  { target:"nav-center", titlePt:"Eu, no centro: check-in", titleEn:"Me, in the center: check-in", hintPt:"Toque em mim para registrar como está em menos de 1 minuto. É assim que eu aprendo seu ritmo de verdade.", hintEn:"Tap me to log how you feel in under 1 minute. That is how I learn your real rhythm." },
];

type Rect = { top: number; left: number; width: number; height: number };

export function FirstDayTour({
  open,
  onDismiss,
}: {
  open: boolean;
  onDismiss: () => void;
}) {
  const l = useLocalizedCopy();
  const [availableSteps, setAvailableSteps] = useState<TourStep[]>([]);
  const [stepIdx, setStepIdx] = useState(0);
  const [rect, setRect] = useState<Rect | null>(null);

  const measureCurrent = useCallback((steps: TourStep[], idx: number) => {
    const step = steps[idx];
    if (!step) {
      setRect(null);
      return;
    }
    const el = document.querySelector<HTMLElement>(`[data-tour="${step.target}"]`);
    if (!el) {
      setRect(null);
      return;
    }
    if (!step.target.startsWith("nav")) {
      el.scrollIntoView({ behavior: "smooth", block: "center" });
    }
    window.setTimeout(() => {
      const box = el.getBoundingClientRect();
      if (box.width > 0 && box.height > 0) {
        setRect({
          top: Math.max(8, box.top - 6),
          left: Math.max(8, box.left - 6),
          width: Math.min(window.innerWidth - 16, box.width + 12),
          height: Math.min(window.innerHeight - 16, box.height + 12),
        });
      }
    }, step.target.startsWith("nav") ? 40 : 220);
  }, []);

  useEffect(() => {
    if (!open) return;
    const found = STEPS.filter((s) => Boolean(document.querySelector(`[data-tour="${s.target}"]`)));
    if (found.length === 0) {
      onDismiss();
      return;
    }
    setAvailableSteps(found);
    setStepIdx(0);
    measureCurrent(found, 0);
  }, [open, measureCurrent, onDismiss]);

  useEffect(() => {
    if (!open || availableSteps.length === 0) return;
    measureCurrent(availableSteps, stepIdx);
    const onResize = () => measureCurrent(availableSteps, stepIdx);
    window.addEventListener("resize", onResize);
    return () => window.removeEventListener("resize", onResize);
  }, [open, availableSteps, stepIdx, measureCurrent]);

  const current = availableSteps[stepIdx];
  if (!open || !current) return null;

  const isLast = stepIdx >= availableSteps.length - 1;
  const placeAbove = rect ? rect.top + rect.height > window.innerHeight * 0.62 : false;
  const tooltipTop = rect
    ? placeAbove
      ? Math.max(16, rect.top - 148)
      : Math.min(window.innerHeight - 164, rect.top + rect.height + 14)
    : window.innerHeight * 0.4;

  return (
    <AnimatePresence>
      <motion.div
        role="dialog"
        aria-modal="true"
        aria-label={l("Guia rápido do primeiro dia", "Quick first-day tour")}
        initial={{ opacity: 0 }}
        animate={{ opacity: 1 }}
        exit={{ opacity: 0 }}
        transition={{ duration: 0.2 }}
        style={{
          position: "fixed",
          inset: 0,
          zIndex: 940,
          pointerEvents: "auto",
        }}
      >
        {/* Spotlight highlight ring + dim cutout via box-shadow */}
        {rect && (
          <motion.div
            animate={{
              top: rect.top,
              left: rect.left,
              width: rect.width,
              height: rect.height,
            }}
            transition={{ type: "spring", stiffness: 320, damping: 30 }}
            style={{
              position: "fixed",
              borderRadius: 22,
              boxShadow: "0 0 0 9999px rgba(18, 28, 22, 0.56)",
              border: "2px solid var(--phase-accent)",
              pointerEvents: "none",
            }}
          >
            <motion.div
              animate={{ scale: [1, 1.04, 1], opacity: [0.8, 0.25, 0.8] }}
              transition={{ duration: 1.8, repeat: Infinity, ease: "easeInOut" }}
              style={{
                position: "absolute",
                inset: -5,
                borderRadius: 26,
                border: "2px solid color-mix(in srgb, var(--phase-accent) 78%, transparent)",
              }}
            />
          </motion.div>
        )}

        {/* Click outside dismisses? Tap backdrop advances gently */}
        <motion.div
          key={current.target}
          initial={{ opacity: 0, y: placeAbove ? 10 : -10, scale: 0.96 }}
          animate={{ opacity: 1, y: 0, scale: 1 }}
          exit={{ opacity: 0, scale: 0.96 }}
          transition={{ type: "spring", stiffness: 360, damping: 28 }}
          style={{
            position: "fixed",
            top: tooltipTop,
            left: "50%",
            transform: "translateX(-50%)",
            width: "min(calc(100% - 32px), 340px)",
            borderRadius: 22,
            background: "var(--phase-surface)",
            border: "1px solid var(--phase-border)",
            boxShadow: "0 20px 44px rgba(16, 26, 20, 0.24)",
            padding: "14px 16px",
            display: "flex",
            flexDirection: "column",
            gap: 10,
          }}
        >
          <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", gap: 8 }}>
            <div style={{ display: "inline-flex", alignItems: "center", gap: 6, color: "var(--phase-accent-text)", fontSize: 12, fontWeight: 800 }}>
              <AiriaMascot size={44} decorative />
              <span>{l(current.titlePt, current.titleEn)}</span>
            </div>
            <button
              type="button"
              onClick={() => {
                tapHaptic();
                onDismiss();
              }}
              aria-label={l("Pular guia", "Skip tour")}
              style={{
                border: 0,
                background: "transparent",
                color: "#6B7280",
                cursor: "pointer",
                padding: 4,
                display: "grid",
                placeItems: "center",
              }}
            >
              <X size={15} />
            </button>
          </div>

          <p style={{ margin: 0, fontSize: 13.5, lineHeight: 1.4, color: "var(--text-1)", fontWeight: 600 }}>
            {l(current.hintPt, current.hintEn)}
          </p>

          <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", marginTop: 2 }}>
            <div style={{ display: "flex", gap: 5 }}>
              {availableSteps.map((s, i) => (
                <span
                  key={s.target}
                  style={{
                    width: i === stepIdx ? 16 : 6,
                    height: 6,
                    borderRadius: 999,
                    background: i === stepIdx ? "var(--phase-accent-solid)" : "color-mix(in srgb, var(--phase-accent) 30%, transparent)",
                    transition: "width 200ms ease, background 200ms ease",
                  }}
                />
              ))}
            </div>

            <div style={{ display: "flex", alignItems: "center", gap: 8 }}>
              {!isLast && (
                <button
                  type="button"
                  onClick={() => {
                    tapHaptic();
                    onDismiss();
                  }}
                  style={{
                    border: 0,
                    background: "transparent",
                    color: "#6B7280",
                    fontSize: 12,
                    fontWeight: 700,
                    cursor: "pointer",
                    padding: "6px 8px",
                  }}
                >
                  {l("Pular", "Skip")}
                </button>
              )}
              <button
                type="button"
                onClick={() => {
                  tapHaptic();
                  if (isLast) onDismiss();
                  else setStepIdx((i) => i + 1);
                }}
                style={{
                  minHeight: 34,
                  padding: "0 14px",
                  borderRadius: 999,
                  border: 0,
                  background: "var(--phase-accent-solid)",
                  color: "#FFFFFF",
                  fontSize: 12.5,
                  fontWeight: 800,
                  cursor: "pointer",
                  display: "inline-flex",
                  alignItems: "center",
                  gap: 5,
                }}
              >
                <span>{isLast ? l("Pronto", "Got it") : l("Próximo", "Next")}</span>
                {!isLast && <ArrowRight size={13} />}
              </button>
            </div>
          </div>
        </motion.div>
      </motion.div>
    </AnimatePresence>
  );
}
