import { AuraButtonV2 } from "../components/editorial/AuraButtonV2";
// Preferences Page v2 — Configurações
import { useState, useEffect, useCallback, useMemo, useRef, type CSSProperties } from "react";
import { useTranslation } from "react-i18next";
import { setLanguage, getCurrentLanguage, resolveIntlLocale, useLocalizedCopy, type SupportedLanguage } from "../i18n";
import { useNavigate, useSearchParams } from "react-router-dom";
import type { NotificationPreferences } from "../features/aura/types";
import { useAuraStore } from "../features/aura/store";
import { PhaseLegendSheet } from "../components/PhaseLegendSheet";
import { computeMoodCycle } from "../utils/mood-cycle-engine";
import { api } from "../lib/api";
import { FEATURES } from "../config/features";
import { trackEvent } from "../lib/track";
import { isNativeShell, requestNativeHealthConnectSync } from "../utils/native-shell";
import { ReferralCard } from "../components/ReferralCard";
import { ProfessionalPartnerSection } from "../components/ProfessionalPartnerSection";
import { restartOnboardingFlow } from "../features/aura/onboarding";
import { computeSmartCyclePrompt, resetFirstDayTour } from "../features/aura/presence-flow";
import { getLocalDateKey } from "../utils/day-context";
import "../styles/aura.css";

type GCalCalendar = {
  id: string;
  summary: string;
  description: string;
  primary: boolean;
  backgroundColor: string;
  selected: boolean;
  accessRole?: string;
};

function getDefaultSelectedCalendarIds(calendars: GCalCalendar[]) {
  return calendars
    .filter((calendar) => calendar.selected && calendar.accessRole !== "none")
    .map((calendar) => calendar.id);
}

