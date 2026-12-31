import { useEffect, useMemo, useState } from "react";
import { useNavigate } from "react-router-dom";
import { BookOpen, CheckCircle2, Smile, Zap, type LucideIcon } from "lucide-react";

import { api } from "../../lib/api";
import { useAuraStore } from "../../features/aura/store";
import { useLocalizedCopy } from "../../i18n";
import { tapHaptic } from "../../utils/haptics";
import {
  buildStateReport,
  type ReportJournalSession,
} from "./state-report.helpers";

// Relatório de estado integrado — o mesmo cruzamento (check-in + diário +
// objetivos/passos + padrões + plano do dia) aparece em Home, Diário e
// Padrões, para a pessoa ver que a IA sabe o que ela faz no app inteiro.
const FONT = "'Nunito', sans-serif";

export function useJournalSessions(provided?: ReportJournalSession[]) {
  const [sessions, setSessions] = useState<ReportJournalSession[]>(provided ?? []);
  useEffect(() => {
    if (provided) {
      setSessions(provided);
      return;
    }
    let active = true;
    api
      .get("/journal/sessions?limit=50")
      .then((result) => {
        if (active && Array.isArray(result)) setSessions(result as ReportJournalSession[]);
      })
      .catch(() => {
        if (active) setSessions([]);
      });
    return () => {
      active = false;
    };
  }, [provided]);
  return sessions;
}

function Stat({ icon: Icon, label, value }: { icon: LucideIcon; label: string; value: string }) {
  // Compacto (31/12/2026, print da Alinê): selo baixo, uma linha de
  // rótulo + valor colado, sem altura sobrando.
  return (
    <div style={{ minWidth: 0, background: "#f5efed", borderRadius: 12, padding: "6px 8px" }}>
      <p style={{ margin: 0, fontSize: 9.5, fontWeight: 700, color: "#57423d", textTransform: "uppercase", letterSpacing: ".03em", lineHeight: 1.25, whiteSpace: "nowrap", overflow: "hidden", textOverflow: "ellipsis" }}><Icon aria-hidden="true" size={12} strokeWidth={2.4} style={{ verticalAlign: "-2px" }} /> {label}</p>
      <p style={{ margin: "1px 0 0", fontSize: 14, lineHeight: 1.2, fontWeight: 800, color: "#1d1b1a", fontFamily: FONT, whiteSpace: "nowrap", overflow: "hidden", textOverflow: "ellipsis" }}>{value}</p>
    </div>
  );
}

// Decimal no formato da língua da tela (pt: 8,1 — nunca 8.1).
function fmt(value: number, l: (pt: string, en: string) => string) {
  const text = String(value);
  return l(text.replace(".", ","), text);
}


