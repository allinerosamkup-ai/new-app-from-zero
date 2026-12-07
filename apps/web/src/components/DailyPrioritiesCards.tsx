import { useEffect, useMemo, useState } from 'react';
import { motion } from 'framer-motion';
import { ArrowRight, Check, Clock3, Play, Sparkles, Star, Target } from 'lucide-react';
import { useNavigate } from 'react-router-dom';

import { useAuraStore } from '../features/aura/store';
import type { Goal } from '../features/aura/types';
import { useLocalizedCopy } from '../i18n';
import { api } from '../lib/api';
import { tapHaptic } from '../utils/haptics';
import { useToast } from './Toast';
import { TaskFlowRunModal, type ActiveFocusTask } from './airia/TaskFlowRunModal';

type PriorityItem = {
  objectiveId: string;
  objectiveTitle: string;
  actionId: string;
  actionTitle: string;
  reason: string;
  urgency?: 'low' | 'medium' | 'high';
  importance?: 'low' | 'medium' | 'high';
  scheduledFor?: string | null;
  deadline?: string | null;
};

type DailyReading = {
  status: 'ready' | 'retrying';
  focus: { objectiveId: string; source: 'manual' | 'airia'; reason: string | null } | null;
  priorities: PriorityItem[];
  canWait: PriorityItem[];
};

function localDateKey() {
  const now = new Date();
  const year = now.getFullYear();
  const month = String(now.getMonth() + 1).padStart(2, '0');
  const day = String(now.getDate()).padStart(2, '0');
  return `${year}-${month}-${day}`;
}

