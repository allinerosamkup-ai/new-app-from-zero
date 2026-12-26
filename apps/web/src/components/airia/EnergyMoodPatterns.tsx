import { useMemo } from "react";

import { useLocalizedCopy } from "../../i18n";
import { buildEnergyMoodPatterns, type ReportCheckin } from "./state-report.helpers";

// Padrões energia × humor: quadrantes dos registros reais, relação entre as
// duas séries e a faixa de energia em que o humor médio é maior.
const FONT = "'Plus Jakarta Sans', sans-serif";
const QUADRANT_BG: Record<string, string> = {
  flow: "#d8f0df",
  cansada: "#f5efed",
  acelerada: "#ffd9de",
  recolhimento: "#efe9e6",
};

export function EnergyMoodPatterns({ history }: { history: ReportCheckin[] }) {
  const l = useLocalizedCopy();
  const patterns = useMemo(() => buildEnergyMoodPatterns(history), [history]);

  return (
    <section
      aria-label={l("Padrões de energia e humor", "Energy and mood patterns")}
      style={{
        background: "#ffffff", border: "1px solid #f2edeb", borderRadius: 24,
        padding: "20px 18px", marginBottom: 14, boxShadow: "0 8px 24px rgba(87,66,61,.05)",
        fontFamily: FONT,
      }}
    >
      <p style={{ margin: 0, fontSize: 12, fontWeight: 800, letterSpacing: ".08em", textTransform: "uppercase", color: "#3d674d" }}>
        {l("Energia × humor", "Energy × mood")}
      </p>
      <h2 style={{ margin: "6px 0 0", fontSize: 20, fontWeight: 800, color: "#1d1b1a" }}>
        {patterns.dominantQuadrant
          ? l(`Seu lugar mais frequente: ${patterns.dominantQuadrant.toLowerCase()}`, `Your most frequent place: ${patterns.dominantQuadrant}`)
          : l("Seu padrão está se desenhando", "Your pattern is taking shape")}
      </h2>
      <p style={{ margin: "6px 0 0", fontSize: 13.5, lineHeight: 1.55, color: "#57423d" }}>
        {patterns.sample < 3
          ? l(
              `Com ${patterns.sample} registro(s) ainda não dá para afirmar padrão — a partir de 3, os quadrantes começam a falar.`,
              `With ${patterns.sample} record(s) there is no pattern to claim yet — from 3 on, the quadrants start to speak.`,
            )
          : patterns.correlation !== null
            ? l(
                `Relação energia→humor nos seus ${patterns.sample} registros: ${patterns.correlation > 0.1 ? "andam juntos" : patterns.correlation < -0.1 ? "inversa — energia alta não traz humor alto" : "quase independente"}.`,
                `Energy→mood relationship across your ${patterns.sample} records: ${patterns.correlation > 0.1 ? "they move together" : patterns.correlation < -0.1 ? "inverse — high energy does not bring high mood" : "almost independent"}.`,
              )
            : l("Registre mais alguns dias para a relação ficar legível.", "Log a few more days for the relationship to become readable.")}
        {patterns.bestEnergyBand
          ? ` ${l(
              `Humor médio maior em ${patterns.bestEnergyBand.band}: ${patterns.bestEnergyBand.avgMood}/10.`,
              `Highest average mood at ${patterns.bestEnergyBand.band}: ${patterns.bestEnergyBand.avgMood}/10.`,
            )}`
          : ""}
      </p>

      <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: 8, marginTop: 14 }}>
        {patterns.quadrants.map((quadrant) => (
          <div
            key={quadrant.id}
            style={{ background: QUADRANT_BG[quadrant.id] ?? "#f5efed", borderRadius: 18, padding: "12px 14px" }}
          >
            <p style={{ margin: 0, fontSize: 22, fontWeight: 800, color: "#1d1b1a" }}>
              {quadrant.pct}%
              <span style={{ fontSize: 12.5, fontWeight: 700, color: "#57423d" }}> · {quadrant.count}x</span>
            </p>
            <p style={{ margin: "3px 0 0", fontSize: 13, fontWeight: 700, lineHeight: 1.4, color: "#32302f" }}>
              {quadrant.label}
            </p>
            <div aria-hidden="true" style={{ height: 6, borderRadius: 999, background: "rgba(255,255,255,.75)", marginTop: 8, overflow: "hidden" }}>
              <div style={{ height: "100%", width: `${quadrant.pct}%`, background: "#3d674d", borderRadius: 999 }} />
            </div>
          </div>
        ))}
      </div>
    </section>
  );
}
