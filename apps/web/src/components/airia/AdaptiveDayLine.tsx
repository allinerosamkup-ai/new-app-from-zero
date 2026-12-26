import { useMemo, useState } from "react";
import { useNavigate } from "react-router-dom";

import { api } from "../../lib/api";
import { useAuraStore } from "../../features/aura/store";
import { useToast } from "../Toast";
import { useLocalizedCopy } from "../../i18n";
import { tapHaptic } from "../../utils/haptics";
import {
  buildAdaptiveDayLine,
  buildReplanRequest,
  type ReportJournalSession,
} from "./state-report.helpers";
import { useJournalSessions } from "./StateReportCard";

// Linha do dia adaptativa: o dia em momentos, ajustado ao estado — energia
// baixa encurta e alivia, energia alta sustenta mais. Replanejar é sem culpa:
// espalha o que ficou, sem acumular e sem tratar atraso como falha.
const FONT = "'Plus Jakarta Sans', sans-serif";

type RescheduleMove = {
  actionId: string;
  title: string;
  from: string | null;
  to: string;
  objectiveId: string | null;
};

const KIND_DOT: Record<string, string> = {
  estado: "#3d674d",
  passo: "#88b696",
  pausa: "#fdb2bf",
  diario: "#57423d",
  objetivo: "#88b696",
};