function FrequencyChart({ series }: { series: Array<{ date: string; frequency: number; humor: number; energia: number }> }) {
  const l = useLocalizedCopy();
  if (series.length < 2) {
    return (
      <p style={{ margin: "12px 0 0", fontSize: 13, color: "#57423d" }}>
        {l("O gráfico da frequência aparece a partir de 2 dias registrados.", "The frequency chart appears from 2 logged days.")}
      </p>
    );
  }
  const W = 320;
  const H = 110;
  const PX = 8;
  const PY = 10;
  const toX = (i: number) => PX + (i / Math.max(1, series.length - 1)) * (W - PX * 2);
  const toY = (v: number) => PY + (1 - Math.max(0, Math.min(10, v)) / 10) * (H - PY * 2);
  const path = (key: "frequency" | "humor" | "energia") =>
    series.map((point, i) => `${i === 0 ? "M" : "L"}${toX(i).toFixed(1)} ${toY(point[key]).toFixed(1)}`).join(" ");
  const last = series[series.length - 1];
  return (
    <div style={{ marginTop: 14 }}>
      <svg
        width="100%"
        viewBox={`0 0 ${W} ${H}`}
        style={{ display: "block", overflow: "visible" }}
        role="img"
        aria-label={l(
          `Gráfico da frequência: hoje ${last.frequency} de 10, humor ${last.humor}, energia ${last.energia}`,
          `Frequency chart: today ${last.frequency} of 10, mood ${last.humor}, energy ${last.energia}`,
        )}
      >
        {[0, 5, 10].map((grid) => (
          <line key={grid} x1={PX} x2={W - PX} y1={toY(grid)} y2={toY(grid)} stroke="#f2edeb" strokeWidth={1} />
        ))}
        <path d={path("energia")} fill="none" stroke="#8b716c" strokeWidth={1.6} strokeDasharray="4,3" strokeLinecap="round" />
        <path d={path("humor")} fill="none" stroke="#1d1b1a" strokeWidth={1.8} strokeLinecap="round" />
        <path d={path("frequency")} fill="none" stroke="#C98A9B" strokeWidth={3} strokeLinecap="round" strokeLinejoin="round" />
        {series.map((point, i) => (
          <circle key={point.date} cx={toX(i)} cy={toY(point.frequency)} r={i === series.length - 1 ? 4.5 : 2.4} fill="#C98A9B" stroke="#fff" strokeWidth={1.4}>
            <title>{`${point.date} · ${l("Frequência", "Frequency")} ${point.frequency} · ${l("Humor", "Mood")} ${point.humor} · ${l("Energia", "Energy")} ${point.energia}`}</title>
          </circle>
        ))}
      </svg>
      <p style={{ margin: "8px 0 0", fontSize: 14, lineHeight: 1.5, color: "#1d1b1a" }}>{l(`Resumo do gráfico: frequência ${last.frequency} de 10, humor ${last.humor}, energia ${last.energia}.`, `Chart summary: frequency ${last.frequency} of 10, mood ${last.humor}, energy ${last.energia}.`)}</p>
      <div style={{ display: "flex", flexWrap: "wrap", gap: 12, marginTop: 6, fontSize: 14, fontWeight: 700, color: "#57423d" }}>
        <span><span aria-hidden="true" style={{ color: "#C98A9B" }}>━━</span> {l("Frequência (média)", "Frequency (average)")}</span>
        <span><span aria-hidden="true" style={{ color: "#1d1b1a" }}>━━</span> {l("Humor", "Mood")}</span>
        <span><span aria-hidden="true" style={{ color: "#8b716c" }}>┄┄</span> {l("Energia", "Energy")}</span>
      </div>
    </div>
  );
}

function TrendChip({ label, direction, delta }: { label: string; direction: string; delta: number | null }) {
  const arrow = direction === "subindo" ? "↑" : direction === "caindo" ? "↓" : direction === "estavel" ? "→" : "·";
  const bg = direction === "subindo" ? "#d8f0df" : direction === "caindo" ? "#ffd9de" : "#f5efed";
  return (
    <span style={{ borderRadius: 999, background: bg, color: "#32302f", fontSize: 11, fontWeight: 800, padding: "3px 8px", whiteSpace: "nowrap" }}>
      {arrow} {label}
      {delta !== null ? ` ${delta >= 0 ? "+" : ""}${delta}` : ""}
    </span>
  );
}

