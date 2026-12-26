import { useEffect, useState } from "react";
import { useNavigate } from "react-router-dom";
import { Compass } from "lucide-react";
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
          <Compass size={19} color="#254f36" />
        </div>
        <div style={{ flex: 1, minWidth: 0 }}>
          <p style={{ margin: 0, fontSize: 11, fontWeight: 900, letterSpacing: ".08em", textTransform: "uppercase", color: "#3d674d" }}>
            {l("Opcional", "Optional")} · {doneCount}/13
          </p>
          <h2 style={{ margin: "3px 0 0", fontSize: 18, lineHeight: 1.25, fontWeight: 800, color: "#1d1b1a", fontFamily: "'Plus Jakarta Sans', sans-serif" }}>
            {l("Jornada Consigo Mesmo", "Journey With Yourself")}
          </h2>
          <p style={{ margin: "6px 0 0", fontSize: 14, lineHeight: 1.5, color: "#57423d" }}>
            {l("Passo", "Step")} {current.n}: {current.titulo}. {l("Se quiser fazer, aperte e eu já crio o objetivo deste passo para você.", "If you'd like to do it, tap and I'll create this step's goal for you right away.")}
          </p>
        </div>
      </div>
      <button type="button" onClick={() => void createObjective()} disabled={busy || done}
        style={{ width: "100%", minHeight: 52, marginTop: 14, border: 0, borderRadius: 999, cursor: busy || done ? "default" : "pointer", background: "#3d674d", color: "#fff", fontSize: 15, fontWeight: 800, fontFamily: "'Plus Jakarta Sans', sans-serif", opacity: busy ? .65 : 1 }}>
        {done ? l("Objetivo criado ✓", "Goal created ✓") : busy ? l("Criando objetivo…", "Creating goal…") : l("Criar objetivo deste passo", "Create this step's goal")}
      </button>
      {error && <p role="alert" style={{ margin: "10px 0 0", fontSize: 13, color: "#a24b43" }}>{l("Não consegui criar agora. Tente de novo em instantes.", "I couldn't create it right now. Try again in a moment.")}</p>}
    </section>
  );
}
