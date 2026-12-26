import type { CheckinEntry } from "../features/aura/types";
import { useLocalizedCopy } from "../i18n";
import { AiriaMascot } from "./airia/AiriaMascot";
import { readRetention } from "../lib/retention";
import { tapHaptic } from "../utils/haptics";

/**
 * Presença é um aviso pequeno de constância — uma linha só, nunca um card
 * enorme. Detalhe (marcos, microdescoberta) mora em Padrões/resultado.
 */
export function PresenceCard({ checkinHistory }: { checkinHistory: CheckinEntry[] }) {
  const l = useLocalizedCopy();
  const retention = readRetention(checkinHistory, { english: l("pt", "en") === "en" });
  const days = retention.presenceDays;
  if (days === 0) return null;

  const label = days === 1
    ? l("1 dia constante", "1 day consistent")
    : l(`${days} dias constantes`, `${days} days consistent`);
  const suffix = retention.nextMilestone
    ? l(` · faltam ${retention.daysToNextMilestone} para o marco de ${retention.nextMilestone}`,
        ` · ${retention.daysToNextMilestone} to the ${retention.nextMilestone}-day milestone`)
    : retention.checkedToday
      ? l(" · você já apareceu hoje", " · you already showed up today")
      : "";

  return (
    <button
      type="button"
      onClick={() => { tapHaptic(); window.location.assign(retention.checkedToday ? "/insights" : "/checkin"); }}
      aria-label={l(`${label}. Ver meus padrões`, `${label}. See my patterns`)}
      style={{
        display: "flex", alignItems: "center", gap: 10, width: "100%",
        minHeight: 48, padding: "8px 14px", borderRadius: 999,
        border: "1px solid #dcebe1", background: "#eff9f1",
        cursor: "pointer", textAlign: "left", fontFamily: "inherit",
      }}
    >
      <AiriaMascot motion={retention.checkedToday ? "action" : "listen"} size={30} decorative />
      <span style={{ flex: 1, minWidth: 0, fontSize: 13.5, fontWeight: 700, color: "#254f36", lineHeight: 1.35 }}>
        {label}<span style={{ fontWeight: 600, color: "#57423d" }}>{suffix}</span>
      </span>
      <span aria-hidden="true" style={{ color: "#3d674d", fontWeight: 800 }}>›</span>
    </button>
  );
}