export function StateReportCard({
  variant = "full",
  journalSessions,
}: {
  variant?: "compact" | "full" | "visual" | "written";
  journalSessions?: ReportJournalSession[];
}) {
  const l = useLocalizedCopy();
  const navigate = useNavigate();
  const { state } = useAuraStore();
  const sessions = useJournalSessions(journalSessions);
  const report = useMemo(
    () =>
      buildStateReport({
        checkins: state.checkinHistory || [],
        goals: state.goals || [],
        journalSessions: sessions,
      }),
    [state.checkinHistory, state.goals, sessions],
  );
  const readings = report.readings.slice(0, 2);
  // Padrões (ordem da Alinê, 27/12/2026): visual/notas/gráficos em cima,
  // relatório escrito lá no final. "visual" = selos + frequência + gráfico;
  // "written" = texto do relatório. full/compact seguem como antes.
  const showVisual = variant !== "written";
  const showWritten = variant !== "visual";
  const [corrected, setCorrected] = useState(false);

  return (
    <section
      aria-label={l("Relatório do seu estado", "Your state report")}
      style={{
        background: "#ffffff", border: "1px solid #f2edeb", borderRadius: variant === "visual" ? 18 : 24,
        padding: variant === "visual" ? "10px 12px" : "14px 16px", marginBottom: variant === "visual" ? 10 : 12, boxShadow: "0 8px 24px rgba(87,66,61,.05)",
        fontFamily: FONT,
      }}
    >
      {showWritten && (<>
      <p style={{ margin: 0, fontSize: 12, fontWeight: 800, letterSpacing: ".08em", textTransform: "uppercase", color: "#C98A9B" }}>
        {l("Relatório do seu estado · tudo cruzado", "Your state report · everything crossed")}
      </p>
      <h2 style={{ margin: "6px 0 0", fontSize: 20, lineHeight: 1.25, fontWeight: 800, color: "#1d1b1a" }}>
        {report.headline}
      </h2>
      <p style={{ margin: "6px 0 0", fontSize: 12.5, color: "#57423d" }}>{report.base}</p>
      </>)}
      {variant === "visual" && (
        <p style={{ margin: 0, fontSize: 11, fontWeight: 800, letterSpacing: ".07em", textTransform: "uppercase", color: "#C98A9B" }}>
          {l("Suas notas · últimos 7 dias", "Your scores · last 7 days")}
        </p>
      )}

      {showVisual && (
      <div style={{ display: "grid", gridTemplateColumns: "repeat(4, minmax(0, 1fr))", gap: 5, marginTop: 8 }}>
        <Stat icon={Smile}
          label={l("Humor", "Mood")}
          value={report.checkin.avgMood7 !== null ? `${fmt(report.checkin.avgMood7, l)}/10` : "—"}
        />
        <Stat icon={Zap}
          label={l("Energia", "Energy")}
          value={report.checkin.avgEnergy7 !== null ? `${fmt(report.checkin.avgEnergy7, l)}/10` : "—"}
        />
        <Stat icon={BookOpen} label={l("Diário", "Journal")} value={String(report.journal.last7)} />
        <Stat icon={CheckCircle2}
          label={l("Passos", "Steps")}
          value={`${report.goals.stepsDone}/${report.goals.stepsDone + report.goals.stepsPending}`}
        />
      </div>
      )}

      {showWritten && report.frequency.combination && (
        <div aria-label={l("Combinação e tendência em destaque", "Combination and trend highlighted")} style={{ marginTop: 16, background: "#eff9f1", border: "2px solid #C98A9B", borderRadius: 20, padding: "16px" }}>
          <p style={{ margin: 0, fontSize: 22, lineHeight: 1.25, fontWeight: 800, color: "#1d1b1a" }}>{report.frequency.combination.label}</p>
          <div style={{ display: "flex", flexWrap: "wrap", gap: 8, marginTop: 10 }}>
            <TrendChip label={l("Humor", "Mood")} direction={report.frequency.moodDirection} delta={report.checkin.moodTrend} />
            <TrendChip label={l("Energia", "Energy")} direction={report.frequency.energyDirection} delta={report.checkin.energyTrend} />
          </div>
          <p style={{ margin: "10px 0 0", fontSize: 15, lineHeight: 1.55, color: "#32302f" }}>{report.frequency.combination.reading}</p>
          <button type="button" disabled={corrected} onClick={() => { tapHaptic(); localStorage.setItem("airia.stateCorrection", JSON.stringify({ at: new Date().toISOString(), combination: report.frequency.combination?.label })); setCorrected(true); }} style={{ marginTop: 12, minHeight: 52, padding: "12px 20px", borderRadius: 999, border: "2px solid #C98A9B", background: corrected ? "#d8f0df" : "#fff", color: "#7A4658", fontSize: 15, fontWeight: 800, fontFamily: FONT, cursor: corrected ? "default" : "pointer" }}>
            {corrected ? l("Anotado — vou ajustar a leitura ✓", "Noted — I will adjust the reading ✓") : l("Não é bem isso", "Not quite")}
          </button>
        </div>
      )}
      {showWritten && (
      <p style={{ margin: "10px 0 0", fontSize: 14, lineHeight: 1.5, color: "#32302f" }}>{l("Sua memória e sua voz são só suas — nada é vendido nem usado para anúncio.", "Your memory and voice are yours alone — never sold or used for ads.")}</p>
      )}
      {showVisual && (<>
      <div style={{ display: "flex", alignItems: "center", gap: 10, marginTop: 8, background: "#fffdf9", border: "1px solid #d8f0df", borderRadius: 14, padding: "8px 10px" }}>
        <div style={{ flexShrink: 0, textAlign: "center" }}>
          <p style={{ margin: 0, fontSize: 19, lineHeight: 1, fontWeight: 800, color: "#7A4658" }}>
            {report.frequency.current !== null ? fmt(report.frequency.current, l) : "—"}
          </p>
          <p style={{ margin: "3px 0 0", fontSize: 9.5, fontWeight: 800, letterSpacing: ".06em", textTransform: "uppercase", color: "#C98A9B" }}>
            {l("Frequência", "Frequency")}
          </p>
        </div>
        <div style={{ minWidth: 0 }}>
          <p style={{ margin: 0, fontSize: 12, lineHeight: 1.35, color: "#32302f" }}>
            {l("Média humor + energia · maior, melhor", "Mood + energy average · higher is better")}
            {report.frequency.avg7 !== null
              ? ` · ${l(`7 dias: ${fmt(report.frequency.avg7, l)}/10`, `7 days: ${report.frequency.avg7}/10`)}`
              : ""}
          </p>
          <div style={{ display: "flex", flexWrap: "wrap", gap: 5, marginTop: 6 }}>
            <TrendChip label={l("Humor", "Mood")} direction={report.frequency.moodDirection} delta={report.checkin.moodTrend} />
            <TrendChip label={l("Energia", "Energy")} direction={report.frequency.energyDirection} delta={report.checkin.energyTrend} />
            <TrendChip label={l("Frequência", "Frequency")} direction={report.frequency.trend === null ? "sem-base" : report.frequency.trend >= 0.3 ? "subindo" : report.frequency.trend <= -0.3 ? "caindo" : "estavel"} delta={report.frequency.trend} />
          </div>
          <p style={{ margin: "5px 0 0", fontSize: 12, lineHeight: 1.35, color: "#57423d" }}>{report.frequency.comboLabel}</p>
        </div>
      </div>

      {variant !== "visual" && <FrequencyChart series={report.frequency.series} />}

      {(report.frequency.factorsUp.length > 0 || report.frequency.factorsDown.length > 0) && (
        <div style={{ display: "flex", flexDirection: "column", gap: 4, marginTop: 8 }}>
          {report.frequency.factorsUp.length > 0 && (
            <p style={{ margin: 0, fontSize: 12, lineHeight: 1.35, color: "#32302f" }}>
              <strong style={{ color: "#7A4658" }}>{l("↑ Sobem sua frequência", "↑ Raise your frequency")}</strong>{" "}
              {report.frequency.factorsUp.map((e) => `${e.factor} (+${e.delta})`).join(" · ")}
            </p>
          )}
          {report.frequency.factorsDown.length > 0 && (
            <p style={{ margin: 0, fontSize: 12, lineHeight: 1.35, color: "#32302f" }}>
              <strong style={{ color: "#7d444f" }}>{l("↓ Derrubam sua frequência", "↓ Lower your frequency")}</strong>{" "}
              {report.frequency.factorsDown.map((e) => `${e.factor} (${e.delta})`).join(" · ")}
            </p>
          )}
        </div>
      )}

      </>)}
      {showWritten && (
      <div style={{ display: "flex", flexDirection: "column", gap: 8, marginTop: 14 }}>
        {readings.map((reading) => (
          <p key={reading} style={{ margin: 0, fontSize: 14.5, lineHeight: 1.55, color: "#32302f" }}>
            {reading}
          </p>
        ))}
      </div>
      )}

      {(variant === "full" || variant === "written") && report.journal.lastSummary && (
        <div style={{ marginTop: 14, background: "#fffdf9", border: "1px solid #f2edeb", borderRadius: 18, padding: "12px 14px" }}>
          <p style={{ margin: 0, fontSize: 11, fontWeight: 800, letterSpacing: ".07em", textTransform: "uppercase", color: "#57423d" }}>
            {l("Memória do Diário", "Journal memory")}
          </p>
          <p style={{ margin: "5px 0 0", fontSize: 14, lineHeight: 1.55, color: "#32302f" }}>{report.journal.lastSummary}</p>
          {(report.journal.themes.length > 0 || report.journal.emotions.length > 0) && (
            <div style={{ display: "flex", flexWrap: "wrap", gap: 6, marginTop: 10 }}>
              {[...report.journal.themes, ...report.journal.emotions].slice(0, 6).map((item) => (
                <span key={`${item.value}-${item.count}`} style={{ borderRadius: 999, background: "#d8f0df", color: "#7A4658", fontSize: 12, fontWeight: 700, padding: "4px 10px", textTransform: "capitalize" }}>
                  {item.value} · {item.count}x
                </span>
              ))}
            </div>
          )}
        </div>
      )}

      {showWritten && report.goals.nextStep && (
        <button
          type="button"
          onClick={() => { tapHaptic(); navigate("/goals"); }}
          style={{
            marginTop: 14, width: "100%", minHeight: 48, border: 0, borderRadius: 999, cursor: "pointer",
            background: "#C98A9B", color: "#ffffff", fontSize: 14.5, fontWeight: 800, fontFamily: FONT,
            padding: "10px 16px", boxShadow: "0 10px 24px rgba(201,138,155,.18)",
          }}
        >
          {l("Próximo passo", "Next step")}: {report.goals.nextStep}
        </button>
      )}
    </section>
  );
}
