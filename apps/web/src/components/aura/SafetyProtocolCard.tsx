import { AuraButtonV2 } from "../editorial/AuraButtonV2";
import { trackEvent } from "../../lib/track";
import { useTranslation } from "react-i18next";
import { safetySignalLabel } from "./safety-signal-label";

export type RiskSafety = {
  riskLevel: "none" | "low" | "moderate" | "high" | "crisis";
  signals: string[];
  route: "self_support" | "adapt_day" | "human_support" | "crisis_protocol";
  message?: string;
};

type SafetyProtocolCardProps = {
  riskSafety?: RiskSafety | null;
  surface: "checkin_result" | "aura_chat" | "journal" | "home" | "insights" | "daily_summary" | "goals";
  onAdaptDay?: () => void;
};

export function SafetyProtocolCard({ riskSafety, surface, onAdaptDay }: SafetyProtocolCardProps) {
  const { t, i18n } = useTranslation();
  if (!riskSafety || riskSafety.route === "self_support") return null;

  const isCrisis = riskSafety.route === "crisis_protocol";
  const needsHuman = isCrisis || riskSafety.route === "human_support";
  const isAdaptation = riskSafety.route === "adapt_day";
  const supportResources = [
    { label: "CVV 188", detail: t("safety.resources.cvv") },
    { label: "SAMU 192", detail: t("safety.resources.samu") },
    { label: "190", detail: t("safety.resources.police") },
  ];

  function trackProtocol(action: string) {
    trackEvent("risk_protocol_triggered", {
      surface,
      action,
      riskLevel: riskSafety?.riskLevel,
      route: riskSafety?.route,
      signals: riskSafety?.signals ?? [],
    });
  }

  return (
    <div
      style={{
        marginTop: 10,
        padding: 13,
        borderRadius: 16,
        background: isCrisis ? "color-mix(in srgb, var(--phase-accent) 18%, var(--airia-surface))" : "var(--phase-accent-soft)",
        border: isCrisis ? "1.5px solid var(--phase-accent)" : "1px solid var(--phase-border)",
      }}
    >
      <p style={{ margin: "0 0 6px", fontSize: 10, fontWeight: 900, letterSpacing: ".12em", textTransform: "uppercase", color: "var(--phase-accent-text)" }}>
        {isCrisis ? t("safety.crisisProtocol") : isAdaptation ? t("safety.adaptLayer") : t("safety.safetyLayer")}
      </p>
      <p style={{ margin: "0 0 9px", fontSize: 13, lineHeight: 1.55, color: "var(--text-1)", fontWeight: 750 }}>
        {isCrisis
          ? t("safety.crisisBody")
          : isAdaptation
            ? t("safety.adaptBody")
            : t("safety.humanBody")}
      </p>

      {riskSafety.signals.length > 0 && (
        <div style={{ display: "flex", flexWrap: "wrap", gap: 6, marginBottom: 10 }}>
          {riskSafety.signals.slice(0, 3).map((signal) => (
            <span key={signal} style={{ fontSize: 10.5, fontWeight: 750, color: "var(--phase-accent-text)", borderRadius: 999, padding: "4px 8px", background: "var(--airia-surface-strong)", border: "1px solid var(--phase-border)" }}>
              {safetySignalLabel(signal, i18n.resolvedLanguage ?? i18n.language)}
            </span>
          ))}
        </div>
      )}

      {needsHuman && (
        <div style={{ display: "grid", gap: 6, marginBottom: 10 }}>
          {supportResources.map((resource) => (
            <div key={resource.label} style={{ display: "flex", justifyContent: "space-between", gap: 10, padding: "7px 9px", borderRadius: 10, background: "var(--airia-surface-strong)" }}>
              <strong style={{ fontSize: 12, color: "var(--text-1)" }}>{resource.label}</strong>
              <span style={{ fontSize: 11, color: "var(--text-2)", textAlign: "right" }}>{resource.detail}</span>
            </div>
          ))}
        </div>
      )}

      {needsHuman && <p style={{ margin: "0 0 10px", fontSize: 11.5, lineHeight: 1.55, color: "var(--phase-accent-text)" }}>
        {t("safety.emergency")}
      </p>}

      <div style={{ display: "flex", gap: 8, flexWrap: "wrap" }}>
        {onAdaptDay && riskSafety.route !== "crisis_protocol" && (
          <AuraButtonV2
            variant="outline"
            size="sm"
            onClick={() => {
              trackProtocol("adapt_day");
              onAdaptDay();
            }}
            style={{ flex: "1 1 150px" }}
          >
            {t("safety.adaptDay")}
          </AuraButtonV2>
        )}
        <AuraButtonV2
          variant={isCrisis ? "primary" : "glass"}
          size="sm"
          onClick={() => trackProtocol(isCrisis ? "crisis_resources_viewed" : isAdaptation ? "adaptation_acknowledged" : "human_support_viewed")}
          style={{ flex: "1 1 150px" }}
        >
          {isCrisis ? t("safety.registerProtocol") : isAdaptation ? t("safety.continueDay") : t("safety.understood")}
        </AuraButtonV2>
      </div>
    </div>
  );
}
