import { useState } from "react";
import { useNavigate } from "react-router-dom";
import { AnimatePresence, motion } from "framer-motion";
import {
  ArrowRight,
  BookOpen,
  Check,
  Compass,
  HeartPulse,
  Pencil,
  Plus,
  Sparkles,
  X,
} from "lucide-react";
import { api } from "../../lib/api";
import { useAuraStore } from "../../features/aura/store";
import { useToast } from "../Toast";
import { useLocalizedCopy } from "../../i18n";
import type {
  AuraSuggestedAction,
  DetectedObjectiveSuggestion,
} from "../../lib/airia-interlink";
import { getLocalDateKey } from "../../utils/day-context";
import { successHaptic, tapHaptic } from "../../utils/haptics";

function createLocalId(prefix: string): string {
  return `${prefix}-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`;
}

async function saveObjectiveQuick(params: {
  title: string;
  firstStep?: string | null;
  noteContent?: string | null;
  noteSource?: "journal" | "ai";
}): Promise<string | null> {
  const cleanTitle = params.title.trim();
  if (cleanTitle.length < 2) return null;

  const subgoals =
    params.firstStep && params.firstStep.trim().length >= 2
      ? [
          {
            id: createLocalId("step"),
            title: params.firstStep.trim(),
            done: false,
            order: 0,
            effortSize: "small",
            aiGenerated: true,
          },
        ]
      : [];

  const notes =
    params.noteContent && params.noteContent.trim().length > 0
      ? [
          {
            id: createLocalId("note"),
            content: params.noteContent.trim().slice(0, 2000),
            createdAt: new Date().toISOString(),
            source: params.noteSource ?? "journal",
          },
        ]
      : [];

  const response = (await api.post("/objectives", {
    title: cleanTitle,
    subgoals,
    notes,
  })) as { id?: string; objective?: { id?: string } } | null;

  const createdId = response?.id ?? response?.objective?.id ?? null;
  return createdId ? String(createdId) : "saved";
}

type EditableTitleRowProps = {
  value: string;
  onChange: (next: string) => void;
  editing: boolean;
  setEditing: (next: boolean) => void;
  editLabel: string;
};

function EditableTitleRow({
  value,
  onChange,
  editing,
  setEditing,
  editLabel,
}: EditableTitleRowProps) {
  if (editing) {
    return (
      <input
        type="text"
        value={value}
        maxLength={240}
        autoFocus
        onChange={(e) => onChange(e.target.value)}
        onBlur={() => setEditing(false)}
        onKeyDown={(e) => {
          if (e.key === "Enter" || e.key === "Escape") {
            e.preventDefault();
            setEditing(false);
          }
        }}
        className="qcc-input"
      />
    );
  }

  return (
    <div className="qcc-title-row">
      <p className="qcc-title">{value}</p>
      <button
        type="button"
        onClick={() => {
          tapHaptic();
          setEditing(true);
        }}
        title={editLabel}
        aria-label={editLabel}
        className="qcc-icon-btn"
      >
        <Pencil size={12} aria-hidden="true" />
      </button>
    </div>
  );
}