export function DailyPrioritiesCards({
  dailyIntention,
  currentMood,
  currentEnergy,
  cyclePhase,
}: {
  dailyIntention?: string;
  currentMood?: number | null;
  currentEnergy?: number | null;
  cyclePhase?: string | null;
} = {}) {
  const l = useLocalizedCopy();
  const navigate = useNavigate();
  const { showError } = useToast();
  const { state, toggleSubGoal } = useAuraStore();
  const [reading, setReading] = useState<DailyReading | null>(null);
  const [loading, setLoading] = useState(true);
  const [completing, setCompleting] = useState<string | null>(null);
  const [runningItem, setRunningItem] = useState<PriorityItem | null>(null);

  const goalVersionKey = useMemo(
    () => (state.goals ?? []).map((goal: Goal) => `${goal.id}:${goal.pathVersion ?? 1}:${goal.completedPct}`).join('|'),
    [state.goals],
  );

  useEffect(() => {
    let active = true;
    setLoading(true);
    api.get(`/daily-priorities?localDate=${localDateKey()}`)
      .then((value) => { if (active) setReading(value as DailyReading); })
      .catch(() => { if (active) setReading(null); })
      .finally(() => { if (active) setLoading(false); });
    return () => { active = false; };
  }, [goalVersionKey]);

  const focusGoal = reading?.focus
    ? (state.goals ?? []).find((goal) => String(goal.id) === reading.focus!.objectiveId)
    : (state.goals ?? []).find((goal) => goal.completedPct < 100) ?? null;
  const focusAction = focusGoal?.subtasks.find((action) => !action.done && action.status !== 'rejected' && action.status !== 'deferred') ?? null;
  const focusMilestones = [...(focusGoal?.milestones ?? [])].sort((left, right) => left.order - right.order);

  async function complete(item: PriorityItem) {
    if (completing) return;
    tapHaptic();
    setCompleting(item.actionId);
    try {
      await toggleSubGoal(item.objectiveId, item.actionId);
    } catch (error) {
      showError(error instanceof Error ? error.message : l('Não foi possível concluir esta ação.', 'Could not complete this action.'));
    } finally {
      setCompleting(null);
    }
  }

  function startFocus(item: PriorityItem) {
    tapHaptic();
    setRunningItem(item);
  }

  const activeFocusTask: ActiveFocusTask | null = runningItem
    ? {
        id: `${runningItem.objectiveId}:${runningItem.actionId}`,
        title: runningItem.actionTitle,
        goalTitle: runningItem.objectiveTitle,
        intention: dailyIntention?.trim() || null,
        humor: currentMood ?? null,
        energia: currentEnergy ?? null,
        cyclePhase: cyclePhase ?? null,
      }
    : null;

  if (!loading && !focusGoal && (state.goals ?? []).length === 0) {
    return (
      <section style={cardStyle} data-tour="start">
        <div style={{ display: 'flex', alignItems: 'center', gap: 8, marginBottom: 8 }}>
          <Target size={17} color="var(--accent-peach-ink)" />
          <h2 style={{ ...titleStyle, margin: 0 }}>{l('Seu primeiro objetivo', 'Your first goal')}</h2>
        </div>
        <motion.button
          type="button"
          whileTap={{ scale: 0.98 }}
          onClick={() => { tapHaptic(); navigate('/goals'); }}
          style={primaryButtonStyle}
        >
          {l('Criar objetivo', 'Create goal')} <ArrowRight size={16} />
        </motion.button>
      </section>
    );
  }

  const focusItem: PriorityItem | null = focusGoal && focusAction
    ? {
        objectiveId: String(focusGoal.id),
        objectiveTitle: focusGoal.title,
        actionId: String(focusAction.id),
        actionTitle: focusAction.title,
        reason: '',
      }
    : null;

  return (
    <>
      <section style={cardStyle} aria-busy={loading}>
        <header style={{ display: 'flex', alignItems: 'center', gap: 8, marginBottom: 8 }}>
          {reading?.focus?.source === 'manual'
            ? <Star size={16} fill="currentColor" color="var(--accent-peach-ink)" />
            : <Sparkles size={16} color="var(--accent-peach-ink)" />}
          <span style={eyebrowStyle}>{l('Em foco agora', 'In focus now')}</span>
          <span style={{ marginLeft: 'auto', fontSize: 11, fontWeight: 700, color: 'var(--text-3)', fontVariantNumeric: 'tabular-nums' }}>
            {focusGoal ? `${Math.round(focusGoal.completedPct)}%` : ''}
          </span>
        </header>

        {focusGoal ? (
          <>
            <h2 style={{ ...titleStyle, fontSize: 17, marginBottom: 8 }}>{focusGoal.title}</h2>
            <div style={progressTrack}>
              <motion.div
                initial={false}
                animate={{ width: `${Math.max(0, Math.min(100, focusGoal.completedPct))}%` }}
                transition={{ duration: 0.45, ease: [0.22, 1, 0.36, 1] }}
                style={progressFill}
              />
            </div>

            <div style={{ marginTop: 12 }}>
              {focusItem ? (
                <div style={focusActionCard}>
                  <div style={{ display: 'flex', alignItems: 'flex-start', gap: 10 }}>
                    <button
                      type="button"
                      aria-label={`${l('Concluir', 'Complete')} ${focusItem.actionTitle}`}
                      onClick={() => void complete(focusItem)}
                      disabled={Boolean(completing)}
                      style={checkButtonStyle}
                    >
                      <Check size={13} />
                    </button>
                    <div style={{ flex: 1, minWidth: 0 }}>
                      <strong style={{ display: 'block', fontSize: 14, lineHeight: 1.35, color: 'var(--text-1)' }}>
                        {focusItem.actionTitle}
                      </strong>
                      {focusAction?.doneWhen && (
                        <small style={{ display: 'block', marginTop: 3, color: 'var(--text-3)', fontSize: 11, lineHeight: 1.35 }}>
                          {focusAction.doneWhen}
                        </small>
                      )}
                    </div>
                  </div>
                  <div style={{ display: 'flex', gap: 8, marginTop: 10 }}>
                    <motion.button
                      type="button"
                      data-tour="start"
                      whileTap={{ scale: 0.96 }}
                      onClick={() => startFocus(focusItem)}
                      disabled={Boolean(completing)}
                      style={startPillButtonStyle}
                    >
                      <Play size={14} fill="currentColor" />
                      <span>{l('Começar', 'Start')}</span>
                    </motion.button>
                    <motion.button
                      type="button"
                      whileTap={{ scale: 0.96 }}
                      onClick={() => void complete(focusItem)}
                      disabled={Boolean(completing)}
                      style={doneGhostButtonStyle}
                    >
                      <Check size={14} />
                      <span>{l('Já fiz', 'Done')}</span>
                    </motion.button>
                  </div>
                </div>
              ) : (
                <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 8 }}>
                  <p style={{ ...copyStyle, marginBottom: 0 }}>{l('Sem ação aberta neste objetivo.', 'No open action here.')}</p>
                  <button
                    type="button"
                    data-tour="start"
                    onClick={() => navigate('/goals')}
                    style={{ ...doneGhostButtonStyle, flex: 'none', padding: '0 14px' }}
                  >
                    {l('Abrir', 'Open')} →
                  </button>
                </div>
              )}
            </div>

            {(focusMilestones.length > 1 || focusGoal.subtasks.length > 1) && (
              <details style={{ marginTop: 10 }}>
                <summary style={{ cursor: 'pointer', color: 'var(--text-3)', fontSize: 11.5, fontWeight: 700, fontVariantNumeric: 'tabular-nums' }}>
                  {l('Passos', 'Steps')} · {focusGoal.subtasks.filter((action) => action.done).length}/{focusGoal.subtasks.length}
                </summary>
                <div style={{ display: 'grid', gap: 6, marginTop: 8 }}>
                  {focusGoal.subtasks.slice(0, 6).map((sub) => (
                    <div
                      key={String(sub.id)}
                      style={{
                        borderLeft: `2px solid ${sub.done ? 'var(--phase-accent-solid)' : sub.id === focusAction?.id ? 'var(--phase-accent)' : 'rgba(17,24,39,.12)'}`,
                        padding: '3px 0 3px 10px',
                        fontSize: 12,
                        color: sub.done ? 'var(--text-3)' : 'var(--text-1)',
                        textDecoration: sub.done ? 'line-through' : 'none',
                      }}
                    >
                      {sub.title}
                    </div>
                  ))}
                </div>
              </details>
            )}
          </>
        ) : (
          <p style={{ ...copyStyle, marginBottom: 0 }}>
            {loading ? l('Carregando foco…', 'Loading focus…') : l('Abra Objetivos para escolher um foco.', 'Open Goals to pick a focus.')}
          </p>
        )}
      </section>

      {(Boolean(reading?.priorities.length) || Boolean(reading?.canWait.length)) && (
        <section style={{ ...cardStyle, marginTop: 12 }} aria-busy={loading}>
          <header style={{ display: 'flex', alignItems: 'center', gap: 8, marginBottom: 2 }}>
            <Clock3 size={15} color="var(--accent-peach-ink)" />
            <h2 style={{ ...titleStyle, margin: 0, fontSize: 14.5 }}>{l('Próximas ações', 'Next actions')}</h2>
          </header>

          {reading?.priorities.length ? (
            <PriorityGroup
              title={l('Hoje', 'Today')}
              items={reading.priorities}
              completing={completing}
              onComplete={complete}
              onStart={startFocus}
              startLabel={l('Começar', 'Start')}
            />
          ) : null}

          {Boolean(reading?.canWait.length) && (
            <PriorityGroup
              title={l('Pode esperar', 'Can wait')}
              items={reading!.canWait}
              completing={completing}
              onComplete={complete}
              onStart={startFocus}
              startLabel={l('Começar', 'Start')}
              muted
            />
          )}
          <button type="button" onClick={() => { tapHaptic(); navigate('/goals'); }} style={quietButtonStyle}>
            {l('Ver todos os objetivos', 'View all goals')}
          </button>
        </section>
      )}

      <TaskFlowRunModal
        task={activeFocusTask}
        onClose={() => setRunningItem(null)}
        onComplete={async () => {
          if (runningItem) {
            await complete(runningItem);
          }
        }}
      />
    </>
  );
}

