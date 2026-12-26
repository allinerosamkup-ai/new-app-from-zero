import { useNavigate } from "react-router-dom";
import type { CheckinEntry } from "../features/aura/types";
import { useLocalizedCopy } from "../i18n";
import { AiriaMascot } from "./airia/AiriaMascot";
import { PRESENCE_MILESTONES, milestoneCopy, readRetention } from "../lib/retention";

interface PresenceCardProps {
  checkinHistory: CheckinEntry[];
}

function getWeekDays(): string[] {
  const days: string[] = [];
  const today = new Date();
  // Monday of current week
  const monday = new Date(today);
  const dayOfWeek = today.getDay(); // 0=Sun
  const diff = dayOfWeek === 0 ? -6 : 1 - dayOfWeek;
  monday.setDate(today.getDate() + diff);
  for (let i = 0; i < 7; i++) {
    const d = new Date(monday);
    d.setDate(monday.getDate() + i);
    days.push(d.toISOString().split("T")[0]);
  }
  return days;
}

const DAY_LABELS = ["S", "T", "Q", "Q", "S", "S", "D"];
const DAY_LABELS_EN = ["M", "T", "W", "T", "F", "S", "S"];

export function PresenceCard({ checkinHistory }: PresenceCardProps) {
  const navigate = useNavigate();
  const l = useLocalizedCopy();
  const checkedDays = new Set(checkinHistory.map((c) => c.date));
  const totalDays = checkedDays.size;

  const weekDays = getWeekDays();
  const weekPresent = weekDays.filter((d) => checkedDays.has(d)).length;
  const todayKey = new Date().toISOString().split("T")[0];
  const retention = readRetention(checkinHistory, { english: l("pt", "en") === "en" });

  // Label baseado em total de dias
  function presenceLabel(n: number): string {
    if (n === 0) return l("Bem-vinda", "Welcome");
    if (n === 1) return l("Primeira presença", "First day present");
    if (n < 7) return l(`${n} dias de presença`, `${n} days present`);
    if (n < 30) return l(`${n} dias com você`, `${n} days with you`);
    if (n < 90) return l(`${n} dias juntas`, `${n} days together`);
    return l(`${n} dias de história`, `${n} days of history`);
  }

  return (
    <div style={{
      padding: "16px 18px",
      borderRadius: 20,
      background: "var(--airia-surface-strong)",
      border: "1px solid var(--phase-border)",
      display: "flex",
      flexDirection: "column",
      gap: 12,
    }}>
      <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between" }}>
        <div>
          <p style={{ margin: 0, fontSize: 10, fontWeight: 900, letterSpacing: ".1em", textTransform: "uppercase", color: "var(--text-3)" }}>
            {l("Sua presença", "Your presence")}
          </p>
          <p style={{ margin: "2px 0 0", fontSize: 18, fontWeight: 900, color: "var(--text-1)" }}>
            {presenceLabel(totalDays)}
          </p>
        </div>
        <div aria-hidden="true" style={{
          width: 56, height: 56, borderRadius: "50%", flexShrink: 0,
          background: "radial-gradient(circle, #D8F0DF 0%, rgba(216,240,223,.4) 65%, rgba(216,240,223,0) 80%)",
          display: "flex", alignItems: "center", justifyContent: "center",
        }}>
          <AiriaMascot motion={retention.checkedToday ? "action" : "listen"} size={48} decorative />
        </div>
      </div>

      {/* Dots da semana */}
      <div style={{ display: "flex", gap: 6, alignItems: "center" }}>
        {weekDays.map((day, i) => {
          const present = checkedDays.has(day);
          const isToday = day === todayKey;
          const isPast = day < todayKey;
          return (
            <button key={day} type="button" aria-label={present ? l("Ver meus padrões", "See my patterns") : l("Registrar meu dia", "Log my day")} onClick={() => navigate(present ? "/insights" : "/checkin")} style={{ display: "flex", flexDirection: "column", alignItems: "center", gap: 4, flex: 1, background: "transparent", border: 0, cursor: "pointer", padding: 4, minHeight: 48, fontFamily: "inherit" }}>
              <div style={{
                width: 28, height: 28, borderRadius: "50%",
                background: present
                  ? "var(--phase-accent-solid)"
                  : isPast
                    ? "var(--accent-primary-a1)"
                    : "transparent",
                color: present ? "#fff" : "var(--text-3)",
                border: isToday && !present
                  ? "1.5px dashed var(--phase-accent)"
                  : "none",
                display: "flex", alignItems: "center", justifyContent: "center",
              }}>
                {present && (
                  <span style={{ fontSize: 13, fontWeight: 800 }}>✓</span>
                )}
              </div>
              <span style={{
                fontSize: 9, fontWeight: 700, letterSpacing: ".06em",
                color: isToday ? "var(--phase-accent-text)" : "var(--text-3)",
              }}>
                {l(DAY_LABELS[i], DAY_LABELS_EN[i])}
              </span>
            </button>
          );
        })}
      </div>

      {/* Marcos 3/7/12 — presença que destrava leitura, sem sequência punitiva */}
      <div>
        <div style={{ display: "flex", gap: 8, flexWrap: "wrap" }} aria-label={l("Marcos de presença", "Presence milestones")}>
          {PRESENCE_MILESTONES.map((m) => {
            const reached = retention.presenceDays >= m;
            return (
              <button key={m} type="button" aria-label={l(`Marco de ${m} dias — ver meus padrões`, `${m}-day milestone — see my patterns`)} onClick={() => navigate("/insights")} style={{ cursor: "pointer", fontFamily: "inherit", minHeight: 40,
                padding: "6px 12px", borderRadius: 999, fontSize: 12.5, fontWeight: 800,
                background: reached ? "#3D674D" : "#EFF9F1",
                color: reached ? "#FFFFFF" : "#254F36",
                border: reached ? "1px solid #3D674D" : "1px solid #B9D4C2",
              }}>
                {reached ? "✓ " : ""}{m} {l("dias", "days")}
              </button>
            );
          })}
        </div>
        {retention.reachedMilestone ? (
          <p style={{ margin: "10px 0 0", fontSize: 13.5, fontWeight: 700, color: "#254F36", lineHeight: 1.5 }}>
            {milestoneCopy(retention.reachedMilestone, l("pt", "en") === "en")}
          </p>
        ) : retention.nextMilestone ? (
          <p style={{ margin: "10px 0 0", fontSize: 13, color: "var(--text-3)", lineHeight: 1.5 }}>
            {l(
              `Faltam ${retention.daysToNextMilestone} ${retention.daysToNextMilestone === 1 ? "dia" : "dias"} de presença para o marco de ${retention.nextMilestone} — no seu ritmo, sem perder nada se um dia passar.`,
              `${retention.daysToNextMilestone} more ${retention.daysToNextMilestone === 1 ? "day" : "days"} present to reach ${retention.nextMilestone} — at your pace, nothing lost if a day passes.`,
            )}
          </p>
        ) : null}
        <div aria-hidden="true" style={{ marginTop: 10, height: 8, borderRadius: 999, background: "#D8F0DF", overflow: "hidden" }}>
          <div style={{ height: "100%", width: `${Math.round(retention.milestoneProgress * 100)}%`, borderRadius: 999, background: "#3D674D", transition: "width .45s ease" }} />
        </div>
      </div>

      {retention.microDiscovery && (
        <p style={{ margin: 0, padding: "12px 14px", borderRadius: 16, background: "#FFF6F8", border: "1px solid #F6D9E0", fontSize: 13.5, lineHeight: 1.55, color: "#1D1B1A" }}>
          {retention.microDiscovery}
        </p>
      )}

      <p style={{ margin: 0, fontSize: 13, lineHeight: 1.55, color: "var(--text-3)" }}>
        {retention.gentleReminder}
      </p>

      {weekPresent > 0 && (
        <p style={{ margin: 0, fontSize: 11.5, color: "var(--text-3)", lineHeight: 1.4 }}>
          {weekPresent === 7
            ? l("Semana completa — que presença bonita.", "A full week — beautiful consistency.")
            : weekPresent >= 5
              ? l(`${weekPresent} de 7 dias essa semana. Consistência real.`, `${weekPresent} of 7 days this week. Real consistency.`)
              : weekPresent >= 3
                ? l(`${weekPresent} dias essa semana. Cada um conta.`, `${weekPresent} days this week. Each one counts.`)
                : l(`${weekPresent} ${weekPresent === 1 ? "dia" : "dias"} essa semana. Todo começo vale.`, `${weekPresent} ${weekPresent === 1 ? "day" : "days"} this week. Every start matters.`)}
        </p>
      )}
    </div>
  );
}