export function AdaptiveDayLine({ journalSessions }: { journalSessions?: ReportJournalSession[] }) {
  const l = useLocalizedCopy();
  const navigate = useNavigate();
  const { state, refreshData, toggleSubGoal } = useAuraStore();
  const { showError, showSuccess } = useToast();
  const sessions = useJournalSessions(journalSessions);
  const [busy, setBusy] = useState<"preview" | "apply" | null>(null);
  const [moves, setMoves] = useState<RescheduleMove[] | null>(null);
  const [completing, setCompleting] = useState<string | null>(null);

  const today = new Date();
  const todayKey = `${today.getFullYear()}-${String(today.getMonth() + 1).padStart(2, "0")}-${String(today.getDate()).padStart(2, "0")}`;
  const line = useMemo(
    () =>
      buildAdaptiveDayLine({
        checkins: state.checkinHistory || [],
        goals: state.goals || [],
        journalToday: sessions.some((session) => session.localDate === todayKey),
      }),
    [state.checkinHistory, state.goals, sessions, todayKey],
  );
  const needsReplan = line.overdue.length > 0 || line.plannedMinutes > line.capacityMinutes;

  async function previewReplan() {
    if (busy) return;
    setBusy("preview");
    try {
      const actions = (state.goals || []).flatMap((goal) =>
        (goal.subtasks ?? []).map((step) => ({
          actionId: String(step.id),
          objectiveId: String(goal.id),
          title: step.title,
          scheduledFor: step.scheduledFor ?? null,
          done: step.done,
        })),
      );
      const response = (await api.post("/objectives/preview-reschedule", {
        naturalLanguage: buildReplanRequest(line),
        actions,
      })) as { moves?: RescheduleMove[] };
      setMoves(Array.isArray(response.moves) ? response.moves : []);
    } catch (error) {
      showError(error instanceof Error ? error.message : l("Não consegui replanejar agora.", "Could not replan right now."));
    } finally {
      setBusy(null);
    }
  }

  async function applyReplan() {
    if (!moves || busy) return;
    setBusy("apply");
    try {
      for (const move of moves) {
        if (!move.objectiveId) continue;
        const goal = (state.goals || []).find((item) => String(item.id) === String(move.objectiveId));
        await api.patch(`/objectives/${move.objectiveId}/actions/${move.actionId}`, {
          expectedVersion: goal?.pathVersion ?? 1,
          scheduledFor: move.to,
        });
      }
      await refreshData();
      setMoves(null);
      showSuccess(l("Replanejado, sem culpa. O plano se ajustou a você.", "Replanned, no guilt. The plan adjusted to you."));
    } catch (error) {
      showError(error instanceof Error ? error.message : l("Não consegui aplicar o replanejamento.", "Could not apply the replan."));
    } finally {
      setBusy(null);
    }
  }

  return (
    <section
      aria-label={l("Linha do seu dia", "Your day line")}
      style={{
        background: "#ffffff", border: "1px solid #f2edeb", borderRadius: 24,
        padding: "20px 18px", marginBottom: 14, boxShadow: "0 8px 24px rgba(87,66,61,.05)",
        fontFamily: FONT,
      }}
    >
      <div style={{ display: "flex", alignItems: "flex-start", justifyContent: "space-between", gap: 12 }}>
        <div>
          <p style={{ margin: 0, fontSize: 12, fontWeight: 800, letterSpacing: ".08em", textTransform: "uppercase", color: "#3d674d" }}>
            {l("Linha do dia", "Day line")}
          </p>
          <h2 style={{ margin: "6px 0 0", fontSize: 19, lineHeight: 1.3, fontWeight: 800, color: "#1d1b1a" }}>
            {line.modeLabel}
          </h2>
        </div>
        <span style={{ flexShrink: 0, borderRadius: 999, background: "#d8f0df", color: "#254f36", fontSize: 12, fontWeight: 800, padding: "6px 11px", textAlign: "center" }}>
          {line.plannedMinutes}/{line.capacityMinutes} min
        </span>
      </div>

      <ol style={{ listStyle: "none", margin: "16px 0 0", padding: 0, position: "relative" }}>
        <span aria-hidden="true" style={{ position: "absolute", left: 7, top: 10, bottom: 10, width: 2, background: "#e7e1df", borderRadius: 999 }} />
        {line.moments.map((moment) => (
          <li key={moment.id} style={{ position: "relative", display: "flex", gap: 14, padding: "8px 0" }}>
            <span
              aria-hidden="true"
              style={{
                flexShrink: 0, width: 16, height: 16, borderRadius: 999, marginTop: 3, zIndex: 1,
                background: moment.status === "feito" ? "#3d674d" : "#fffdf9",
                border: `3px solid ${KIND_DOT[moment.kind] ?? "#88b696"}`,
                boxSizing: "border-box",
              }}
            />
            <div style={{ minWidth: 0, flex: 1 }}>
              <p style={{ margin: 0, fontSize: 11.5, fontWeight: 800, letterSpacing: ".06em", textTransform: "uppercase", color: "#57423d" }}>
                {moment.period}
                {moment.status === "agora" ? ` · ${l("agora", "now")}` : moment.status === "feito" ? ` · ${l("feito", "done")}` : ""}
                {moment.cost ? ` · ${moment.cost.minutes} min · ${moment.cost.level}` : ""}
              </p>
              <p style={{ margin: "2px 0 0", fontSize: 15, fontWeight: 800, lineHeight: 1.35, color: "#1d1b1a" }}>{moment.title}</p>
              <p style={{ margin: "2px 0 0", fontSize: 13.5, lineHeight: 1.5, color: "#57423d" }}>{moment.detail}</p>
              {moment.kind === "passo" && moment.goalId !== undefined && moment.actionId !== undefined && (
                <div style={{ display: "flex", gap: 8, marginTop: 8, flexWrap: "wrap" }}>
                  <button type="button" disabled={completing !== null}
                    onClick={() => { tapHaptic(); setCompleting(String(moment.actionId)); void toggleSubGoal(moment.goalId!, moment.actionId!).catch(() => showError(l("Não consegui concluir agora.", "Could not complete it right now."))).finally(() => setCompleting(null)); }}
                    style={{ minHeight: 44, padding: "8px 16px", borderRadius: 999, border: 0, background: "#3d674d", color: "#fff", fontSize: 13.5, fontWeight: 800, fontFamily: FONT, cursor: "pointer" }}>
                    {completing === String(moment.actionId) ? l("Concluindo…", "Completing…") : l("Já fiz ✓", "Done ✓")}
                  </button>
                  <button type="button" onClick={() => { tapHaptic(); navigate("/goals"); }}
                    style={{ minHeight: 44, padding: "8px 16px", borderRadius: 999, border: "1.5px solid #b9d4c2", background: "#fff", color: "#254f36", fontSize: 13.5, fontWeight: 800, fontFamily: FONT, cursor: "pointer" }}>
                    {l("Abrir objetivo", "Open goal")}
                  </button>
                </div>
              )}
            </div>
          </li>
        ))}
      </ol>

      {needsReplan && !moves && (
        <button
          type="button"
          disabled={busy !== null}
          onClick={() => { tapHaptic(); void previewReplan(); }}
          style={{
            marginTop: 14, width: "100%", minHeight: 50, borderRadius: 999, cursor: "pointer",
            border: "1.5px solid #88b696", background: "#fffdf9", color: "#254f36",
            fontSize: 15, fontWeight: 800, fontFamily: FONT, padding: "10px 16px",
          }}
        >
          {busy === "preview"
            ? l("Replanejando com carinho…", "Replanning gently…")
            : l("Replanejar sem culpa", "Replan without guilt")}
        </button>
      )}

      {moves && (
        <div style={{ marginTop: 14, background: "#fffdf9", border: "1px solid #f2edeb", borderRadius: 18, padding: "14px 16px" }}>
          {moves.length === 0 ? (
            <p style={{ margin: 0, fontSize: 14, lineHeight: 1.55, color: "#32302f" }}>
              {l("Nada precisa mudar: o plano já cabe no seu dia. Sem culpa, sem acúmulo.", "Nothing needs to change: the plan already fits your day. No guilt, no pile-up.")}
            </p>
          ) : (
            <>
              <p style={{ margin: 0, fontSize: 14, fontWeight: 800, color: "#1d1b1a" }}>
                {l("Novo desenho, sem culpa:", "New shape, no guilt:")}
              </p>
              <ul style={{ margin: "8px 0 0", paddingLeft: 18, display: "flex", flexDirection: "column", gap: 5 }}>
                {moves.map((move) => (
                  <li key={`${move.actionId}-${move.to}`} style={{ fontSize: 13.5, lineHeight: 1.5, color: "#32302f" }}>
                    {move.title} → {move.to.slice(0, 10)}
                  </li>
                ))}
              </ul>
              <div style={{ display: "flex", gap: 8, marginTop: 12 }}>
                <button
                  type="button"
                  disabled={busy !== null}
                  onClick={() => void applyReplan()}
                  style={{ flex: 1, minHeight: 46, border: 0, borderRadius: 999, cursor: "pointer", background: "#3d674d", color: "#fff", fontSize: 14, fontWeight: 800, fontFamily: FONT }}
                >
                  {busy === "apply" ? l("Aplicando…", "Applying…") : l("Aplicar replanejamento", "Apply replan")}
                </button>
                <button
                  type="button"
                  onClick={() => setMoves(null)}
                  style={{ flex: "0 0 auto", minHeight: 46, padding: "0 18px", borderRadius: 999, cursor: "pointer", border: "1.5px solid #e7e1df", background: "#fff", color: "#57423d", fontSize: 14, fontWeight: 700, fontFamily: FONT }}
                >
                  {l("Deixar como está", "Keep as is")}
                </button>
              </div>
            </>
          )}
        </div>
      )}

      <button
        type="button"
        onClick={() => { tapHaptic(); navigate("/journal"); }}
        style={{ display: "block", margin: "12px auto 0", background: "none", border: 0, cursor: "pointer", fontSize: 13.5, fontWeight: 700, color: "#3d674d", fontFamily: FONT, padding: 6 }}
      >
        {l("Contar como estou no Diário", "Tell the journal how I am")}
      </button>
    </section>
  );
}