function PriorityGroup({ title, items, completing, onComplete, onStart, startLabel, muted = false }: {
  title: string;
  items: PriorityItem[];
  completing: string | null;
  onComplete: (item: PriorityItem) => Promise<void>;
  onStart: (item: PriorityItem) => void;
  startLabel: string;
  muted?: boolean;
}) {
  return (
    <div style={{ marginTop: 12 }}>
      <p style={{ ...eyebrowStyle, margin: '0 0 7px' }}>{title}</p>
      <div style={{ display: 'grid', gap: 8 }}>
        {items.map((item) => (
          <div
            key={`${item.objectiveId}:${item.actionId}`}
            style={{
              padding: '10px 12px',
              borderRadius: 14,
              border: '1px solid rgba(17,24,39,.06)',
              background: muted ? 'rgba(255,255,255,.42)' : 'rgba(255,255,255,.8)',
              opacity: muted ? 0.78 : 1,
            }}
          >
            <div style={{ display: 'flex', alignItems: 'center', gap: 9 }}>
              {!muted && (
                <button
                  type="button"
                  aria-label={`Concluir ${item.actionTitle}`}
                  disabled={Boolean(completing)}
                  onClick={() => void onComplete(item)}
                  style={checkButtonStyle}
                >
                  <Check size={13} />
                </button>
              )}
              <span style={{ flex: 1, minWidth: 0 }}>
                <strong style={{ display: 'block', color: 'var(--text-1)', fontSize: 13, lineHeight: 1.35 }}>
                  {item.actionTitle}
                </strong>
                <span style={{ display: 'block', marginTop: 2, color: 'var(--text-3)', fontSize: 10.5 }}>
                  {item.objectiveTitle}
                </span>
              </span>
              {!muted && (
                <motion.button
                  type="button"
                  whileTap={{ scale: 0.93 }}
                  onClick={() => onStart(item)}
                  disabled={Boolean(completing)}
                  style={{
                    minHeight: 34,
                    padding: '0 11px',
                    borderRadius: 999,
                    background: 'var(--phase-accent-soft)',
                    color: 'var(--phase-accent-text)',
                    border: '1px solid var(--phase-border)',
                    fontSize: 11.5,
                    fontWeight: 800,
                    cursor: 'pointer',
                    display: 'inline-flex',
                    alignItems: 'center',
                    gap: 4,
                    flexShrink: 0,
                  }}
                >
                  <Play size={11} fill="currentColor" />
                  <span>{startLabel}</span>
                </motion.button>
              )}
            </div>
          </div>
        ))}
      </div>
    </div>
  );
}

