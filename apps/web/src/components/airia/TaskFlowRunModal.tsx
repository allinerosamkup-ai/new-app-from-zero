import { useEffect, useState } from "react";
import { AnimatePresence, motion } from "framer-motion";
import { Check, Pause, Play, Sparkles, Wind, X } from "lucide-react";
import { successHaptic, tapHaptic } from "../../utils/haptics";
import { useLocalizedCopy } from "../../i18n";
import {
  recordFlowSession,
  type FlowRating,
} from "../../features/aura/presence-flow";
import { getLocalDateKey } from "../../utils/day-context";

function formatElapsed(totalSeconds: number): string {
  const mins = Math.floor(totalSeconds / 60);
  const secs = totalSeconds % 60;
  return `${String(mins).padStart(2, "0")}:${String(secs).padStart(2, "0")}`;
}

export type ActiveFocusTask = {
  id: string;
  title: string;
  goalTitle?: string | null;
  intention?: string | null;
  humor?: number | null;
  energia?: number | null;
  cyclePhase?: string | null;
};

export function TaskFlowRunModal({
  task,
  onClose,
  onComplete,
}: {
  task: ActiveFocusTask | null;
  onClose: () => void;
  onComplete: (task: ActiveFocusTask, info: { durationSec: number; rating: FlowRating | null }) => void | Promise<void>;
}) {
  const l = useLocalizedCopy();
  const [running, setRunning] = useState(true);
  const [elapsedSec, setElapsedSec] = useState(0);
  const [groundingSec, setGroundingSec] = useState(0);
  const [phase, setPhase] = useState<"running" | "celebrating">("running");
  const [submitting, setSubmitting] = useState(false);

  useEffect(() => {
    if (!task) {
      setRunning(true);
      setElapsedSec(0);
      setGroundingSec(0);
      setPhase("running");
      setSubmitting(false);
      return;
    }
    setRunning(true);
    setElapsedSec(0);
    setGroundingSec(0);
    setPhase("running");
    setSubmitting(false);
  }, [task?.id]);

  useEffect(() => {
    if (!task || phase !== "running" || !running) return;
    const id = window.setInterval(() => {
      setGroundingSec((g) => (g > 0 ? g - 1 : 0));
      setElapsedSec((s) => s + 1);
    }, 1000);
    return () => window.clearInterval(id);
  }, [task, phase, running]);

  const handleFinishAction = () => {
    if (!task) return;
    successHaptic();
    setRunning(false);
    setPhase("celebrating");
  };

  const handleConfirmRating = async (rating: FlowRating | null) => {
    if (!task || submitting) return;
    setSubmitting(true);
    tapHaptic();
    if (rating) {
      recordFlowSession({
        id: `${task.id}-${Date.now()}`,
        title: task.title,
        date: getLocalDateKey(),
        durationSec: elapsedSec,
        rating,
        humor: task.humor ?? null,
        energia: task.energia ?? null,
        cyclePhase: task.cyclePhase ?? null,
      });
    }
    try {
      await onComplete(task, { durationSec: elapsedSec, rating });
    } finally {
      setSubmitting(false);
      onClose();
    }
  };

  const isGrounding = groundingSec > 0;
  const breathCue = isGrounding
    ? (groundingSec % 8 >= 4 ? l("Inspira...", "Inhale...") : l("Solta...", "Exhale..."))
    : null;

  return (
    <AnimatePresence>
      {task && (
        <motion.div
          role="dialog"
          aria-modal="true"
          aria-label={task.title}
          initial={{ opacity: 0 }}
          animate={{ opacity: 1 }}
          exit={{ opacity: 0 }}
          transition={{ duration: 0.22 }}
          style={{
            position: "fixed",
            inset: 0,
            zIndex: 920,
            background: "linear-gradient(180deg, color-mix(in srgb, var(--phase-bg) 96%, #FFFFFF), color-mix(in srgb, var(--phase-bg-subtle) 98%, var(--phase-accent-soft)))",
            backdropFilter: "blur(14px)",
            display: "flex",
            flexDirection: "column",
            alignItems: "center",
            justifyContent: "space-between",
            padding: "calc(18px + env(safe-area-inset-top)) 22px calc(26px + env(safe-area-inset-bottom))",
          }}
        >
          {/* Top bar */}
          <div style={{ width: "min(100%, 440px)", display: "flex", alignItems: "center", justifyContent: "space-between" }}>
            <div style={{ display: "inline-flex", alignItems: "center", gap: 8, fontSize: 12, fontWeight: 800, color: "var(--phase-accent-text)", letterSpacing: ".06em", textTransform: "uppercase" }}>
              <motion.span
                animate={running && phase === "running" ? { scale: [1, 1.4, 1], opacity: [0.6, 1, 0.6] } : { scale: 1, opacity: 0.45 }}
                transition={{ duration: 2.2, repeat: Infinity, ease: "easeInOut" }}
                style={{ width: 8, height: 8, borderRadius: "50%", background: "var(--phase-accent-solid)" }}
              />
              <span>
                {phase === "celebrating"
                  ? l("Concluída", "Completed")
                  : isGrounding
                    ? l("Aterrando no agora", "Grounding now")
                    : running
                      ? l("Em andamento", "In progress")
                      : l("Pausada", "Paused")}
              </span>
            </div>

            <button
              type="button"
              onClick={() => {
                if (phase === "celebrating") {
                  void handleConfirmRating(null);
                } else {
                  tapHaptic();
                  onClose();
                }
              }}
              aria-label={l("Fechar", "Close")}
              style={{
                width: 38,
                height: 38,
                borderRadius: "50%",
                border: "1px solid rgba(17, 24, 39, 0.08)",
                background: "rgba(255, 255, 255, 0.86)",
                display: "grid",
                placeItems: "center",
                cursor: "pointer",
                color: "#374151",
              }}
            >
              <X size={17} />
            </button>
          </div>

          {/* Center animated living ring */}
          <AnimatePresence mode="wait">
            {phase === "running" ? (
              <motion.div
                key="running"
                initial={{ opacity: 0, scale: 0.92 }}
                animate={{ opacity: 1, scale: 1 }}
                exit={{ opacity: 0, scale: 0.92 }}
                transition={{ duration: 0.24 }}
                style={{
                  width: "min(100%, 420px)",
                  display: "flex",
                  flexDirection: "column",
                  alignItems: "center",
                  textAlign: "center",
                  gap: 22,
                }}
              >
                <div style={{ position: "relative", width: 220, height: 220, display: "grid", placeItems: "center" }}>
                  {/* Outer breathing wave */}
                  <motion.div
                    animate={
                      running
                        ? {
                            scale: isGrounding ? [0.92, 1.24, 0.92] : [0.96, 1.12, 0.96],
                            opacity: [0.22, 0.48, 0.22],
                          }
                        : { scale: 0.96, opacity: 0.16 }
                    }
                    transition={{ duration: isGrounding ? 8 : 4.2, repeat: Infinity, ease: "easeInOut" }}
                    style={{
                      position: "absolute",
                      width: 204,
                      height: 204,
                      borderRadius: "50%",
                      background: "radial-gradient(circle, color-mix(in srgb, var(--phase-accent) 48%, transparent), transparent 72%)",
                    }}
                  />

                  {/* Orbiting luminous progress arc */}
                  <motion.svg
                    width="184"
                    height="184"
                    viewBox="0 0 184 184"
                    animate={running ? { rotate: 360 } : { rotate: 0 }}
                    transition={running ? { duration: 14, repeat: Infinity, ease: "linear" } : { duration: 0.4 }}
                    style={{ position: "absolute" }}
                  >
                    <circle
                      cx="92"
                      cy="92"
                      r="84"
                      fill="none"
                      stroke="color-mix(in srgb, var(--phase-accent) 22%, transparent)"
                      strokeWidth="3"
                    />
                    <circle
                      cx="92"
                      cy="92"
                      r="84"
                      fill="none"
                      stroke="var(--phase-accent-solid)"
                      strokeWidth="3.5"
                      strokeLinecap="round"
                      strokeDasharray="138 390"
                    />
                  </motion.svg>

                  {/* Core circle */}
                  <motion.div
                    animate={
                      running
                        ? { scale: isGrounding ? [0.9, 1.1, 0.9] : [0.985, 1.03, 0.985] }
                        : { scale: 0.98 }
                    }
                    transition={{ duration: isGrounding ? 8 : 4.2, repeat: Infinity, ease: "easeInOut" }}
                    style={{
                      width: 144,
                      height: 144,
                      borderRadius: "50%",
                      background: "var(--airia-surface-strong)",
                      border: "1.5px solid var(--phase-border)",
                      boxShadow: "0 16px 40px var(--phase-aura-glow)",
                      display: "flex",
                      flexDirection: "column",
                      alignItems: "center",
                      justifyContent: "center",
                      gap: 4,
                    }}
                  >
                    {isGrounding ? (
                      <>
                        <Wind size={20} color="var(--phase-accent-solid)" />
                        <span style={{ fontSize: 15, fontWeight: 800, color: "var(--phase-accent-text)" }}>{breathCue}</span>
                        <span style={{ fontSize: 12, fontWeight: 700, color: "var(--text-3)", fontVariantNumeric: "tabular-nums" }}>
                          {groundingSec}s
                        </span>
                      </>
                    ) : (
                      <>
                        <Sparkles size={18} color="var(--phase-accent-solid)" />
                        <span style={{ fontSize: 28, fontWeight: 800, color: "var(--text-1)", fontVariantNumeric: "tabular-nums", letterSpacing: "-0.02em" }}>
                          {formatElapsed(elapsedSec)}
                        </span>
                      </>
                    )}
                  </motion.div>
                </div>

                <div style={{ display: "flex", flexDirection: "column", gap: 6 }}>
                  {task.goalTitle && (
                    <span style={{ fontSize: 12, fontWeight: 700, color: "var(--phase-accent-text)" }}>
                      {task.goalTitle}
                    </span>
                  )}
                  <h1 style={{ margin: 0, fontSize: 22, fontWeight: 800, lineHeight: 1.25, color: "var(--text-1)", textWrap: "balance" }}>
                    {task.title}
                  </h1>
                  {task.intention && (
                    <p style={{ margin: "2px 0 0", fontSize: 13.5, color: "#4B5563", fontStyle: "italic" }}>
                      “{task.intention}”
                    </p>
                  )}
                </div>
              </motion.div>
            ) : (
              <motion.div
                key="celebrating"
                initial={{ opacity: 0, scale: 0.88 }}
                animate={{ opacity: 1, scale: 1 }}
                transition={{ type: "spring", stiffness: 310, damping: 24 }}
                style={{
                  width: "min(100%, 400px)",
                  display: "flex",
                  flexDirection: "column",
                  alignItems: "center",
                  textAlign: "center",
                  gap: 18,
                }}
              >
                <div style={{ position: "relative", width: 124, height: 124, display: "grid", placeItems: "center" }}>
                  <motion.div
                    initial={{ scale: 0.6, opacity: 0.7 }}
                    animate={{ scale: 1.85, opacity: 0 }}
                    transition={{ duration: 0.9, ease: "easeOut" }}
                    style={{
                      position: "absolute",
                      width: 96,
                      height: 96,
                      borderRadius: "50%",
                      border: "3px solid var(--phase-accent)",
                    }}
                  />
                  <div
                    style={{
                      width: 92,
                      height: 92,
                      borderRadius: "50%",
                      background: "var(--phase-accent-solid)",
                      color: "#FFFFFF",
                      display: "grid",
                      placeItems: "center",
                      boxShadow: "0 14px 32px var(--phase-aura-glow)",
                    }}
                  >
                    <Check size={42} strokeWidth={2.8} />
                  </div>
                </div>

                <div>
                  <h2 style={{ margin: 0, fontSize: 23, fontWeight: 800, color: "var(--text-1)" }}>
                    {l("Feito.", "Done.")}
                  </h2>
                  <p style={{ margin: "4px 0 0", fontSize: 13.5, color: "var(--text-2)", fontVariantNumeric: "tabular-nums" }}>
                    {task.title} · {formatElapsed(elapsedSec)}
                  </p>
                </div>

                <div style={{ width: "100%", marginTop: 6 }}>
                  <p style={{ margin: "0 0 10px", fontSize: 13.5, fontWeight: 800, color: "var(--text-1)" }}>
                    {l("Você entrou em estado de flow?", "Did you enter flow?")}
                  </p>
                  <div style={{ display: "grid", gridTemplateColumns: "repeat(3, minmax(0, 1fr))", gap: 8 }}>
                    {([
                      { id: "yes", labelPt: "Sim", labelEn: "Yes" },
                      { id: "partial", labelPt: "Um pouco", labelEn: "A bit" },
                      { id: "no", labelPt: "Não", labelEn: "No" },
                    ] as const).map((opt) => (
                      <button
                        key={opt.id}
                        type="button"
                        disabled={submitting}
                        onClick={() => void handleConfirmRating(opt.id)}
                        style={{
                          minHeight: 48,
                          borderRadius: 15,
                          border: "1.5px solid var(--phase-border)",
                          background: opt.id === "yes" ? "var(--phase-accent-soft)" : "var(--airia-surface-strong)",
                          color: opt.id === "yes" ? "var(--phase-accent-text)" : "var(--text-1)",
                          fontSize: 14,
                          fontWeight: 800,
                          cursor: "pointer",
                        }}
                      >
                        {l(opt.labelPt, opt.labelEn)}
                      </button>
                    ))}
                  </div>
                </div>
              </motion.div>
            )}
          </AnimatePresence>

          {/* Bottom controls */}
          <div style={{ width: "min(100%, 420px)", display: "flex", flexDirection: "column", gap: 10 }}>
            {phase === "running" ? (
              <>
                <button
                  type="button"
                  onClick={handleFinishAction}
                  style={{
                    width: "100%",
                    minHeight: 54,
                    borderRadius: 999,
                    border: 0,
                    background: "var(--phase-accent-solid)",
                    color: "#FFFFFF",
                    fontSize: 15.5,
                    fontWeight: 800,
                    cursor: "pointer",
                    display: "inline-flex",
                    alignItems: "center",
                    justifyContent: "center",
                    gap: 8,
                    boxShadow: "0 10px 24px var(--phase-aura-glow)",
                  }}
                >
                  <Check size={19} strokeWidth={2.6} />
                  <span>{l("Concluir ação", "Complete action")}</span>
                </button>

                <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: 8 }}>
                  <button
                    type="button"
                    onClick={() => {
                      tapHaptic();
                      setRunning((r) => !r);
                    }}
                    style={{
                      minHeight: 44,
                      borderRadius: 999,
                      border: "1px solid var(--airia-border)",
                      background: "var(--airia-surface-strong)",
                      color: "var(--text-1)",
                      fontSize: 13.5,
                      fontWeight: 700,
                      cursor: "pointer",
                      display: "inline-flex",
                      alignItems: "center",
                      justifyContent: "center",
                      gap: 6,
                    }}
                  >
                    {running ? <Pause size={15} /> : <Play size={15} />}
                    <span>{running ? l("Pausar", "Pause") : l("Retomar", "Resume")}</span>
                  </button>

                  <button
                    type="button"
                    onClick={() => {
                      tapHaptic();
                      setGroundingSec((g) => (g > 0 ? 0 : 24));
                      setRunning(true);
                    }}
                    style={{
                      minHeight: 44,
                      borderRadius: 999,
                      border: "1px solid var(--phase-border)",
                      background: isGrounding ? "var(--phase-accent-soft)" : "var(--airia-surface-strong)",
                      color: "var(--phase-accent-text)",
                      fontSize: 13.5,
                      fontWeight: 700,
                      cursor: "pointer",
                      display: "inline-flex",
                      alignItems: "center",
                      justifyContent: "center",
                      gap: 6,
                    }}
                  >
                    <Wind size={15} />
                    <span>{isGrounding ? l("Ir para ação", "Back to task") : l("Respirar 24s", "Breathe 24s")}</span>
                  </button>
                </div>
              </>
            ) : (
              <button
                type="button"
                disabled={submitting}
                onClick={() => void handleConfirmRating(null)}
                style={{
                  background: "none",
                  border: 0,
                  padding: 10,
                  fontSize: 13,
                  fontWeight: 700,
                  color: "#6B7280",
                  cursor: "pointer",
                }}
              >
                {l("Pular e voltar", "Skip and return")}
              </button>
            )}
          </div>
        </motion.div>
      )}
    </AnimatePresence>
  );
}
