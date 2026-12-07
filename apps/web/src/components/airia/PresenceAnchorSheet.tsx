import { useEffect, useState } from "react";
import { AnimatePresence, motion } from "framer-motion";
import { Check, Wind, X } from "lucide-react";
import { successHaptic, tapHaptic } from "../../utils/haptics";
import { useLocalizedCopy } from "../../i18n";

type BreathPhase = {
  id: "inhale" | "hold" | "exhale";
  labelPt: string;
  labelEn: string;
  seconds: number;
  scale: number;
};

const PHASES: BreathPhase[] = [
  { id: "inhale", labelPt: "Inspira", labelEn: "Inhale", seconds: 4, scale: 1.24 },
  { id: "hold", labelPt: "Segura", labelEn: "Hold", seconds: 2, scale: 1.24 },
  { id: "exhale", labelPt: "Solta devagar", labelEn: "Exhale slowly", seconds: 6, scale: 0.84 },
];

const TOTAL_CYCLES = 3;

export function PresenceAnchorSheet({
  open,
  onClose,
  onGrounded,
}: {
  open: boolean;
  onClose: () => void;
  onGrounded?: () => void;
}) {
  const l = useLocalizedCopy();
  const [cycle, setCycle] = useState(1);
  const [phaseIdx, setPhaseIdx] = useState(0);
  const [secondsLeft, setSecondsLeft] = useState(PHASES[0].seconds);
  const [completed, setCompleted] = useState(false);

  useEffect(() => {
    if (!open) {
      setCycle(1);
      setPhaseIdx(0);
      setSecondsLeft(PHASES[0].seconds);
      setCompleted(false);
      return;
    }

    if (completed) return;

    const timer = window.setInterval(() => {
      setSecondsLeft((prev) => {
        if (prev > 1) return prev - 1;

        setPhaseIdx((curPhase) => {
          const nextPhase = curPhase + 1;
          if (nextPhase < PHASES.length) {
            tapHaptic();
            setSecondsLeft(PHASES[nextPhase].seconds);
            return nextPhase;
          }
          setCycle((curCycle) => {
            if (curCycle >= TOTAL_CYCLES) {
              successHaptic();
              setCompleted(true);
              return curCycle;
            }
            tapHaptic();
            setSecondsLeft(PHASES[0].seconds);
            return curCycle + 1;
          });
          return 0;
        });
        return 1;
      });
    }, 1000);

    return () => window.clearInterval(timer);
  }, [open, completed]);

  const phase = PHASES[phaseIdx] ?? PHASES[0];

  return (
    <AnimatePresence>
      {open && (
        <motion.div
          role="dialog"
          aria-modal="true"
          aria-label={l("Voltar ao presente", "Return to the present")}
          initial={{ opacity: 0 }}
          animate={{ opacity: 1 }}
          exit={{ opacity: 0 }}
          transition={{ duration: 0.2 }}
          onClick={onClose}
          style={{
            position: "fixed",
            inset: 0,
            zIndex: 900,
            background: "rgba(24, 34, 28, 0.42)",
            backdropFilter: "blur(8px)",
            display: "flex",
            alignItems: "center",
            justifyContent: "center",
            padding: 20,
          }}
        >
          <motion.div
            initial={{ opacity: 0, scale: 0.94, y: 18 }}
            animate={{ opacity: 1, scale: 1, y: 0 }}
            exit={{ opacity: 0, scale: 0.96, y: 12 }}
            transition={{ type: "spring", stiffness: 320, damping: 28 }}
            onClick={(e) => e.stopPropagation()}
            style={{
              width: "min(100%, 380px)",
              borderRadius: 28,
              background: "var(--phase-surface)",
              border: "1px solid var(--phase-border)",
              boxShadow: "0 24px 60px var(--phase-aura-glow)",
              padding: "22px 22px 24px",
              display: "flex",
              flexDirection: "column",
              alignItems: "center",
              textAlign: "center",
              gap: 18,
              position: "relative",
            }}
          >
            <button
              type="button"
              onClick={onClose}
              aria-label={l("Fechar", "Close")}
              style={{
                position: "absolute",
                top: 14,
                right: 14,
                width: 36,
                height: 36,
                borderRadius: "50%",
                border: "1px solid var(--airia-border)",
                background: "var(--airia-surface-strong)",
                display: "grid",
                placeItems: "center",
                cursor: "pointer",
                color: "var(--text-2)",
              }}
            >
              <X size={16} />
            </button>

            <div style={{ display: "inline-flex", alignItems: "center", gap: 6, fontSize: 11, fontWeight: 800, letterSpacing: ".1em", textTransform: "uppercase", color: "var(--phase-accent-text)" }}>
              <Wind size={14} />
              <span>{l("Estado presente", "Present moment")}</span>
            </div>

            {!completed ? (
              <>
                <div style={{ position: "relative", width: 196, height: 196, display: "grid", placeItems: "center" }}>
                  <motion.div
                    animate={{ scale: phase.scale * 1.12, opacity: phase.id === "exhale" ? 0.22 : 0.42 }}
                    transition={{ duration: phase.seconds, ease: "easeInOut" }}
                    style={{
                      position: "absolute",
                      width: 148,
                      height: 148,
                      borderRadius: "50%",
                      background: "radial-gradient(circle, color-mix(in srgb, var(--phase-accent) 52%, transparent), transparent 72%)",
                    }}
                  />
                  <motion.div
                    animate={{ scale: phase.scale }}
                    transition={{ duration: phase.seconds, ease: "easeInOut" }}
                    style={{
                      width: 124,
                      height: 124,
                      borderRadius: "50%",
                      background: "linear-gradient(145deg, var(--phase-accent-solid), var(--phase-accent))",
                      border: "2px solid color-mix(in srgb, var(--phase-accent-solid) 65%, #FFFFFF)",
                      boxShadow: "0 12px 32px var(--phase-aura-glow)",
                      display: "flex",
                      flexDirection: "column",
                      alignItems: "center",
                      justifyContent: "center",
                      color: "#FFFFFF",
                    }}
                  >
                    <span style={{ fontSize: 16, fontWeight: 800, lineHeight: 1.15 }}>
                      {l(phase.labelPt, phase.labelEn)}
                    </span>
                    <span style={{ fontSize: 22, fontWeight: 800, fontVariantNumeric: "tabular-nums", marginTop: 2 }}>
                      {secondsLeft}
                    </span>
                  </motion.div>
                </div>

                <div>
                  <p style={{ margin: 0, fontSize: 14, fontWeight: 700, color: "var(--text-1)" }}>
                    {l("Sinta os pés no chão e solte os ombros.", "Feel your feet grounded and drop your shoulders.")}
                  </p>
                  <p style={{ margin: "4px 0 0", fontSize: 12, color: "var(--text-3)", fontVariantNumeric: "tabular-nums" }}>
                    {l(`Ciclo ${cycle} de ${TOTAL_CYCLES}`, `Cycle ${cycle} of ${TOTAL_CYCLES}`)}
                  </p>
                </div>

                <button
                  type="button"
                  onClick={() => {
                    successHaptic();
                    onGrounded?.();
                    onClose();
                  }}
                  style={{
                    width: "100%",
                    minHeight: 46,
                    borderRadius: 999,
                    border: "1.5px solid var(--phase-border)",
                    background: "var(--phase-accent-soft)",
                    color: "var(--phase-accent-text)",
                    fontSize: 14,
                    fontWeight: 700,
                    cursor: "pointer",
                  }}
                >
                  {l("Já estou presente", "I'm grounded now")}
                </button>
              </>
            ) : (
              <>
                <motion.div
                  initial={{ scale: 0.6, opacity: 0 }}
                  animate={{ scale: 1, opacity: 1 }}
                  transition={{ type: "spring", stiffness: 300, damping: 20 }}
                  style={{
                    width: 88,
                    height: 88,
                    borderRadius: "50%",
                    background: "var(--phase-accent-solid)",
                    color: "#FFFFFF",
                    display: "grid",
                    placeItems: "center",
                    margin: "12px 0",
                    boxShadow: "0 12px 28px var(--phase-aura-glow)",
                  }}
                >
                  <Check size={38} strokeWidth={2.8} />
                </motion.div>
                <h2 style={{ margin: 0, fontSize: 20, fontWeight: 800, color: "var(--text-1)" }}>
                  {l("Aqui e agora.", "Here and now.")}
                </h2>
                <p style={{ margin: 0, fontSize: 13.5, color: "var(--text-2)" }}>
                  {l("Mente mais calma para escolher ou entrar em flow.", "Calmer mind to choose or step into flow.")}
                </p>
                <button
                  type="button"
                  onClick={() => {
                    onGrounded?.();
                    onClose();
                  }}
                  style={{
                    width: "100%",
                    minHeight: 50,
                    borderRadius: 999,
                    border: 0,
                    background: "var(--phase-accent-solid)",
                    color: "#FFFFFF",
                    fontSize: 15,
                    fontWeight: 800,
                    cursor: "pointer",
                    boxShadow: "0 10px 24px var(--phase-aura-glow)",
                  }}
                >
                  {l("Voltar ao meu dia", "Back to my day")}
                </button>
              </>
            )}
          </motion.div>
        </motion.div>
      )}
    </AnimatePresence>
  );
}
