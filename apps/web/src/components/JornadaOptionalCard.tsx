import { useEffect, useState } from "react";
import { useNavigate } from "react-router-dom";
import { Check, Compass, Lock } from "lucide-react";
import { api } from "../lib/api";
import { useLocalizedCopy } from "../i18n";
import { tapHaptic } from "../utils/haptics";
import { buildJornadaObjectivePayload, type JornadaStepLike } from "./jornada-optional.helpers";

type JornadaData = { steps: JornadaStepLike[]; currentStep: number; completed: number[] };

/**
 * Jornada Consigo Mesmo é opcional e mora no Diário/Objetivos — nunca na
 * página inicial. Apertar cria o objetivo do passo atual diretamente.
 */
export function JornadaOptionalCard({ onCreated }: { onCreated?: () => void | Promise<void> }) {
  const l = useLocalizedCopy();
  const navigate = useNavigate();
  const [data, setData] = useState<JornadaData | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState(false);
  const [done, setDone] = useState(false);

  useEffect(() => {
    let alive = true;
    (api.get("/jornada") as Promise<JornadaData>)
      .then((d) => { if (alive) setData(d); })
      .catch(() => {});
    return () => { alive = false; };
  }, []);

  if (!data?.steps?.length) return null;
  const current = data.steps.find((s) => s.n === data.currentStep) ?? data.steps[0];
  const doneCount = data.completed?.length ?? 0;

  async function completeStep() {
    if (busy) return;
    tapHaptic(); setBusy(true); setError(false);
    try {
      const next = await api.post(`/jornada/${current.n}/complete`, {}) as JornadaData;
      setData((d) => d ? { ...d, currentStep: next.currentStep ?? d.currentStep, completed: next.completed ?? d.completed } : d);
      setDone(false);
    } catch { setError(true); } finally { setBusy(false); }
  }

  async function createObjective() {
    if (busy || done) return;
    tapHaptic();
    setBusy(true); setError(false);
    try {
      const payload = buildJornadaObjectivePayload(current, navigator.language || "pt-BR");
      // Anti-duplicação: se o objetivo deste passo já existe, só abre Objetivos.
      const existing = await api.get("/objectives").catch(() => null) as
        | Array<{ title?: string }> | { objectives?: Array<{ title?: string }> } | null;
      const list = Array.isArray(existing) ? existing : existing?.objectives ?? [];
      if (!list.some((o) => o.title?.trim().toLowerCase() === payload.title.toLowerCase())) {
        await api.post("/objectives", payload);
      }
      setDone(true);
      if (onCreated) await onCreated();
      else navigate("/goals");
    } catch {
      setError(true);
    } finally { setBusy(false); }
  }

  return (
    <section aria-label={l("Jornada Consigo Mesmo, opcional", "Journey With Yourself, optional")}
      style={{ background: "#ffffff", border: "1px solid #dcebe1", borderRadius: 24, padding: 18, boxShadow: "0 8px 24px rgba(87,66,61,.05)" }}>
      <div style={{ display: "flex", gap: 12, alignItems: "flex-start" }}>
        <div aria-hidden="true" style={{ width: 40, height: 40, borderRadius: "50%", flexShrink: 0, display: "flex", alignItems: "center", justifyContent: "center", background: "#d8f0df" }}>
          <Compass size={19} color="#7A4658" />
        </div>
        <div style={{ flex: 1, minWidth: 0 }}>
          <p style={{ margin: 0, fontSize: 11, fontWeight: 900, letterSpacing: ".08em", textTransform: "uppercase", color: "#C98A9B" }}>
            {l("Opcional", "Optional")} · {doneCount}/13
          </p>
          <h2 style={{ margin: "3px 0 0", fontSize: 18, lineHeight: 1.25, fontWeight: 800, color: "#1d1b1a", fontFamily: "'Nunito', sans-serif" }}>
            {l("Jornada Consigo Mesmo", "Journey With Yourself")}
          </h2>
          <p style={{ margin: "6px 0 0", fontSize: 14, lineHeight: 1.5, color: "#57423d" }}>
            {l("Passo", "Step")} {current.n}: {current.titulo}. {l("Se quiser fazer, aperte e eu já crio o objetivo deste passo para você.", "If you'd like to do it, tap and I'll create this step's goal for you right away.")}
          </p>
        </div>
      </div>
      {/* Trilha gamificada: libera um por um — feito ✓, atual aberto,
          próximos com cadeadinho até concluir o anterior. */}
      <div aria-label={l("Passos da jornada", "Journey steps")} style={{ marginTop: 14 }}>
        <div aria-hidden="true" style={{ height: 8, borderRadius: 999, background: "#f1e6e2", overflow: "hidden" }}>
          <div style={{ height: "100%", width: `${Math.round((doneCount / data.steps.length) * 100)}%`, borderRadius: 999, background: "#C98A9B", transition: "width 520ms cubic-bezier(.22,1,.36,1)" }} />
        </div>
        <ol style={{ listStyle: "none", margin: "10px 0 0", padding: 0, display: "grid", gap: 6 }}>
          {data.steps.map((step) => {
            const isDone = data.completed?.includes(step.n);
            const isCurrent = step.n === current.n && !isDone;
            const locked = !isDone && !isCurrent;
            return (
              <li key={step.n} aria-current={isCurrent ? "step" : undefined}
                style={{ display: "flex", alignItems: "center", gap: 10, padding: "8px 10px", borderRadius: 14,
                  background: isCurrent ? "#F7E3EA" : isDone ? "#eef7f0" : "#faf6f4",
                  border: isCurrent ? "1.5px solid #C98A9B" : "1px solid transparent",
                  opacity: locked ? .62 : 1 }}>
                <span aria-hidden="true" style={{ width: 28, height: 28, borderRadius: "50%", flexShrink: 0, display: "flex", alignItems: "center", justifyContent: "center",
                  background: isDone ? "#7fb08c" : isCurrent ? "#C98A9B" : "#e8dedb", color: "#fff", fontSize: 12, fontWeight: 900 }}>
                  {isDone ? <Check size={15} /> : locked ? <Lock size={13} /> : step.n}
                </span>
                <span style={{ flex: 1, minWidth: 0, fontSize: 13.5, fontWeight: isCurrent ? 800 : 600, color: "#3d2f2b" }}>
                  {step.titulo}
                </span>
                <span style={{ fontSize: 11, fontWeight: 800, color: isDone ? "#4c7a5a" : isCurrent ? "#C98A9B" : "#9a8a86", whiteSpace: "nowrap" }}>
                  {isDone ? l("Feito", "Done") : isCurrent ? l("Aberto agora", "Open now") : l("Bloqueado", "Locked")}
                </span>
              </li>
            );
          })}
        </ol>
      </div>
      <button type="button" onClick={() => void createObjective()} disabled={busy || done}
        style={{ width: "100%", minHeight: 52, marginTop: 14, border: 0, borderRadius: 999, cursor: busy || done ? "default" : "pointer", background: "#C98A9B", color: "#fff", fontSize: 15, fontWeight: 800, fontFamily: "'Nunito', sans-serif", opacity: busy ? .65 : 1 }}>
        {done ? l("Objetivo criado ✓", "Goal created ✓") : busy ? l("Criando objetivo…", "Creating goal…") : l("Criar objetivo deste passo", "Create this step's goal")}
      </button>
      <button type="button" onClick={() => void completeStep()} disabled={busy}
        style={{ width: "100%", minHeight: 46, marginTop: 8, border: "1.5px solid #C98A9B", borderRadius: 999, cursor: busy ? "default" : "pointer", background: "#fff", color: "#7A4658", fontSize: 14, fontWeight: 800, fontFamily: "'Nunito', sans-serif" }}>
        {l("Concluir este passo e liberar o próximo", "Complete this step and unlock the next")}
      </button>
      {error && <p role="alert" style={{ margin: "10px 0 0", fontSize: 13, color: "#a24b43" }}>{l("Não consegui criar agora. Tente de novo em instantes.", "I couldn't create it right now. Try again in a moment.")}</p>}
    </section>
  );
}
