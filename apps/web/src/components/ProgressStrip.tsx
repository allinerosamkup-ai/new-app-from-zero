import { useEffect, useState } from "react";
import { api } from "../lib/api";
import { useLocalizedCopy } from "../i18n";
import { PROGRESS_UPDATED_EVENT } from "../features/aura/store";

/**
 * Faixa de progresso da Home.
 *
 * Mostra nível, XP e sequência — e nada mais. Não existe barra de meta diária,
 * não existe aviso de sequência em risco, não existe comparação com ontem.
 * O que aparece aqui é o que já aconteceu; o que não aconteceu fica em silêncio.
 */

type StreakShape = { current: number; best: number; protectedDays: number; isProtectedToday: boolean };

type Progress = {
  xp: number;
  level: number;
  xpIntoLevel: number;
  xpForNextLevel: number;
  streak: StreakShape;
  streakMessage: string | null;
  /** Opcional: resposta de servidor antigo não traz, e a faixa segue funcionando. */
  counters?: {
    actionsCompleted: number;
    goalsCompleted: number;
    actionStreak: StreakShape;
  };
};

export function ProgressStrip() {
  const l = useLocalizedCopy();
  const [progress, setProgress] = useState<Progress | null>(null);

  useEffect(() => {
    let active = true;
    const load = () => {
      api.get("/progress")
        .then((value) => { if (active) setProgress(value as Progress); })
        .catch(() => { /* progresso é enfeite: falhar aqui não pode atrapalhar a Home */ });
    };
    load();
    // Concluir uma ação atualiza os números na hora, sem esperar recarregar a
    // tela — senão a recompensa aparece e o contador continua no valor velho.
    window.addEventListener(PROGRESS_UPDATED_EVENT, load);
    return () => {
      active = false;
      window.removeEventListener(PROGRESS_UPDATED_EVENT, load);
    };
  }, []);

  if (!progress) return null;

  const percent = Math.min(100, Math.round((progress.xpIntoLevel / progress.xpForNextLevel) * 100));
  const { streak, counters } = progress;

  const hasCounters = Boolean(
    (counters && (counters.actionsCompleted > 0 || counters.goalsCompleted > 0))
    || streak.current > 0
    || streak.isProtectedToday,
  );

  return (
    <div
      style={{
        background: "#ffffff",
        border: "1px solid #e7e1df",
        borderRadius: 24,
        padding: "18px 20px",
        boxSizing: "border-box",
        width: "100%",
        fontFamily: "'Plus Jakarta Sans', sans-serif",
      }}
    >
      <div style={{ display: "flex", alignItems: "center", flexWrap: "wrap", gap: "8px 12px" }}>
        <span style={{ fontSize: 16, lineHeight: 1.3, fontWeight: 800, color: "#1d1b1a", whiteSpace: "nowrap" }}>
          {l(`Nível ${progress.level}`, `Level ${progress.level}`)}
        </span>
        <span
          style={{
            display: "inline-flex",
            alignItems: "baseline",
            gap: 5,
            padding: "6px 12px",
            borderRadius: 999,
            background: "#eff9f1",
            border: "1px solid #d8f0df",
            color: "#254f36",
            fontSize: 12,
            lineHeight: 1.3,
            fontWeight: 800,
            whiteSpace: "nowrap",
            fontVariantNumeric: "tabular-nums",
          }}
        >
          <span>{progress.xpIntoLevel} / {progress.xpForNextLevel}</span>
          <span style={{ fontWeight: 700 }}>XP</span>
        </span>
      </div>

      <div
        role="progressbar"
        aria-valuenow={percent}
        aria-valuemin={0}
        aria-valuemax={100}
        aria-label={l("Progresso do nível", "Level progress")}
        style={{ height: 8, marginTop: 14, borderRadius: 999, background: "#e7e1df", overflow: "hidden" }}
      >
        <div style={{ width: `${percent}%`, height: "100%", borderRadius: 999, background: "#3d674d", transition: "width 420ms cubic-bezier(.16,1,.3,1)" }} />
      </div>

      {/* Contadores só aparecem depois de existirem: zero na tela no primeiro
          dia leria como cobrança, e a regra da casa é celebrar o que aconteceu
          e calar sobre o que não aconteceu. Cada número vive na própria
          pílula, com respiro — nada sobreposto nem colado no nível. */}
      {hasCounters && (
        <div style={{ display: "flex", flexWrap: "wrap", gap: 8, marginTop: 14 }}>
          {counters && counters.actionsCompleted > 0 && (
            <Counter value={counters.actionsCompleted} label={l("ações concluídas", "completed actions")} />
          )}
          {counters && counters.goalsCompleted > 0 && (
            <Counter value={counters.goalsCompleted} label={l("objetivos concluídos", "completed goals")} />
          )}
          {(streak.current > 0 || streak.isProtectedToday) && (
            <span
              style={{
                display: "inline-flex",
                alignItems: "center",
                gap: 7,
                padding: "8px 13px",
                borderRadius: 999,
                background: "#fef8f6",
                border: "1px solid #e7e1df",
                whiteSpace: "nowrap",
              }}
            >
              <span aria-hidden="true" style={{ fontSize: 15, lineHeight: 1, opacity: streak.isProtectedToday ? 0.6 : 1 }}>
                {streak.isProtectedToday ? "🌙" : "🔥"}
              </span>
              <strong style={{ fontSize: 15, lineHeight: 1.2, fontWeight: 800, color: "#1d1b1a", fontVariantNumeric: "tabular-nums" }}>{streak.current}</strong>
              <span style={{ fontSize: 12, lineHeight: 1.3, fontWeight: 700, color: "#57423d" }}>
                {streak.isProtectedToday ? l("sequência guardada", "streak held") : l("dias de sequência", "day streak")}
              </span>
            </span>
          )}
        </div>
      )}
    </div>
  );
}
function Counter({ value, label }: { value: number; label: string }) {
  return (
    <span
      style={{
        display: "inline-flex",
        alignItems: "baseline",
        gap: 7,
        padding: "8px 13px",
        borderRadius: 999,
        background: "#fef8f6",
        border: "1px solid #e7e1df",
        whiteSpace: "nowrap",
      }}
    >
      <strong style={{ fontSize: 15, lineHeight: 1.2, fontWeight: 800, color: "#1d1b1a", fontVariantNumeric: "tabular-nums" }}>
        {value}
      </strong>
      <span style={{ fontSize: 12, lineHeight: 1.3, fontWeight: 700, color: "#57423d" }}>
        {label}
      </span>
    </span>
  );
}