function GCalSettingsSection({ onStatusChange }: { onStatusChange: (msg: string | null) => void }) {
  const { t } = useTranslation();
  const [connected, setConnected] = useState(false);
  const [loading, setLoading] = useState(true);
  const [calendars, setCalendars] = useState<GCalCalendar[]>([]);
  const [selectedIds, setSelectedIds] = useState<string[]>([]);
  const [writeCalendarId, setWriteCalendarId] = useState("primary");
  const [saving, setSaving] = useState(false);
  const [calendarsOpen, setCalendarsOpen] = useState(false);

  const checkConnection = useCallback(async () => {
    try {
      const res = await api.get("/gcal/calendars");
      const isConnected = !!res?.connected;
      setConnected(isConnected);

      if (isConnected && Array.isArray(res.calendars)) {
        const nextCalendars = res.calendars as GCalCalendar[];
        const saved = Array.isArray(res.selectedIds) ? (res.selectedIds as string[]) : [];
        setCalendars(nextCalendars);
        setSelectedIds(saved.length > 0 ? saved : getDefaultSelectedCalendarIds(nextCalendars));
        setWriteCalendarId(typeof res.writeCalendarId === "string" ? res.writeCalendarId : "primary");
      }
    } catch {
      setConnected(false);
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => { checkConnection(); }, [checkConnection]);

  async function loadCalendars() {
    try {
      const res = await api.get("/gcal/calendars");
      if (res?.connected && res?.calendars) {
        const nextCalendars = res.calendars as GCalCalendar[];
        setCalendars(nextCalendars);
        const saved = Array.isArray(res.selectedIds) ? (res.selectedIds as string[]) : [];
        setSelectedIds(saved.length > 0 ? saved : getDefaultSelectedCalendarIds(nextCalendars));
        setWriteCalendarId(typeof res.writeCalendarId === "string" ? res.writeCalendarId : "primary");
        setCalendarsOpen(true);
      }
    } catch {
      onStatusChange(t("config.gcal.loadError"));
    }
  }

  async function handleConnect() {
    trackEvent("gcal_connect_clicked", {
      connected: false,
    });
    try {
      const res = await api.get("/gcal/auth-url");
      const url = res?.url || res?.authUrl;
      if (typeof url === "string" && url) {
        window.location.href = url;
        return;
      }
      onStatusChange(t("config.gcal.openError"));
    } catch {
      onStatusChange(t("config.gcal.connectError"));
    }
  }

  async function handleDisconnect() {
    try {
      await api.post("/gcal/disconnect", {});
      setConnected(false);
      setCalendars([]);
      setSelectedIds([]);
      setWriteCalendarId("primary");
      setCalendarsOpen(false);
      onStatusChange(t("config.gcal.disconnected"));
    } catch {
      onStatusChange(t("config.gcal.disconnectError"));
    }
  }

  function toggleCalendar(calId: string) {
    setSelectedIds(prev => {
      if (prev.includes(calId)) {
        if (prev.length <= 1) return prev; // at least 1
        const next = prev.filter(id => id !== calId);
        if (writeCalendarId === calId) {
          const nextWritable = calendars.find((calendar) =>
            next.includes(calendar.id) && (calendar.accessRole === "owner" || calendar.accessRole === "writer"));
          setWriteCalendarId(nextWritable?.id ?? next[0]);
        }
        return next;
      }
      return [...prev, calId];
    });
  }

  async function saveSelection() {
    setSaving(true);
    try {
      await api.put("/gcal/calendars", { calendarIds: selectedIds, writeCalendarId });
      onStatusChange(t("config.gcal.saved"));
      setTimeout(() => onStatusChange(null), 2000);
    } catch {
      onStatusChange(t("config.gcal.saveError"));
    } finally {
      setSaving(false);
    }
  }

  if (loading) {
    return (
      <div className="config-row">
        <div className="config-row-label">
          <div className="icon-bg" style={{ background: "rgba(176,180,196,.12)" }}>
            <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="var(--accent-sky)" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round">
              <rect x="3" y="4" width="18" height="18" rx="2" /><line x1="16" y1="2" x2="16" y2="6" /><line x1="8" y1="2" x2="8" y2="6" /><line x1="3" y1="10" x2="21" y2="10" />
            </svg>
          </div>
          <div>
            <p className="config-row-text">{t("config.gcal.title")}</p>
            <p className="config-row-sub">{t("config.gcal.checking")}</p>
          </div>
        </div>
      </div>
    );
  }

  return (
    <>
      {/* Connection status row */}
      <div className="config-row" style={{ cursor: "pointer" }} onClick={connected ? () => { if (!calendarsOpen) loadCalendars(); setCalendarsOpen(o => !o); } : handleConnect}>
        <div className="config-row-label">
          <div className="icon-bg" style={{ background: connected ? "var(--phase-accent-soft)" : "rgba(176,180,196,.12)" }}>
            <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke={connected ? "var(--accent-sage)" : "var(--accent-sky)"} strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round">
              <rect x="3" y="4" width="18" height="18" rx="2" /><line x1="16" y1="2" x2="16" y2="6" /><line x1="8" y1="2" x2="8" y2="6" /><line x1="3" y1="10" x2="21" y2="10" />
            </svg>
          </div>
          <div>
            <p className="config-row-text">{t("config.gcal.title")}</p>
            <p className="config-row-sub">
              {connected
                ? t("config.gcal.synced", { count: selectedIds.length || calendars.length })
                : t("config.gcal.tapToConnect")}
            </p>
          </div>
        </div>
        <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="var(--text-3)" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" style={{ transform: calendarsOpen ? "rotate(90deg)" : "none", transition: "transform .2s" }}>
          <polyline points="9 18 15 12 9 6" />
        </svg>
      </div>

      {/* Calendar selection panel */}
      {connected && calendarsOpen && (
        <div style={{
          padding: "12px 16px",
          background: "var(--bg-2, rgba(0,0,0,.02))",
          borderRadius: "8px",
          margin: "4px 0 8px",
        }}>
          {calendars.length === 0 ? (
            <div style={{ textAlign: "center", padding: "12px 0" }}>
              <p style={{ fontSize: 12, color: "var(--text-3)", margin: "0 0 8px" }}>{t("config.gcal.loading")}</p>
              <button
                onClick={loadCalendars}
                style={{
                  background: "none", border: "1px solid var(--accent-sky)", borderRadius: 8,
                  padding: "6px 16px", fontSize: 12, fontWeight: 600, color: "var(--accent-sky)", cursor: "pointer"
                }}
              >
                {t("config.gcal.load")}
              </button>
            </div>
          ) : (
            <>
              <p style={{ fontSize: 11, fontWeight: 700, color: "var(--text-3)", marginBottom: 8, textTransform: "uppercase", letterSpacing: ".06em" }}>
                {t("config.gcal.agendaSync")}
              </p>
              <div style={{ display: "flex", flexDirection: "column", gap: 6 }}>
                {calendars.map(cal => (
                  <label
                    key={cal.id}
                    style={{
                      display: "flex", alignItems: "center", gap: 10,
                      padding: "8px 10px", borderRadius: 8,
                      background: selectedIds.includes(cal.id) ? "var(--phase-accent-soft)" : "transparent",
                      cursor: "pointer", transition: "background .15s",
                    }}
                  >
                    <span style={{
                      width: 12, height: 12, borderRadius: 3,
                      background: cal.backgroundColor, flexShrink: 0,
                    }} />
                    <input
                      type="checkbox"
                      checked={selectedIds.includes(cal.id)}
                      onChange={() => toggleCalendar(cal.id)}
                      style={{ display: "none" }}
                    />
                    <span style={{
                      width: 18, height: 18, borderRadius: 5, flexShrink: 0,
                      border: selectedIds.includes(cal.id) ? "none" : "1.5px solid var(--text-3)",
                      background: selectedIds.includes(cal.id) ? "var(--accent-sage)" : "transparent",
                      display: "flex", alignItems: "center", justifyContent: "center",
                      transition: "all .15s",
                    }}>
                      {selectedIds.includes(cal.id) && (
                        <svg width="11" height="11" viewBox="0 0 24 24" fill="none" stroke="#fff" strokeWidth="3" strokeLinecap="round" strokeLinejoin="round">
                          <polyline points="20 6 9 17 4 12" />
                        </svg>
                      )}
                    </span>
                    <div style={{ flex: 1, minWidth: 0 }}>
                      <p style={{ fontSize: 13, fontWeight: 600, color: "var(--text-1)", margin: 0, overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>
                        {cal.summary} {cal.primary && <span style={{ fontSize: 10, color: "var(--text-3)" }}>(principal)</span>}
                      </p>
                      {cal.description && (
                        <p style={{ fontSize: 10, color: "var(--text-3)", margin: "1px 0 0", overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>
                          {cal.description}
                        </p>
                      )}
                    </div>
                  </label>
                ))}
              </div>
              <label style={{ display: "block", marginTop: 12 }}>
                <span style={{ display: "block", fontSize: 11, fontWeight: 700, color: "var(--text-3)", marginBottom: 6 }}>
                  {t("config.gcal.writeCalendar")}
                </span>
                <select
                  value={writeCalendarId}
                  onChange={(event) => setWriteCalendarId(event.target.value)}
                  style={{
                    width: "100%",
                    border: "1px solid var(--warm-border-2)",
                    borderRadius: 9,
                    background: "var(--surface)",
                    color: "var(--text-1)",
                    padding: "8px 10px",
                    fontSize: 12,
                  }}
                >
                  {calendars
                    .filter((calendar) =>
                      selectedIds.includes(calendar.id)
                      && (calendar.accessRole === "owner" || calendar.accessRole === "writer"))
                    .map((calendar) => (
                      <option key={calendar.id} value={calendar.id}>{calendar.summary}</option>
                    ))}
                </select>
                <span style={{ display: "block", fontSize: 10, color: "var(--text-3)", marginTop: 5 }}>
                  {t("config.gcal.writeCalendarHint")}
                </span>
              </label>
              <div style={{ display: "flex", justifyContent: "space-between", marginTop: 12, gap: 8 }}>
                <button
                  onClick={handleDisconnect}
                  style={{
                    background: "none", border: "1px solid var(--phase-border)", borderRadius: 8,
                    padding: "6px 14px", fontSize: 11, fontWeight: 600, color: "var(--accent-peach)", cursor: "pointer",
                  }}
                >
                  {t("config.gcal.disconnect")}
                </button>
                <button
                  onClick={saveSelection}
                  disabled={saving}
                  style={{
                    background: "var(--accent-sage)", border: "none", borderRadius: 8,
                    padding: "6px 18px", fontSize: 11, fontWeight: 700, color: "#fff", cursor: saving ? "wait" : "pointer",
                    opacity: saving ? .7 : 1,
                  }}
                >
                  {saving ? t("config.gcal.saving") : t("config.gcal.saveSelection")}
                </button>
              </div>
            </>
          )}
        </div>
      )}
    </>
  );
}

function HealthConnectSettingsSection({ onStatusChange }: { onStatusChange: (msg: string | null) => void }) {
  const { t, i18n } = useTranslation();
  const [loading, setLoading] = useState(true);
  const [syncing, setSyncing] = useState(false);
  const [snapshot, setSnapshot] = useState<Record<string, unknown> | null>(null);
  const nativeAvailable = isNativeShell();

  const loadLatest = useCallback(async () => {
    try {
      const res = await api.get("/health-connect/latest");
      setSnapshot(res?.snapshot && typeof res.snapshot === "object" ? res.snapshot as Record<string, unknown> : null);
    } catch {
      setSnapshot(null);
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => { void loadLatest(); }, [loadLatest]);

  async function handleSync() {
    if (!nativeAvailable) {
      onStatusChange(t("config.health.androidOnly"));
      return;
    }

    setSyncing(true);
    try {
      const result = await requestNativeHealthConnectSync();
      if (!result.ok) {
        onStatusChange(result.error || t("config.health.syncError"));
        return;
      }
      await loadLatest();
      onStatusChange(t("config.health.synced"));
      setTimeout(() => onStatusChange(null), 2400);
    } finally {
      setSyncing(false);
    }
  }

  const sleepMinutes = typeof snapshot?.sleepMinutes === "number" ? snapshot.sleepMinutes : null;
  const steps = typeof snapshot?.steps === "number" ? snapshot.steps : null;
  const syncedAt = typeof snapshot?.syncedAt === "string" ? snapshot.syncedAt : null;
  const locale = resolveIntlLocale(i18n.language);
  const sleepText = sleepMinutes ? t("config.health.sleepHours", { hours: Math.round((sleepMinutes / 60) * 10) / 10 }) : t("config.health.sleepPending");
  const stepsText = steps != null ? t("config.health.steps", { count: Math.round(steps).toLocaleString(locale) }) : t("config.health.stepsExtra");

  return (
    <div className="config-row" style={{ cursor: syncing ? "wait" : "pointer", opacity: syncing ? 0.7 : 1 }} onClick={handleSync}>
      <div className="config-row-label">
        <div className="icon-bg" style={{ background: snapshot ? "var(--phase-accent-soft)" : "rgba(176,180,196,.12)" }}>
          <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke={snapshot ? "var(--accent-sage)" : "var(--accent-sky)"} strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round">
            <path d="M20.8 4.6a5.5 5.5 0 0 0-7.8 0L12 5.6l-1-1a5.5 5.5 0 0 0-7.8 7.8l1 1L12 21l7.8-7.6 1-1a5.5 5.5 0 0 0 0-7.8Z" />
          </svg>
        </div>
        <div>
          <p className="config-row-text">Health Connect</p>
          <p className="config-row-sub">
            {loading ? t("config.health.checking") : snapshot ? `${sleepText} · ${stepsText}` : nativeAvailable ? t("config.health.connectSleep") : t("config.health.androidAvailable")}
          </p>
          {syncedAt && (
            <p className="config-row-sub" style={{ marginTop: 2 }}>
              {t("config.health.updated", { date: new Date(syncedAt).toLocaleString(locale, { day: "2-digit", month: "2-digit", hour: "2-digit", minute: "2-digit" }) })}
            </p>
          )}
        </div>
      </div>
      <span style={{ fontSize: 11, fontWeight: 800, color: "var(--accent-peach)", flexShrink: 0 }}>
        {syncing ? t("config.health.syncing") : snapshot ? t("config.health.update") : t("config.health.connect")}
      </span>
    </div>
  );
}

type DeletionStatusResponse =
  | { status: "none" }
  | { status: "requested"; token: string; requestedAt: string; confirmDeadline: string }
  | { status: "confirmed"; confirmedAt: string; scheduledFor: string }
  | { status: "cancelled"; cancelledAt: string };

export function PrivacyDeleteSection({ onStatusChange }: { onStatusChange: (msg: string | null) => void }) {
  const l = useLocalizedCopy();
  const { i18n } = useTranslation();
  const [busy, setBusy] = useState(false);
  const [confirmingStart, setConfirmingStart] = useState(false);
  const [localStatus, setLocalStatus] = useState<string | null>(null);
  const [state, setState] = useState<DeletionStatusResponse>({ status: "none" });

  const refresh = useCallback(async () => {
    try {
      const data = (await api.get("/privacy/deletion-status")) as DeletionStatusResponse;
      setState(data);
    } catch {
      // Se a consulta falhar, a pessoa ainda pode iniciar o pedido abaixo.
    }
  }, []);

  useEffect(() => {
    void refresh();
  }, [refresh]);

  function report(message: string) {
    setLocalStatus(message);
    onStatusChange(message);
  }

  async function handleRequest() {
    setBusy(true);
    setLocalStatus(null);
    onStatusChange(null);
    try {
      const data = (await api.post("/privacy/delete-request", {})) as DeletionStatusResponse;
      setState(data);
      setConfirmingStart(false);
      report(l(
        "Pedido iniciado. Para valer, confirme abaixo em até 24 horas.",
        "Request started. To make it count, confirm below within 24 hours.",
      ));
    } catch {
      report(l(
        "Não consegui iniciar o pedido agora. Toque de novo para tentar outra vez.",
        "I could not start the request right now. Tap again to retry.",
      ));
    } finally {
      setBusy(false);
    }
  }

  async function handleConfirm() {
    if (state.status !== "requested") return;
    setBusy(true);
    setLocalStatus(null);
    onStatusChange(null);
    try {
      const data = (await api.post("/privacy/delete-confirm", { token: state.token })) as DeletionStatusResponse;
      setState(data);
      report(l(
        "Exclusão confirmada. Você ainda pode cancelar até a data marcada abaixo.",
        "Deletion confirmed. You can still cancel until the date shown below.",
      ));
    } catch {
      report(l(
        "Não consegui confirmar agora. Se o prazo de 24 horas passou, comece o pedido de novo.",
        "I could not confirm right now. If the 24-hour window has passed, start the request again.",
      ));
      void refresh();
    } finally {
      setBusy(false);
    }
  }

  async function handleCancel() {
    setBusy(true);
    setLocalStatus(null);
    onStatusChange(null);
    try {
      const data = (await api.post("/privacy/delete-cancel", {})) as DeletionStatusResponse;
      setState(data);
      setConfirmingStart(false);
      report(l("Pedido de exclusão cancelado. Sua conta continua como está.", "Deletion request canceled. Your account stays as it is."));
    } catch {
      report(l(
        "Não consegui cancelar agora. Tente de novo em alguns instantes.",
        "I could not cancel right now. Try again in a moment.",
      ));
    } finally {
      setBusy(false);
    }
  }

  const locale = resolveIntlLocale(i18n.language);
  const formatDate = (value: string) => new Date(value).toLocaleDateString(locale, {
    day: "numeric",
    month: "long",
    year: "numeric",
  });
  const dangerColor = "var(--accent-warm-coral, #d77b6c)";
  const panelStyle: CSSProperties = {
    margin: "4px 0 10px",
    padding: 14,
    borderRadius: 16,
    background: "rgba(215,123,108,.08)",
    border: "1px solid rgba(215,123,108,.28)",
    display: "grid",
    gap: 10,
  };
  const primaryButtonStyle: CSSProperties = {
    minHeight: 44,
    borderRadius: 999,
    border: 0,
    background: dangerColor,
    color: "#fff",
    fontWeight: 800,
    cursor: busy ? "wait" : "pointer",
    fontFamily: "inherit",
    padding: "10px 16px",
  };
  const secondaryButtonStyle: CSSProperties = {
    minHeight: 44,
    borderRadius: 999,
    border: "1px solid var(--warm-border)",
    background: "#fff",
    color: "var(--text-1)",
    fontWeight: 800,
    cursor: busy ? "wait" : "pointer",
    fontFamily: "inherit",
    padding: "10px 16px",
  };

  return (
    <div>
      <button
        type="button"
        className="config-row"
        style={{
          width: "100%",
          textAlign: "left",
          fontFamily: "inherit",
          cursor: busy ? "wait" : "pointer",
          opacity: busy ? 0.72 : 1,
        }}
        disabled={busy}
        aria-expanded={confirmingStart || state.status === "requested" || state.status === "confirmed"}
        onClick={() => {
          if (state.status === "none" || state.status === "cancelled") {
            setConfirmingStart((open) => !open);
          } else {
            document.getElementById("privacy-delete-panel")?.scrollIntoView({ behavior: "smooth", block: "center" });
          }
        }}
      >
        <span className="config-row-label">
          <span className="icon-bg" style={{ background: "rgba(215,123,108,.12)" }}>
            <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke={dangerColor} strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
              <path d="M3 6h18" />
              <path d="M19 6v14a2 2 0 0 1-2 2H7a2 2 0 0 1-2-2V6" />
              <path d="M8 6V4a2 2 0 0 1 2-2h4a2 2 0 0 1 2 2v2" />
              <path d="M10 11v6" />
              <path d="M14 11v6" />
            </svg>
          </span>
          <span>
            <span className="config-row-text" style={{ display: "block" }}>
              {busy
                ? l("Processando...", "Processing...")
                : state.status === "requested"
                  ? l("Pedido de exclusão iniciado", "Deletion request started")
                  : state.status === "confirmed"
                    ? l("Exclusão da conta marcada", "Account deletion scheduled")
                    : l("Apagar minha conta", "Delete my account")}
            </span>
            <span className="config-row-sub" style={{ display: "block" }}>
              {state.status === "requested"
                ? l(`Confirme até ${formatDate(state.confirmDeadline)} para o pedido valer.`, `Confirm by ${formatDate(state.confirmDeadline)} for the request to count.`)
                : state.status === "confirmed"
                  ? l(`Apagamos tudo em ${formatDate(state.scheduledFor)}. Até lá, dá para cancelar.`, `We delete everything on ${formatDate(state.scheduledFor)}. Until then, you can cancel.`)
                  : l("Apaga perfil, check-ins, diário e objetivos. Pedimos confirmação antes.", "Deletes profile, check-ins, journal, and goals. We ask for confirmation first.")}
            </span>
          </span>
        </span>
      </button>

      {confirmingStart && (state.status === "none" || state.status === "cancelled") && (
        <div role="alert" id="privacy-delete-panel" style={panelStyle}>
          <strong>{l("Tem certeza de que quer apagar sua conta?", "Are you sure you want to delete your account?")}</strong>
          <p style={{ margin: 0, fontSize: 13, lineHeight: 1.55, color: "var(--text-2)" }}>
            {l(
              "Funciona em duas confirmações: primeiro você inicia o pedido e confirma em até 24 horas. Depois, a exclusão fica marcada para 30 dias depois — e você pode cancelar até lá. Se quiser guardar seus dados, baixe a cópia acima antes.",
              "It takes two confirmations: first you start the request and confirm within 24 hours. Then deletion is scheduled 30 days later — and you can cancel until then. If you want to keep your data, download the copy above first.",
            )}
          </p>
          <div style={{ display: "flex", flexWrap: "wrap", gap: 8 }}>
            <button type="button" style={primaryButtonStyle} disabled={busy} onClick={() => void handleRequest()}>
              {l("Sim, iniciar pedido de exclusão", "Yes, start deletion request")}
            </button>
            <button type="button" style={secondaryButtonStyle} disabled={busy} onClick={() => setConfirmingStart(false)}>
              {l("Manter minha conta", "Keep my account")}
            </button>
          </div>
        </div>
      )}

      {state.status === "requested" && (
        <div role="alert" id="privacy-delete-panel" style={panelStyle}>
          <strong>{l("Falta a confirmação final", "One final confirmation is missing")}</strong>
          <p style={{ margin: 0, fontSize: 13, lineHeight: 1.55, color: "var(--text-2)" }}>
            {l(
              `Se você confirmar, a exclusão fica marcada para 30 dias depois e pode ser cancelada até lá. Sem confirmar até ${formatDate(state.confirmDeadline)}, o pedido deixa de valer.`,
              `If you confirm, deletion is scheduled 30 days later and can be canceled until then. Without confirmation by ${formatDate(state.confirmDeadline)}, the request expires.`,
            )}
          </p>
          <div style={{ display: "flex", flexWrap: "wrap", gap: 8 }}>
            <button type="button" style={primaryButtonStyle} disabled={busy} onClick={() => void handleConfirm()}>
              {l("Confirmar exclusão da conta", "Confirm account deletion")}
            </button>
            <button type="button" style={secondaryButtonStyle} disabled={busy} onClick={() => void handleCancel()}>
              {l("Cancelar pedido", "Cancel request")}
            </button>
          </div>
        </div>
      )}

      {state.status === "confirmed" && (
        <div role="status" id="privacy-delete-panel" style={panelStyle}>
          <strong>{l(`Exclusão marcada para ${formatDate(state.scheduledFor)}`, `Deletion scheduled for ${formatDate(state.scheduledFor)}`)}</strong>
          <p style={{ margin: 0, fontSize: 13, lineHeight: 1.55, color: "var(--text-2)" }}>
            {l("Mudou de ideia? Cancele aqui e sua conta continua como está.", "Changed your mind? Cancel here and your account stays as it is.")}
          </p>
          <div>
            <button type="button" style={secondaryButtonStyle} disabled={busy} onClick={() => void handleCancel()}>
              {l("Cancelar exclusão e manter minha conta", "Cancel deletion and keep my account")}
            </button>
          </div>
        </div>
      )}

      {localStatus && (
        <p role="status" style={{ margin: "4px 0 8px", fontSize: 12, lineHeight: 1.5, color: "var(--text-2)" }}>
          {localStatus}
        </p>
      )}
    </div>
  );
}

export function PrivacyDataSection({ onStatusChange }: { onStatusChange: (msg: string | null) => void }) {
  const l = useLocalizedCopy();
  const [exporting, setExporting] = useState(false);
  const [localStatus, setLocalStatus] = useState<string | null>(null);

  async function handleExport() {
    setExporting(true);
    setLocalStatus(null);
    onStatusChange(null);

    try {
      const data = await api.get("/privacy/export");
      const blob = new Blob([JSON.stringify(data, null, 2)], { type: "application/json" });
      const url = URL.createObjectURL(blob);
      const link = document.createElement("a");
      const stamp = new Date().toISOString().slice(0, 10);
      link.href = url;
      link.download = `airia-dados-${stamp}.json`;
      document.body.appendChild(link);
      link.click();
      link.remove();
      URL.revokeObjectURL(url);
      const message = l("Pronto. O arquivo com seus dados foi baixado.", "Done. The file with your data was downloaded.");
      setLocalStatus(message);
      onStatusChange(message);
    } catch {
      const message = l(
        "Não consegui baixar seus dados agora. Toque de novo para tentar outra vez.",
        "I could not download your data right now. Tap again to retry.",
      );
      setLocalStatus(message);
      onStatusChange(message);
    } finally {
      setExporting(false);
    }
  }

  return (
    <div>
      <button
        type="button"
        className="config-row"
        style={{
          width: "100%",
          textAlign: "left",
          fontFamily: "inherit",
          cursor: exporting ? "wait" : "pointer",
          opacity: exporting ? 0.72 : 1,
        }}
        disabled={exporting}
        onClick={() => void handleExport()}
      >
        <span className="config-row-label">
          <span className="icon-bg" style={{ background: "rgba(176,180,196,.12)" }}>
            <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="var(--accent-sky)" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
              <path d="M14 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V8Z" />
              <path d="M14 2v6h6" />
              <path d="M12 18v-6" />
              <path d="m9 15 3 3 3-3" />
            </svg>
          </span>
          <span>
            <span className="config-row-text" style={{ display: "block" }}>
              {exporting ? l("Preparando seu arquivo...", "Preparing your file...") : l("Baixar uma cópia dos meus dados", "Download a copy of my data")}
            </span>
            <span className="config-row-sub" style={{ display: "block" }}>
              {l("Perfil, check-ins, diário e objetivos em um arquivo para você guardar.", "Profile, check-ins, journal, and goals in one file for you to keep.")}
            </span>
          </span>
        </span>
        <span style={{ fontSize: 11, fontWeight: 800, color: "var(--accent-sky)", flexShrink: 0 }}>
          {l("Baixar", "Download")}
        </span>
      </button>
      {localStatus && (
        <p role="status" style={{ margin: "4px 0 8px", fontSize: 12, lineHeight: 1.5, color: "var(--text-2)" }}>
          {localStatus}
        </p>
      )}
    </div>
  );
}

type ToggleProps = { on: boolean; onToggle: () => void | Promise<void> };

function Toggle({ on, onToggle }: ToggleProps) {
  return (
    <button type="button" className={`toggle ${on ? "on" : "off"}`} onClick={() => void onToggle()} role="switch" aria-checked={on} style={{ border: 0, padding: 0, cursor: "pointer", flexShrink: 0 }}>
      <span className="toggle-knob" />
    </button>
  );
}

export function PreferencesPage() {
  const { t } = useTranslation();
  const l = useLocalizedCopy();
  const [currentLang, setCurrentLang] = useState<SupportedLanguage>(getCurrentLanguage());
  const navigate = useNavigate();
  const [searchParams, setSearchParams] = useSearchParams();
  const {
    state,
    setName,
    toggleCheckinReminder,
    setCheckinReminderTimes,
    updateNotificationPreferences,
    toggleQuietMode,
    toggleTheme,
    resetOnboardingDraft,
    refreshData,
    saveProfile,
    signOut,
  } = useAuraStore();
  const [accountStatus, setAccountStatus] = useState<string | null>(null);
  const [isSigningOut, setIsSigningOut] = useState(false);
  const [savingTraits, setSavingTraits] = useState(false);
  const [cycleStartDraft, setCycleStartDraft] = useState<string>(state.cycleStart ?? "");
  const [cycleLengthDraft, setCycleLengthDraft] = useState<number>(state.cycleLength ?? 28);
  const [notificationsOpen, setNotificationsOpen] = useState(true);
  const [aboutAppOpen, setAboutAppOpen] = useState(false);
  const [phaseLegendOpen, setPhaseLegendOpen] = useState(false);
  const gcalConnectedTrackedRef = useRef(false);
  const cycleReport = useMemo(
    () => computeMoodCycle(state.checkinHistory || []),
    [state.checkinHistory],
  );

  useEffect(() => {
    setCycleStartDraft(state.cycleStart ?? "");
  }, [state.cycleStart]);

  useEffect(() => {
    if (typeof state.cycleLength === "number" && state.cycleLength >= 15 && state.cycleLength <= 60) {
      setCycleLengthDraft(state.cycleLength);
    }
  }, [state.cycleLength]);

  const cyclePreview = useMemo(
    () => computeSmartCyclePrompt({
      biologicalSex: state.biologicalSex,
      cycleStart: cycleStartDraft || null,
      cycleLength: cycleLengthDraft,
      checkinHistory: state.checkinHistory ?? [],
      todayIso: getLocalDateKey(),
    }),
    [state.biologicalSex, cycleStartDraft, cycleLengthDraft, state.checkinHistory],
  );

  async function saveProfileTraits(patch: {
    biologicalSex?: "female" | "male" | null;
    cycleStart?: string | null;
    cycleLength?: number | null;
    medicationCurrentlyUsing?: boolean;
  }) {
    setSavingTraits(true);
    setAccountStatus(null);
    try {
      await api.post("/onboarding/profile-traits", {
        biologicalSex: patch.biologicalSex !== undefined ? patch.biologicalSex : (state.biologicalSex ?? null),
        cycleStart: patch.cycleStart !== undefined ? patch.cycleStart : (cycleStartDraft || null),
        cycleLength: patch.cycleLength !== undefined ? patch.cycleLength : cycleLengthDraft,
        medicationCurrentlyUsing:
          patch.medicationCurrentlyUsing !== undefined
            ? patch.medicationCurrentlyUsing
            : state.medicationCurrentlyUsing === true,
      });
      await refreshData();
      setAccountStatus(t("config.profileSaved"));
    } catch {
      setAccountStatus(t("config.profileSaveError"));
    } finally {
      setSavingTraits(false);
    }
  }

  function handleReplayTour() {
    resetFirstDayTour(state.email || null);
    navigate("/home");
  }

  useEffect(() => {
    const gcalStatus = searchParams.get("gcal");
    if (!gcalStatus) return;

    if (gcalStatus === "connected") {
      setAccountStatus(t("config.gcalConnected"));
      if (!gcalConnectedTrackedRef.current) {
        gcalConnectedTrackedRef.current = true;
        trackEvent("gcal_connected", {
          source: "oauth_return",
        });
      }
    } else if (gcalStatus === "error") {
      setAccountStatus(t("config.gcalConnectError"));
    }

    const nextParams = new URLSearchParams(searchParams);
    nextParams.delete("gcal");
    nextParams.delete("reason");
    setSearchParams(nextParams, { replace: true });
  }, [searchParams, setSearchParams]);

  const displayName = state.name
    ? state.name.split(" ").map((w) => w.charAt(0).toUpperCase() + w.slice(1).toLowerCase()).join(" ")
    : "";

  async function handleSaveProfile() {
    setAccountStatus(null);
    try {
      await saveProfile();
      setAccountStatus(t("config.profileSaved"));
    } catch {
      setAccountStatus(t("config.profileSaveError"));
    }
  }

  async function handleSignOut() {
    if (isSigningOut) return;
    setIsSigningOut(true);
    try { await signOut(); } catch { /* logout local já limpo */ }
    // Recarrega duro na pública: nenhum estado/sessão antigo sobrevive.
    window.location.replace("/");
  }

  function handleRedoOnboarding() {
    restartOnboardingFlow(resetOnboardingDraft, navigate);
  }

  async function handleNotificationPatch(patch: Partial<NotificationPreferences>) {
    if (Object.values(patch).some((value) => value === true)) {
      const { requestNotificationPermission } = await import("../hooks/useHabitReminders");
      await requestNotificationPermission();
    }
    await updateNotificationPreferences(patch);
  }

  const notificationPrefs = state.notificationPreferences;
  const isDarkTheme = state.theme === "dark" || state.theme === "Tema escuro";
  const aboutAppSections = [
    ["ai", "✦", t("config.aboutApp.aiTitle"), t("config.aboutApp.aiDescription")],
    ["purpose", "🧭", t("config.aboutApp.purposeTitle"), t("config.aboutApp.purposeDescription")],
    ["phase", "🌙", t("config.aboutApp.phaseTitle"), t("config.aboutApp.phaseDescription")],
    ["chart", "📈", t("config.aboutApp.chartTitle"), t("config.aboutApp.chartDescription")],
    ["forecast", "🔮", t("config.aboutApp.forecastTitle"), t("config.aboutApp.forecastDescription")],
    ["autonomy", "🧭", t("config.aboutApp.autonomyTitle"), t("config.aboutApp.autonomyDescription")],
    ["alerts", "⚠️", t("config.aboutApp.alertsTitle"), t("config.aboutApp.alertsDescription")],
    ["patterns", "📊", t("config.aboutApp.patternsTitle"), t("config.aboutApp.patternsDescription")],
    ["patternsCards", "🕸️", t("config.aboutApp.patternCardsTitle"), t("config.aboutApp.patternCardsDescription")],
    ["harmony", "⚖️", t("config.aboutApp.harmonyTitle"), t("config.aboutApp.harmonyDescription")],
    ["weekly", "↔️", t("config.aboutApp.weeklyCompareTitle"), t("config.aboutApp.weeklyCompareDescription")],
    ["checkin", "😊", t("config.aboutApp.checkinTitle"), t("config.aboutApp.checkinDescription")],
    ["context", "🎯", t("config.aboutApp.contextTitle"), t("config.aboutApp.contextDescription")],
  ] as const;

  return (
    <div className="aura-page-shell">
      <div className="screen-content">
        {/* Header */}
        <div className="aura-page-header">
          <p className="aura-page-kicker">{t("config.kicker")}</p>
          <h2 className="aura-page-title">{t("config.title")}</h2>
          <p className="aura-page-subtitle">{l("Assinatura, lembretes, privacidade e ajuda em um só lugar.", "Subscription, reminders, privacy, and help in one place.")}</p>
        </div>

        {/* Atalhos: o que a pessoa mais procura, sem caçar na tela */}
        <nav
          aria-label={l("Atalhos das configurações", "Settings shortcuts")}
          style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: 8, marginBottom: "calc(var(--a) * 1.2)" }}
        >
          {[
            { id: "settings-subscription", label: l("Assinatura", "Subscription") },
            { id: "settings-reminders", label: l("Lembretes", "Reminders") },
            { id: "settings-privacy", label: l("Privacidade e dados", "Privacy and data") },
            { id: "settings-help", label: l("Ajuda", "Help") },
          ].map((item) => (
            <button
              key={item.id}
              type="button"
              onClick={() => document.getElementById(item.id)?.scrollIntoView({ behavior: "smooth", block: "start" })}
              style={{
                minHeight: 44,
                borderRadius: 999,
                border: "1px solid #e7e1df",
                background: "#ffffff",
                color: "#1d1b1a",
                fontWeight: 800,
                fontSize: 13,
                cursor: "pointer",
                fontFamily: "inherit",
                padding: "10px 12px",
              }}
            >
              {item.label}
            </button>
          ))}
        </nav>

        {/* Profile card */}
        <div
          className="aura-card"
          style={{
            marginBottom: "calc(var(--a) * 1.2)",
            display: "flex",
            alignItems: "center",
            gap: "12px",
          }}
        >
          <div
            style={{
              width: "48px",
              height: "48px",
              borderRadius: "50%",
              background: "var(--accent-peach)",
              display: "flex",
              alignItems: "center",
              justifyContent: "center",
              flexShrink: 0,
            }}
          >
            <span style={{ fontSize: "20px", color: "#fff", fontWeight: 700 }}>
              {(displayName || "?").charAt(0)}
            </span>
          </div>
          <div style={{ flex: 1 }}>
            <p style={{ fontSize: "14px", fontWeight: 700, color: "var(--text-1)", margin: 0 }}>
              {displayName || t("config.user")}
            </p>
            <p style={{ fontSize: "11px", color: "var(--text-3)", margin: "2px 0 0" }}>{state.email}</p>
          </div>
          <AuraButtonV2 className="aura-btn-pill" onClick={handleSaveProfile}>
            {t("common.save")}
          </AuraButtonV2>
        </div>

        {/* ── Idioma / Language ── */}
        <div
          className="aura-card"
          style={{
            marginBottom: "calc(var(--a) * 1.2)",
            padding: "12px 14px",
          }}
        >
          <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", gap: 12 }}>
            <div style={{ minWidth: 0 }}>
              <p
                style={{
                  fontSize: 11,
                  fontWeight: 800,
                  letterSpacing: "0.12em",
                  textTransform: "uppercase",
                  color: "var(--text-3)",
                  margin: "0 0 2px",
                }}
              >
                {t("config.language.label")}
              </p>
              <p
                style={{
                  fontSize: 11.5,
                  color: "var(--text-3)",
                  margin: 0,
                  lineHeight: 1.35,
                }}
              >
                {t("config.language.description")}
              </p>
            </div>
            <div style={{ display: "flex", gap: 6, flexShrink: 0 }}>
            {(["pt", "en"] as const).map((lng) => {
              const isActive = currentLang === lng;
              return (
                <button
                  key={lng}
                  type="button"
                  onClick={async () => {
                    await setLanguage(lng);
                    setCurrentLang(lng);
                  }}
                  style={{
                    minWidth: 46,
                    padding: "7px 10px",
                    borderRadius: 12,
                    border: isActive
                      ? "1.5px solid var(--phase-accent)"
                      : "1px solid var(--phase-border)",
                    background: isActive ? "var(--phase-accent-soft)" : "var(--airia-surface-strong)",
                    color: isActive ? "var(--phase-accent-text)" : "var(--text-2)",
                    fontSize: 12,
                    fontWeight: 800,
                    cursor: "pointer",
                    fontFamily: "var(--font-sans, sans-serif)",
                    display: "flex",
                    alignItems: "center",
                    justifyContent: "center",
                    gap: 8,
                  }}
                  aria-pressed={isActive}
                >
                  <span aria-hidden style={{ fontSize: 11, letterSpacing: ".04em" }}>{lng === "pt" ? "BR" : "US"}</span>
                </button>
              );
            })}
            </div>
          </div>
        </div>

        {/* ── Saiba sobre o app ── */}
        <div
          className="aura-card"
          style={{
            marginBottom: "calc(var(--a) * 1.2)",
            padding: aboutAppOpen ? "16px 18px" : "14px 16px",
          }}
        >
          <button
            type="button"
            onClick={() => setAboutAppOpen((open) => !open)}
            aria-expanded={aboutAppOpen}
            style={{
              width: "100%",
              display: "flex",
              alignItems: "flex-start",
              justifyContent: "space-between",
              gap: 12,
              padding: 0,
              border: "none",
              background: "transparent",
              cursor: "pointer",
              textAlign: "left",
              fontFamily: "var(--font-sans, sans-serif)",
            }}
          >
            <div>
              <p
                style={{
                  fontSize: 11,
                  fontWeight: 700,
                  letterSpacing: "0.12em",
                  textTransform: "uppercase",
                  color: "var(--text-3)",
                  margin: "0 0 4px",
                }}
              >
                {l("Como a Airia funciona", "How Airia works")}
              </p>
              <p
                style={{
                  fontSize: 13,
                  color: "var(--text-2)",
                  margin: 0,
                  lineHeight: 1.45,
                }}
              >
                {l("Entenda, em linguagem simples, como a Airia lê seu dia.", "Understand, in plain language, how Airia reads your day.")}
              </p>
            </div>
            <span
              aria-hidden
              style={{
                width: 24,
                height: 24,
                borderRadius: 999,
                display: "inline-flex",
                alignItems: "center",
                justifyContent: "center",
                color: "var(--accent-peach)",
                background: "var(--phase-accent-soft)",
                transform: aboutAppOpen ? "rotate(90deg)" : "rotate(0deg)",
                transition: "transform .18s ease",
                flexShrink: 0,
                marginTop: 2,
              }}
            >
              ›
            </span>
          </button>

          {aboutAppOpen && (
            <>
              <div style={{ display: "grid", gap: 8, marginTop: 12 }}>
                {aboutAppSections.map(([key, icon, title, description]) => (
                  <div
                    key={key}
                    style={{
                      display: "flex",
                      gap: 10,
                      padding: "10px 11px",
                      borderRadius: 14,
                      background: "rgba(255,255,255,.72)",
                      border: "1px solid rgba(55,69,61,.08)",
                    }}
                  >
                    <span style={{ fontSize: 16, width: 22, flexShrink: 0 }}>{icon}</span>
                    <div>
                      <p style={{ margin: 0, fontSize: 12.5, fontWeight: 800, color: "var(--text-1)" }}>
                        {title}
                      </p>
                      <p style={{ margin: "2px 0 0", fontSize: 11.5, lineHeight: 1.45, color: "var(--text-3)" }}>
                        {description}
                      </p>
                    </div>
                  </div>
                ))}
              </div>
              <button
                type="button"
                onClick={() => setPhaseLegendOpen(true)}
                style={{
                  marginTop: 12,
                  width: "100%",
                  border: "1.5px solid var(--phase-border)",
                  background: "var(--phase-accent-soft)",
                  color: "var(--phase-accent-text)",
                  fontSize: 12,
                  fontWeight: 800,
                  letterSpacing: "0.04em",
                  textTransform: "uppercase",
                  padding: "10px 12px",
                  borderRadius: 14,
                  cursor: "pointer",
                  fontFamily: "var(--font-sans, sans-serif)",
                }}
              >
                {t("config.aboutApp.openPhases")}
              </button>
            </>
          )}
        </div>

        {/* Perfil section */}
        <div className="config-section">
          <p className="config-section-title">{t("config.profile")}</p>
          <div className="aura-input-wrap" style={{ marginBottom: "8px" }}>
            <label className="aura-input-label">{t("config.name")}</label>
            <div className="aura-input aura-inline-field">
              <input
                type="text"
                value={state.name}
                onChange={(e) => setName(e.target.value)}
                placeholder={t("config.namePlaceholder")}
                className="aura-inline-input"
              />
            </div>
          </div>
          <div className="aura-input-wrap" style={{ marginBottom: "10px" }}>
            <label className="aura-input-label">Email</label>
            <div className="aura-input aura-inline-field">
              <input
                type="email"
                value={state.email}
                readOnly
                placeholder={t("config.emailPlaceholder")}
                className="aura-inline-input"
                style={{ color: "var(--text-3)" }}
              />
            </div>
          </div>
          <div className="aura-input-wrap" style={{ marginBottom: "10px" }}>
            <label className="aura-input-label">{l("Sexo", "Sex")}</label>
            <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: 8 }}>
              {([
                { id: "female" as const, label: l("Feminino", "Female") },
                { id: "male" as const, label: l("Masculino", "Male") },
              ]).map((option) => {
                const active = state.biologicalSex === option.id;
                return (
                  <button
                    key={option.id}
                    type="button"
                    disabled={savingTraits}
                    aria-pressed={active}
                    onClick={() => void saveProfileTraits({
                      biologicalSex: option.id,
                      ...(option.id === "male" ? { cycleStart: null } : {}),
                    })}
                    style={{
                      minHeight: 40,
                      borderRadius: 12,
                      border: `1.5px solid ${active ? "var(--accent-peach)" : "var(--warm-border-2)"}`,
                      background: active ? "var(--accent-peach-a3)" : "rgba(255,255,255,.72)",
                      color: active ? "var(--accent-peach-ink)" : "var(--text-2)",
                      fontWeight: active ? 800 : 600,
                      fontSize: 13,
                      cursor: savingTraits ? "wait" : "pointer",
                      fontFamily: "inherit",
                    }}
                  >
                    {option.label}
                  </button>
                );
              })}
            </div>
          </div>

          {state.biologicalSex === "female" && (
            <div
              style={{
                marginBottom: 10,
                padding: "12px",
                borderRadius: 14,
                background: "var(--phase-accent-soft)",
                border: "1px solid var(--phase-border)",
                display: "grid",
                gap: 8,
              }}
            >
              <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", gap: 8 }}>
                <span style={{ fontSize: 12, fontWeight: 800, color: "var(--text-1)" }}>
                  {l("Ciclo menstrual", "Menstrual cycle")}
                </span>
                {cyclePreview.cycleDay !== null && cyclePreview.phaseLabelPt && (
                  <span style={{ fontSize: 11, fontWeight: 700, color: "var(--accent-peach-ink)" }}>
                    {l(
                      `Dia ${cyclePreview.cycleDay} · ${cyclePreview.phaseLabelPt}`,
                      `Day ${cyclePreview.cycleDay} · ${cyclePreview.phaseLabelEn ?? cyclePreview.phaseLabelPt}`,
                    )}
                  </span>
                )}
              </div>
              <div style={{ display: "grid", gridTemplateColumns: "1fr 92px", gap: 8 }}>
                <label style={{ fontSize: 11, color: "var(--text-3)", fontWeight: 600 }}>
                  {l("Última menstruação", "Last period start")}
                  <input
                    type="date"
                    value={cycleStartDraft}
                    max={getLocalDateKey()}
                    onChange={(event) => {
                      const nextDate = event.target.value;
                      setCycleStartDraft(nextDate);
                      void saveProfileTraits({ cycleStart: nextDate || null, cycleLength: cycleLengthDraft });
                    }}
                    style={{
                      width: "100%",
                      boxSizing: "border-box",
                      marginTop: 4,
                      minHeight: 38,
                      padding: "6px 10px",
                      borderRadius: 10,
                      border: "1px solid var(--warm-border-2)",
                      background: "#fff",
                      fontSize: 12.5,
                      color: "var(--text-1)",
                      fontFamily: "inherit",
                    }}
                  />
                </label>
                <label style={{ fontSize: 11, color: "var(--text-3)", fontWeight: 600 }}>
                  {l("Duração", "Length")}
                  <input
                    type="number"
                    min={15}
                    max={60}
                    value={cycleLengthDraft}
                    onChange={(event) => {
                      const parsed = Number(event.target.value);
                      if (Number.isFinite(parsed)) setCycleLengthDraft(parsed);
                    }}
                    onBlur={() => {
                      const clamped = Math.min(60, Math.max(15, Math.round(cycleLengthDraft || 28)));
                      setCycleLengthDraft(clamped);
                      void saveProfileTraits({ cycleStart: cycleStartDraft || null, cycleLength: clamped });
                    }}
                    style={{
                      width: "100%",
                      boxSizing: "border-box",
                      marginTop: 4,
                      minHeight: 38,
                      padding: "6px 10px",
                      borderRadius: 10,
                      border: "1px solid var(--warm-border-2)",
                      background: "#fff",
                      fontSize: 12.5,
                      color: "var(--text-1)",
                      fontFamily: "inherit",
                      fontVariantNumeric: "tabular-nums",
                    }}
                  />
                </label>
              </div>
              <p style={{ margin: 0, fontSize: 11, color: "var(--text-3)", lineHeight: 1.4 }}>
                {l(
                  "Calculado automaticamente. Só perguntamos no check-in perto da data prevista.",
                  "Calculated automatically. We only ask at check-in near your expected date.",
                )}
              </p>
            </div>
          )}

          <div className="config-row" style={{ paddingLeft: 0, paddingRight: 0 }}>
            <div className="config-row-label">
              <div>
                <p className="config-row-text">{l("Medicação no check-in diário", "Medication in daily check-in")}</p>
                <p className="config-row-sub">
                  {l("Opcional — mostra a pergunta ao registrar seu dia", "Optional — shows the question when logging your day")}
                </p>
              </div>
            </div>
            <Toggle
              on={state.medicationCurrentlyUsing === true}
              onToggle={() => void saveProfileTraits({ medicationCurrentlyUsing: state.medicationCurrentlyUsing !== true })}
            />
          </div>
          {accountStatus && (
            <p style={{ fontSize: 11, color: "var(--text-3)", margin: "8px 0 0" }}>
              {accountStatus}
            </p>
          )}
        </div>

        {/* Lembretes */}
        <div className="config-section" id="settings-reminders" style={{ scrollMarginTop: 16 }}>
          <button
            type="button"
            className="config-section-title config-section-toggle"
            onClick={() => setNotificationsOpen((open) => !open)}
            aria-expanded={notificationsOpen}
          >
            <span>{l("Lembretes", "Reminders")}</span>
            <span>{notificationsOpen ? t("config.collapse") : t("config.open")}</span>
          </button>
          {notificationsOpen && (
            <>
          <div className="config-row">
            <div className="config-row-label">
              <div className="icon-bg" style={{ background: "var(--accent-peach-a3)" }}>
                <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="var(--accent-peach)" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round">
                  <path d="M18 8A6 6 0 0 0 6 8c0 7-3 9-3 9h18s-3-2-3-9" /><path d="M13.73 21a2 2 0 0 1-3.46 0" />
                </svg>
              </div>
              <div>
                <p className="config-row-text">{l("Lembrar de fazer check-in", "Remind me to check in")}</p>
                <p className="config-row-sub">{t("config.checkinReminderTimes", { morning: state.morningCheckinTime, evening: state.eveningCheckinTime })}</p>
              </div>
            </div>
            <Toggle on={state.checkinReminder ?? true} onToggle={toggleCheckinReminder} />
          </div>
          <div className="config-row">
            <div className="config-row-label">
              <div className="icon-bg" style={{ background: "var(--phase-accent-soft)" }}>
                <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="var(--accent-sage)" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round">
                  <circle cx="12" cy="12" r="9" /><path d="M12 7v5l3 2" />
                </svg>
              </div>
              <div>
                <p className="config-row-text">{l("Horários desses lembretes", "Times for these reminders")}</p>
                <p className="config-row-sub">{l("Primeiro horário de manhã, segundo à noite", "First time in the morning, second at night")}</p>
              </div>
            </div>
            <div style={{ display: "flex", gap: 8 }}>
              <input
                type="time"
                value={state.morningCheckinTime}
                onChange={(event) => setCheckinReminderTimes({ morning: event.target.value })}
                className="aura-inline-input"
                style={{ width: 82, fontSize: 12, fontWeight: 700 }}
                aria-label={t("config.morningCheckinAria")}
              />
              <input
                type="time"
                value={state.eveningCheckinTime}
                onChange={(event) => setCheckinReminderTimes({ evening: event.target.value })}
                className="aura-inline-input"
                style={{ width: 82, fontSize: 12, fontWeight: 700 }}
                aria-label={t("config.eveningCheckinAria")}
              />
            </div>
          </div>
          <div className="config-row">
            <div className="config-row-label">
              <div className="icon-bg" style={{ background: "rgba(212,196,224,.16)" }}>
                <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="#9D8DB1" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round">
                  <path d="M12 20h9" /><path d="M16.5 3.5a2.1 2.1 0 0 1 3 3L7 19l-4 1 1-4Z" />
                </svg>
              </div>
              <div>
                <p className="config-row-text">{l("Lembrar de escrever no diário", "Remind me to write in the journal")}</p>
                <p className="config-row-sub">{t("config.journalReminderTimes", { morning: notificationPrefs.journalMorningTime, evening: notificationPrefs.journalEveningTime })}</p>
              </div>
            </div>
            <Toggle
              on={notificationPrefs.journal}
              onToggle={() => handleNotificationPatch({ journal: !notificationPrefs.journal })}
            />
          </div>
          {notificationPrefs.journal && (
            <div className="config-row">
              <div className="config-row-label">
                <div className="icon-bg" style={{ background: "rgba(176,180,196,.12)" }}>
                  <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="var(--accent-sky)" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round">
                    <circle cx="12" cy="12" r="9" /><path d="M12 6v6l4 2" />
                  </svg>
                </div>
                <div>
                  <p className="config-row-text">{l("Horários do diário", "Journal reminder times")}</p>
                  <p className="config-row-sub">{t("config.journalTimesDescription")}</p>
                </div>
              </div>
              <div style={{ display: "flex", gap: 8 }}>
                <input
                  type="time"
                  value={notificationPrefs.journalMorningTime}
                  onChange={(event) => handleNotificationPatch({ journalMorningTime: event.target.value })}
                  className="aura-inline-input"
                  style={{ width: 82, fontSize: 12, fontWeight: 700 }}
                  aria-label={t("config.journalFirstAria")}
                />
                <input
                  type="time"
                  value={notificationPrefs.journalEveningTime}
                  onChange={(event) => handleNotificationPatch({ journalEveningTime: event.target.value })}
                  className="aura-inline-input"
                  style={{ width: 82, fontSize: 12, fontWeight: 700 }}
                  aria-label={t("config.journalSecondAria")}
                />
              </div>
            </div>
          )}
          <div className="config-row">
            <div className="config-row-label">
              <div className="icon-bg" style={{ background: "var(--phase-accent-soft)" }}>
                <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="var(--accent-sage)" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round">
                  <path d="M12 3l1.8 5.2L19 10l-5.2 1.8L12 17l-1.8-5.2L5 10l5.2-1.8Z" /><path d="M19 16l.8 2.2L22 19l-2.2.8L19 22l-.8-2.2L16 19l2.2-.8Z" />
                </svg>
              </div>
              <div>
                <p className="config-row-text">{l("Avisos da Airia", "Messages from Airia")}</p>
                <p className="config-row-sub">{l("Quando seu ritmo muda ou vale retomar algo", "When your rhythm changes or something is worth resuming")}</p>
              </div>
            </div>
            <Toggle
              on={notificationPrefs.aiSuggestions}
              onToggle={() => handleNotificationPatch({ aiSuggestions: !notificationPrefs.aiSuggestions })}
            />
          </div>
          <div className="config-row">
            <div className="config-row-label">
              <div className="icon-bg" style={{ background: "rgba(176,180,196,.12)" }}>
                <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="var(--accent-sky)" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round">
                  <path d="M17.5 19H9a7 7 0 1 1 6.71-9h1.79a4.5 4.5 0 1 1 0 9Z" />
                </svg>
              </div>
              <div>
                <p className="config-row-text">{l("Não me avisar à noite", "Do not notify me at night")}</p>
                <p className="config-row-sub">{t("config.quietModeDescription", { start: state.quietModeStartTime, end: state.quietModeEndTime })}</p>
              </div>
            </div>
            <Toggle on={state.quietMode ?? false} onToggle={toggleQuietMode} />
          </div>
          </>
          )}
        </div>

        {/* Aparência section */}
        <div className="config-section">
          <p className="config-section-title">{t("config.appearance")}</p>
          <div className="config-row" style={{ alignItems: "stretch" }}>
            <div className="config-row-label" style={{ alignItems: "center" }}>
              <div className="icon-bg" style={{ background: isDarkTheme ? "rgba(190,230,243,.14)" : "rgba(180,185,169,.12)" }}>
                {isDarkTheme ? (
                  <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="var(--accent-sky-ink)" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round">
                    <path d="M21 12.8A8.2 8.2 0 1 1 11.2 3 6.4 6.4 0 0 0 21 12.8Z" />
                  </svg>
                ) : (
                  <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="var(--accent-sage-ink)" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round">
                    <circle cx="12" cy="12" r="5" /><path d="M12 1v2M12 21v2M4.22 4.22l1.42 1.42M18.36 18.36l1.42 1.42M1 12h2M21 12h2M4.22 19.78l1.42-1.42M18.36 5.64l1.42-1.42" />
                  </svg>
                )}
              </div>
              <div>
                <p className="config-row-text">{t("config.appTheme")}</p>
                <p className="config-row-sub">{isDarkTheme ? t("config.darkActive") : t("config.lightActive")}</p>
              </div>
            </div>
            <div style={{ display: "flex", gap: 6, alignItems: "center", flexShrink: 0 }}>
              {[
                { id: "light", label: t("config.light") },
                { id: "dark", label: t("config.dark") },
              ].map((option) => {
                const active = option.id === (isDarkTheme ? "dark" : "light");
                return (
                  <button
                    key={option.id}
                    type="button"
                    onClick={() => {
                      if (!active) toggleTheme();
                    }}
                    aria-pressed={active}
                    style={{
                      border: active ? "1.5px solid var(--phase-accent)" : "1px solid var(--phase-border)",
                      background: active ? "var(--phase-accent-soft)" : "var(--airia-surface)",
                      color: active ? "var(--accent-peach-ink)" : "var(--text-3)",
                      borderRadius: 999,
                      padding: "7px 10px",
                      fontSize: 11,
                      fontWeight: 800,
                      cursor: active ? "default" : "pointer",
                      fontFamily: "var(--font-sans, sans-serif)",
                    }}
                  >
                    {option.label}
                  </button>
                );
              })}
            </div>
          </div>
        </div>

        {/* Biblioteca section */}
        <div className="config-section">
          <p className="config-section-title">{t("config.content")}</p>
          <div
            className="config-row"
            style={{ cursor: "pointer" }}
            onClick={() => navigate("/conteudo")}
            role="button"
            tabIndex={0}
            onKeyDown={(e) => { if (e.key === "Enter" || e.key === " ") navigate("/conteudo"); }}
          >
            <div className="config-row-label">
              <div className="icon-bg" style={{ background: "var(--phase-accent-soft)" }}>
                <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="var(--phase-accent-text)" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round">
                  <path d="M2 3h6a4 4 0 0 1 4 4v14a3 3 0 0 0-3-3H2z"/><path d="M22 3h-6a4 4 0 0 0-4 4v14a3 3 0 0 1 3-3h7z"/>
                </svg>
              </div>
              <div>
                <p className="config-row-text">{t("config.contentLibrary")}</p>
                <p className="config-row-sub">{t("config.contentLibraryDescription")}</p>
              </div>
            </div>
            <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="var(--text-3)" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
              <polyline points="9 18 15 12 9 6" />
            </svg>
          </div>
        </div>

        {/* Assinatura */}
        <div className="config-section" id="settings-subscription" style={{ scrollMarginTop: 16 }}>
          <p className="config-section-title">{l("Assinatura", "Subscription")}</p>
          <div
            className="config-row"
            style={{ cursor: "pointer" }}
            onClick={() => navigate("/billing")}
            role="button"
            tabIndex={0}
            onKeyDown={(e) => { if (e.key === "Enter" || e.key === " ") { e.preventDefault(); navigate("/billing"); } }}
          >
            <div className="config-row-label">
              <div className="icon-bg" style={{ background: "var(--phase-accent-soft)" }}>
                <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="var(--phase-accent-text)" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round">
                  <path d="M12 2l2.4 7.4H22l-6 4.6 2.3 7.4-6.3-4.6L5.7 21.4 8 14 2 9.4h7.6z" />
                </svg>
              </div>
              <div>
                <p className="config-row-text">{l("Ver meu plano", "See my plan")}</p>
                <p className="config-row-sub">{l("Teste grátis, primeira cobrança e cancelamento, com as datas", "Free trial, first charge, and cancellation, with the dates")}</p>
              </div>
            </div>
            <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="var(--text-3)" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
              <polyline points="9 18 15 12 9 6" />
            </svg>
          </div>
        </div>

        {/* Privacidade e dados */}
        <div className="config-section" id="settings-privacy" style={{ scrollMarginTop: 16 }}>
          <p className="config-section-title">{l("Privacidade e dados", "Privacy and data")}</p>
          <p style={{ margin: "0 0 8px", fontSize: 12.5, lineHeight: 1.5, color: "var(--text-3)" }}>
            {l("Seus dados são seus: baixe uma cópia quando quiser ou apague a conta com confirmação.", "Your data is yours: download a copy whenever you want or delete your account with confirmation.")}
          </p>
          <PrivacyDataSection onStatusChange={setAccountStatus} />
          <div style={{ height: 1, background: "var(--warm-border)", opacity: 0.65, margin: "2px 0" }} />
          <PrivacyDeleteSection onStatusChange={setAccountStatus} />
          <div style={{ height: 1, background: "var(--warm-border)", opacity: 0.65, margin: "2px 0" }} />
          <button
            type="button"
            className="config-row"
            style={{ width: "100%", textAlign: "left", fontFamily: "inherit", cursor: "pointer" }}
            onClick={() => navigate("/privacy")}
          >
            <span className="config-row-label">
              <span>
                <span className="config-row-text" style={{ display: "block" }}>{l("Política de privacidade", "Privacy policy")}</span>
                <span className="config-row-sub" style={{ display: "block" }}>{l("O que guardamos, por quê e quais são seus direitos", "What we keep, why, and what your rights are")}</span>
              </span>
            </span>
            <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="var(--text-3)" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
              <polyline points="9 18 15 12 9 6" />
            </svg>
          </button>
        </div>

        {/* Conta e conexões (só quando existe alguma conexão para mostrar) */}
        {(FEATURES.connectedCalendar || isNativeShell()) && (
        <div className="config-section">
          <p className="config-section-title">{l("Conta e conexões", "Account and connections")}</p>
          {FEATURES.connectedCalendar && (
            <>
              <div style={{ height: 1, background: "var(--warm-border)", opacity: 0.65, margin: "2px 0" }} />
              <GCalSettingsSection onStatusChange={setAccountStatus} />
            </>
          )}
          {isNativeShell() && (
            <>
              <div style={{ height: 1, background: "var(--warm-border)", opacity: 0.65, margin: "2px 0" }} />
              <HealthConnectSettingsSection onStatusChange={setAccountStatus} />
            </>
          )}
        </div>
        )}

        {/* Ajuda */}
        <div className="config-section" id="settings-help" style={{ scrollMarginTop: 16 }}>
          <p className="config-section-title">{l("Ajuda", "Help")}</p>
          <div
            className="config-row"
            style={{ cursor: "pointer" }}
            onClick={handleReplayTour}
            role="button"
            tabIndex={0}
            onKeyDown={(event) => {
              if (event.key === "Enter" || event.key === " ") {
                event.preventDefault();
                handleReplayTour();
              }
            }}
          >
            <div className="config-row-label">
              <div className="icon-bg" style={{ background: "var(--phase-accent-soft)" }}>
                <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="var(--accent-sage)" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round">
                  <polygon points="5 3 19 12 5 21 5 3" />
                </svg>
              </div>
              <div>
                <p className="config-row-text">{l("Ver a apresentação de novo", "See the intro again")}</p>
                <p className="config-row-sub">{l("Um passeio rápido pelos botões principais", "A quick tour of the main buttons")}</p>
              </div>
            </div>
            <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="var(--text-3)" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
              <polyline points="9 18 15 12 9 6" />
            </svg>
          </div>
          <div style={{ height: 1, background: "var(--warm-border)", opacity: 0.65, margin: "2px 0" }} />
          <div
            className="config-row"
            style={{ cursor: "pointer" }}
            onClick={handleRedoOnboarding}
            role="button"
            tabIndex={0}
            onKeyDown={(event) => {
              if (event.key === "Enter" || event.key === " ") {
                event.preventDefault();
                handleRedoOnboarding();
              }
            }}
          >
            <div className="config-row-label">
              <div className="icon-bg" style={{ background: "var(--phase-accent-soft)" }}>
                <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="var(--accent-peach)" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round">
                  <path d="M3 12a9 9 0 1 0 3-6.7" /><path d="M3 4v6h6" />
                </svg>
              </div>
              <div>
                <p className="config-row-text">{l("Refazer minhas respostas iniciais", "Redo my first answers")}</p>
                <p className="config-row-sub">{l("Ajusta seu perfil sem apagar seu histórico", "Adjusts your profile without deleting your history")}</p>
              </div>
            </div>
            <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="var(--text-3)" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
              <polyline points="9 18 15 12 9 6" />
            </svg>
          </div>
          <div style={{ height: 1, background: "var(--warm-border)", opacity: 0.65, margin: "2px 0" }} />
          <a
            className="config-row"
            href="mailto:support@airia.pro?subject=Ajuda%20com%20a%20Airia"
            style={{ textDecoration: "none", color: "inherit" }}
          >
            <span className="config-row-label">
              <span>
                <span className="config-row-text" style={{ display: "block" }}>{l("Falar com a gente", "Talk to us")}</span>
                <span className="config-row-sub" style={{ display: "block" }}>support@airia.pro</span>
              </span>
            </span>
            <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="var(--text-3)" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
              <polyline points="9 18 15 12 9 6" />
            </svg>
          </a>
          <div style={{ height: 1, background: "var(--warm-border)", opacity: 0.65, margin: "2px 0" }} />
          <button
            type="button"
            className="config-row"
            style={{ width: "100%", textAlign: "left", fontFamily: "inherit", cursor: "pointer" }}
            onClick={() => navigate("/terms")}
          >
            <span className="config-row-label">
              <span>
                <span className="config-row-text" style={{ display: "block" }}>{l("Termos de uso", "Terms of use")}</span>
                <span className="config-row-sub" style={{ display: "block" }}>{l("As regras do serviço, sem letra miúda escondida", "The service rules, with no hidden fine print")}</span>
              </span>
            </span>
            <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="var(--text-3)" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
              <polyline points="9 18 15 12 9 6" />
            </svg>
          </button>
        </div>

        {/* Conta */}
        <div className="config-section">
          <p className="config-section-title">{l("Conta", "Account")}</p>
          <div
            className="config-row"
            style={{ cursor: isSigningOut ? "wait" : "pointer", opacity: isSigningOut ? 0.7 : 1 }}
            onClick={handleSignOut}
            role="button"
            tabIndex={0}
            onKeyDown={(event) => {
              if (event.key === "Enter" || event.key === " ") {
                event.preventDefault();
                void handleSignOut();
              }
            }}
          >
            <div className="config-row-label">
              <div className="icon-bg" style={{ background: "var(--phase-accent-soft)" }}>
                <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="var(--accent-peach)" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round">
                  <path d="M9 21H5a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h4" /><polyline points="16 17 21 12 16 7" /><line x1="21" y1="12" x2="9" y2="12" />
                </svg>
              </div>
              <p className="config-row-text">{isSigningOut ? t("config.signingOut") : t("config.signOut")}</p>
            </div>
            <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="var(--text-3)" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
              <polyline points="9 18 15 12 9 6" />
            </svg>
          </div>
        </div>

        {/* Referral */}
        {(state.checkinHistory || []).length >= 7 && (
          <ReferralCard />
        )}
        <ProfessionalPartnerSection />

      </div>
      <PhaseLegendSheet
        open={phaseLegendOpen}
        onClose={() => setPhaseLegendOpen(false)}
        currentPhase={cycleReport.phase === "insufficient_data" ? undefined : cycleReport.phase}
      />
    </div>
  );
}