const cardStyle = { padding: '15px 16px 16px', borderRadius: 22, background: 'var(--airia-surface)', border: '1px solid var(--airia-border)', boxShadow: '0 10px 26px color-mix(in srgb, var(--phase-accent) 12%, transparent)', transition: 'background 360ms ease, border-color 360ms ease' } as const;
const titleStyle = { margin: '0 0 7px', fontSize: 16, fontWeight: 800, lineHeight: 1.3, color: 'var(--text-1)' } as const;
const copyStyle = { margin: '0 0 12px', fontSize: 13, lineHeight: 1.45, color: 'var(--text-2)' } as const;
const eyebrowStyle = { fontSize: 10, fontWeight: 800, letterSpacing: '.1em', textTransform: 'uppercase', color: 'var(--phase-accent-text)' } as const;
const progressTrack = { height: 6, borderRadius: 999, background: 'color-mix(in srgb, var(--phase-accent) 18%, transparent)', overflow: 'hidden' } as const;
const progressFill = { height: '100%', borderRadius: 999, background: 'var(--phase-accent-solid)', transition: 'width 320ms ease, background 320ms ease' } as const;
const focusActionCard = { borderRadius: 16, background: 'var(--phase-accent-soft)', border: '1px solid var(--phase-border)', padding: '12px', transition: 'background 320ms ease, border-color 320ms ease' } as const;
const startPillButtonStyle = { flex: 1.35, minHeight: 42, border: 0, borderRadius: 999, background: 'var(--phase-accent-solid)', color: '#FFFFFF', fontSize: 13.5, fontWeight: 800, cursor: 'pointer', display: 'inline-flex', alignItems: 'center', justifyContent: 'center', gap: 6, boxShadow: '0 8px 18px var(--phase-aura-glow)', transition: 'background 320ms ease, box-shadow 320ms ease' } as const;
const doneGhostButtonStyle = { flex: 1, minHeight: 42, border: '1px solid var(--phase-border)', borderRadius: 999, background: 'var(--airia-surface-strong)', color: 'var(--phase-accent-text)', fontSize: 13, fontWeight: 700, cursor: 'pointer', display: 'inline-flex', alignItems: 'center', justifyContent: 'center', gap: 5 } as const;
const primaryButtonStyle = { width: '100%', minHeight: 46, border: 0, borderRadius: 999, background: 'var(--phase-accent-solid)', color: '#FFFFFF', display: 'flex', alignItems: 'center', justifyContent: 'center', gap: 8, fontSize: 14, fontWeight: 800, cursor: 'pointer', boxShadow: '0 10px 22px var(--phase-aura-glow)', transition: 'background 320ms ease, box-shadow 320ms ease' } as const;
const quietButtonStyle = { width: '100%', minHeight: 40, marginTop: 12, borderRadius: 999, border: '1px solid var(--airia-border)', background: 'transparent', color: 'var(--text-2)', fontSize: 12, fontWeight: 700, cursor: 'pointer' } as const;
const checkButtonStyle = { width: 26, height: 26, flexShrink: 0, borderRadius: 9, border: '1.5px solid var(--phase-accent-solid)', background: 'var(--airia-surface-strong)', color: 'var(--phase-accent-text)', display: 'grid', placeItems: 'center', cursor: 'pointer' } as const;