export function JournalObjectiveCards({
  items,
  onDismiss,
}: {
  items: DetectedObjectiveSuggestion[];
  onDismiss: (id: string) => void;
}) {
  const l = useLocalizedCopy();
  const navigate = useNavigate();
  const { refreshObjectives } = useAuraStore();
  const { showSuccess, showError } = useToast();

  const [draftTitles, setDraftTitles] = useState<Record<string, string>>({});
  const [editingId, setEditingId] = useState<string | null>(null);
  const [savingId, setSavingId] = useState<string | null>(null);
  const [savedGoalIds, setSavedGoalIds] = useState<Record<string, string>>({});

  if (!items.length) return null;

  const getTitle = (item: DetectedObjectiveSuggestion) =>
    (draftTitles[item.id] ?? item.title).trim();

  const handleBreakdown = (item: DetectedObjectiveSuggestion) => {
    const title = getTitle(item) || item.title;
    tapHaptic();
    onDismiss(item.id);
    navigate("/goals", {
      state: {
        autoBreakdownTitle: title,
        autoBreakdownNote: item.sourceQuote ?? item.reason ?? undefined,
      },
    });
  };

  const handleSaveOnly = async (item: DetectedObjectiveSuggestion) => {
    const title = getTitle(item) || item.title;
    if (title.length < 2 || savingId === item.id) return;
    tapHaptic();
    setSavingId(item.id);
    try {
      const createdId = await saveObjectiveQuick({
        title,
        firstStep: item.firstStep,
        noteContent: item.sourceQuote ?? null,
        noteSource: "journal",
      });
      await refreshObjectives();
      if (createdId) {
        setSavedGoalIds((prev) => ({ ...prev, [item.id]: createdId }));
      }
      successHaptic();
      showSuccess(l("Enviado para Objetivos.", "Sent to Objectives."));
    } catch (err) {
      showError(
        err instanceof Error
          ? err.message
          : l("Não foi possível salvar agora.", "Could not save right now."),
      );
    } finally {
      setSavingId(null);
    }
  };

  return (
    <div className="qcc-list" aria-label={l("Enviar para Objetivos", "Send to Objectives")}>
      <AnimatePresence initial={false}>
        {items.map((item) => {
          const currentTitle = draftTitles[item.id] ?? item.title;
          const savedId = savedGoalIds[item.id];
          const isSaving = savingId === item.id;
          const kindLabel =
            item.kind === "everyday"
              ? l("Tarefa rápida · enviar para Objetivos?", "Quick task · send to Objectives?")
              : l("Objetivo · enviar para Objetivos?", "Objective · send to Objectives?");

          return (
            <motion.div
              key={item.id}
              layout
              initial={{ opacity: 0, y: 8, scale: 0.98 }}
              animate={{ opacity: 1, y: 0, scale: 1 }}
              exit={{ opacity: 0, y: -6, scale: 0.97 }}
              transition={{ duration: 0.2, ease: [0.22, 1, 0.36, 1] }}
              className="qcc-card"
            >
              <div className="qcc-head">
                <span className="qcc-kicker">
                  <Compass size={13} aria-hidden="true" />
                  <span>{kindLabel}</span>
                </span>
                <button
                  type="button"
                  onClick={() => {
                    tapHaptic();
                    onDismiss(item.id);
                  }}
                  aria-label={l("Ignorar sugestão", "Dismiss suggestion")}
                  className="qcc-icon-btn"
                >
                  <X size={13} aria-hidden="true" />
                </button>
              </div>

              {savedId ? (
                <div className="qcc-done-row">
                  <span className="qcc-done-label">
                    <Check size={13} aria-hidden="true" />
                    <span>{l("Enviado ✓", "Sent ✓")} · {currentTitle}</span>
                  </span>
                  <button
                    type="button"
                    onClick={() => {
                      tapHaptic();
                      navigate("/goals", {
                        state: savedId !== "saved" ? { openGoalId: savedId } : undefined,
                      });
                    }}
                    className="qcc-btn qcc-btn--soft"
                  >
                    <span>{l("Abrir", "Open")}</span>
                    <ArrowRight size={12} aria-hidden="true" />
                  </button>
                </div>
              ) : (
                <>
                  <EditableTitleRow
                    value={currentTitle}
                    onChange={(next) =>
                      setDraftTitles((prev) => ({ ...prev, [item.id]: next }))
                    }
                    editing={editingId === item.id}
                    setEditing={(next) => setEditingId(next ? item.id : null)}
                    editLabel={l("Editar título", "Edit title")}
                  />

                  {item.firstStep && (
                    <p className="qcc-sub">
                      {l("Primeiro passo:", "First step:")} {item.firstStep}
                    </p>
                  )}

                  <div className="qcc-actions">
                    <button
                      type="button"
                      disabled={isSaving || getTitle(item).length < 2}
                      onClick={() => handleBreakdown(item)}
                      className="qcc-btn qcc-btn--primary"
                    >
                      <Sparkles size={12} aria-hidden="true" />
                      <span>{l("Destravar com IA", "Unblock with AI")}</span>
                    </button>
                    <button
                      type="button"
                      disabled={isSaving || getTitle(item).length < 2}
                      onClick={() => void handleSaveOnly(item)}
                      className="qcc-btn qcc-btn--outline"
                    >
                      <Plus size={12} aria-hidden="true" />
                      <span>{isSaving ? l("Salvando…", "Saving…") : l("Só salvar", "Just save")}</span>
                    </button>
                    <button
                      type="button"
                      disabled={isSaving}
                      onClick={() => {
                        tapHaptic();
                        onDismiss(item.id);
                      }}
                      className="qcc-btn qcc-btn--ghost"
                    >
                      {l("Ignorar", "Dismiss")}
                    </button>
                  </div>
                </>
              )}
            </motion.div>
          );
        })}
      </AnimatePresence>
    </div>
  );
}

export function AuraSuggestedActionCards({
  actions,
  onDismiss,
}: {
  actions: AuraSuggestedAction[];
  onDismiss: (id: string) => void;
}) {
  const l = useLocalizedCopy();
  const navigate = useNavigate();
  const { refreshObjectives } = useAuraStore();
  const { showSuccess, showError } = useToast();

  const [draftTitles, setDraftTitles] = useState<Record<string, string>>({});
  const [editingId, setEditingId] = useState<string | null>(null);
  const [busyId, setBusyId] = useState<string | null>(null);
  const [doneState, setDoneState] = useState<Record<string, { label: string; openGoalId?: string }>>({});

  if (!actions.length) return null;

  const handleSaveObjective = async (
    action: Extract<AuraSuggestedAction, { type: "create_objective" }>,
  ) => {
    const title = (draftTitles[action.id] ?? action.title).trim();
    if (title.length < 2 || busyId === action.id) return;
    tapHaptic();
    setBusyId(action.id);
    try {
      const createdId = await saveObjectiveQuick({
        title,
        firstStep: action.firstStep,
        noteContent: action.reason ?? null,
        noteSource: "ai",
      });
      await refreshObjectives();
      setDoneState((prev) => ({
        ...prev,
        [action.id]: {
          label: l("Enviado ✓", "Sent ✓"),
          openGoalId: createdId && createdId !== "saved" ? createdId : undefined,
        },
      }));
      successHaptic();
      showSuccess(l("Salvo em Objetivos.", "Saved to Objectives."));
    } catch (err) {
      showError(
        err instanceof Error
          ? err.message
          : l("Não foi possível salvar agora.", "Could not save right now."),
      );
    } finally {
      setBusyId(null);
    }
  };

  const handleSaveJournal = async (
    action: Extract<AuraSuggestedAction, { type: "save_journal" }>,
  ) => {
    if (busyId === action.id) return;
    tapHaptic();
    setBusyId(action.id);
    try {
      await api.post("/journal/external-message", {
        message: action.content,
        referenceDate: getLocalDateKey(),
        sourceLabel: "Da Aura",
      });
      setDoneState((prev) => ({
        ...prev,
        [action.id]: { label: l("Guardado no Diário ✓", "Saved to Journal ✓") },
      }));
      successHaptic();
      showSuccess(l("Guardado no Diário.", "Saved to Journal."));
    } catch (err) {
      showError(
        err instanceof Error
          ? err.message
          : l("Não foi possível guardar no Diário.", "Could not save to Journal."),
      );
    } finally {
      setBusyId(null);
    }
  };

  return (
    <div
      className="qcc-list qcc-list--indented"
      aria-label={l("Ações sugeridas", "Suggested actions")}
    >
      <AnimatePresence initial={false}>
        {actions.map((action) => {
          const isBusy = busyId === action.id;
          const completed = doneState[action.id];

          return (
            <motion.div
              key={action.id}
              layout
              initial={{ opacity: 0, y: 8, scale: 0.98 }}
              animate={{ opacity: 1, y: 0, scale: 1 }}
              exit={{ opacity: 0, y: -6, scale: 0.97 }}
              transition={{ duration: 0.2, ease: [0.22, 1, 0.36, 1] }}
              className="qcc-card"
            >
              {action.type === "create_objective" && (
                <>
                  <div className="qcc-head">
                    <span className="qcc-kicker">
                      <Compass size={13} aria-hidden="true" />
                      <span>
                        {action.kind === "everyday"
                          ? l("Tarefa rápida · Objetivos", "Quick task · Objectives")
                          : l("Novo objetivo · Objetivos", "New objective · Objectives")}
                      </span>
                    </span>
                    <button
                      type="button"
                      onClick={() => {
                        tapHaptic();
                        onDismiss(action.id);
                      }}
                      aria-label={l("Ignorar", "Dismiss")}
                      className="qcc-icon-btn"
                    >
                      <X size={13} aria-hidden="true" />
                    </button>
                  </div>

                  {completed ? (
                    <div className="qcc-done-row">
                      <span className="qcc-done-label">
                        <Check size={13} aria-hidden="true" />
                        <span>{completed.label} · {draftTitles[action.id] ?? action.title}</span>
                      </span>
                      <button
                        type="button"
                        onClick={() => {
                          tapHaptic();
                          navigate("/goals", {
                            state: completed.openGoalId ? { openGoalId: completed.openGoalId } : undefined,
                          });
                        }}
                        className="qcc-btn qcc-btn--soft"
                      >
                        <span>{l("Abrir", "Open")}</span>
                        <ArrowRight size={12} aria-hidden="true" />
                      </button>
                    </div>
                  ) : (
                    <>
                      <EditableTitleRow
                        value={draftTitles[action.id] ?? action.title}
                        onChange={(next) =>
                          setDraftTitles((prev) => ({ ...prev, [action.id]: next }))
                        }
                        editing={editingId === action.id}
                        setEditing={(next) => setEditingId(next ? action.id : null)}
                        editLabel={l("Editar título", "Edit title")}
                      />
                      {action.firstStep && (
                        <p className="qcc-sub">
                          {l("Primeiro passo:", "First step:")} {action.firstStep}
                        </p>
                      )}
                      <div className="qcc-actions">
                        <button
                          type="button"
                          disabled={isBusy || (draftTitles[action.id] ?? action.title).trim().length < 2}
                          onClick={() => {
                            const title = (draftTitles[action.id] ?? action.title).trim();
                            tapHaptic();
                            onDismiss(action.id);
                            navigate("/goals", {
                              state: {
                                autoBreakdownTitle: title,
                                autoBreakdownNote: action.reason ?? undefined,
                              },
                            });
                          }}
                          className="qcc-btn qcc-btn--primary"
                        >
                          <Sparkles size={12} aria-hidden="true" />
                          <span>{l("Destravar com IA", "Unblock with AI")}</span>
                        </button>
                        <button
                          type="button"
                          disabled={isBusy || (draftTitles[action.id] ?? action.title).trim().length < 2}
                          onClick={() => void handleSaveObjective(action)}
                          className="qcc-btn qcc-btn--outline"
                        >
                          <Plus size={12} aria-hidden="true" />
                          <span>{isBusy ? l("Salvando…", "Saving…") : l("Só salvar", "Just save")}</span>
                        </button>
                        <button
                          type="button"
                          disabled={isBusy}
                          onClick={() => {
                            tapHaptic();
                            onDismiss(action.id);
                          }}
                          className="qcc-btn qcc-btn--ghost"
                        >
                          {l("Ignorar", "Dismiss")}
                        </button>
                      </div>
                    </>
                  )}
                </>
              )}

              {action.type === "focus_step" && (
                <>
                  <div className="qcc-head">
                    <span className="qcc-kicker">
                      <Compass size={13} aria-hidden="true" />
                      <span>{action.objectiveTitle}</span>
                    </span>
                    <button
                      type="button"
                      onClick={() => {
                        tapHaptic();
                        onDismiss(action.id);
                      }}
                      aria-label={l("Ignorar", "Dismiss")}
                      className="qcc-icon-btn"
                    >
                      <X size={13} aria-hidden="true" />
                    </button>
                  </div>
                  <p className="qcc-title">{action.title}</p>
                  {action.reason && <p className="qcc-sub">{action.reason}</p>}
                  <div className="qcc-actions">
                    <button
                      type="button"
                      onClick={() => {
                        tapHaptic();
                        navigate("/goals", {
                          state: {
                            openGoalId: action.objectiveId,
                            actionId: action.actionId,
                          },
                        });
                      }}
                      className="qcc-btn qcc-btn--primary"
                    >
                      <span>{l("Abrir passo", "Open step")}</span>
                      <ArrowRight size={12} aria-hidden="true" />
                    </button>
                    <button
                      type="button"
                      onClick={() => {
                        tapHaptic();
                        onDismiss(action.id);
                      }}
                      className="qcc-btn qcc-btn--ghost"
                    >
                      {l("Ignorar", "Dismiss")}
                    </button>
                  </div>
                </>
              )}

              {action.type === "save_journal" && (
                <>
                  <div className="qcc-head">
                    <span className="qcc-kicker qcc-kicker--muted">
                      <BookOpen size={13} style={{ color: "var(--phase-accent-text)" }} aria-hidden="true" />
                      <span>{action.title || l("Guardar no Diário", "Save to Journal")}</span>
                    </span>
                    <button
                      type="button"
                      onClick={() => {
                        tapHaptic();
                        onDismiss(action.id);
                      }}
                      aria-label={l("Ignorar", "Dismiss")}
                      className="qcc-icon-btn"
                    >
                      <X size={13} aria-hidden="true" />
                    </button>
                  </div>

                  {completed ? (
                    <div className="qcc-done-row">
                      <span className="qcc-done-label">
                        <Check size={13} aria-hidden="true" />
                        <span>{completed.label}</span>
                      </span>
                      <button
                        type="button"
                        onClick={() => {
                          tapHaptic();
                          navigate("/journal");
                        }}
                        className="qcc-btn qcc-btn--outline"
                      >
                        <span>{l("Abrir Diário", "Open Journal")}</span>
                        <ArrowRight size={12} aria-hidden="true" />
                      </button>
                    </div>
                  ) : (
                    <>
                      <p className="qcc-quote">“{action.content}”</p>
                      <div className="qcc-actions">
                        <button
                          type="button"
                          disabled={isBusy}
                          onClick={() => void handleSaveJournal(action)}
                          className="qcc-btn qcc-btn--soft"
                        >
                          <BookOpen size={12} aria-hidden="true" />
                          <span>
                            {isBusy
                              ? l("Guardando…", "Saving…")
                              : l("Guardar no Diário", "Save to Journal")}
                          </span>
                        </button>
                        <button
                          type="button"
                          disabled={isBusy}
                          onClick={() => {
                            tapHaptic();
                            onDismiss(action.id);
                          }}
                          className="qcc-btn qcc-btn--ghost"
                        >
                          {l("Ignorar", "Dismiss")}
                        </button>
                      </div>
                    </>
                  )}
                </>
              )}

              {action.type === "open_checkin" && (
                <>
                  <div className="qcc-head">
                    <span className="qcc-kicker">
                      <HeartPulse size={13} aria-hidden="true" />
                      <span>{l("Check-in", "Check-in")}</span>
                    </span>
                    <button
                      type="button"
                      onClick={() => {
                        tapHaptic();
                        onDismiss(action.id);
                      }}
                      aria-label={l("Ignorar", "Dismiss")}
                      className="qcc-icon-btn"
                    >
                      <X size={13} aria-hidden="true" />
                    </button>
                  </div>
                  <p className="qcc-title">{action.title}</p>
                  {action.reason && <p className="qcc-sub">{action.reason}</p>}
                  <div className="qcc-actions">
                    <button
                      type="button"
                      onClick={() => {
                        tapHaptic();
                        navigate("/checkin");
                      }}
                      className="qcc-btn qcc-btn--primary"
                    >
                      <span>{l("Fazer check-in", "Do check-in")}</span>
                      <ArrowRight size={12} aria-hidden="true" />
                    </button>
                    <button
                      type="button"
                      onClick={() => {
                        tapHaptic();
                        onDismiss(action.id);
                      }}
                      className="qcc-btn qcc-btn--ghost"
                    >
                      {l("Ignorar", "Dismiss")}
                    </button>
                  </div>
                </>
              )}
            </motion.div>
          );
        })}
      </AnimatePresence>
    </div>
  );
}
