import { useEffect, useState } from "react";
import { AiriaMascot } from "./AiriaMascot";
import "./ai-loading.css";

export const AI_LOADING_PHRASES_PT = [
  "Lendo seu momento…",
  "Cruzando humor e energia…",
  "Olhando seus padrões…",
  "Preparando sua direção…",
] as const;

export const AI_LOADING_PHRASES_EN = [
  "Reading your moment…",
  "Crossing mood and energy…",
  "Looking at your patterns…",
  "Preparing your direction…",
] as const;

export function AiLoading({
  english = false,
  compact = false,
  label,
}: {
  english?: boolean;
  compact?: boolean;
  label?: string;
}) {
  const phrases = english ? AI_LOADING_PHRASES_EN : AI_LOADING_PHRASES_PT;
  const [index, setIndex] = useState(0);

  useEffect(() => {
    const timer = setInterval(() => setIndex((i) => (i + 1) % phrases.length), 2200);
    return () => clearInterval(timer);
  }, [phrases.length]);

  return (
    <div
      className={`ai-loading${compact ? " ai-loading--compact" : ""}`}
      role="status"
      aria-busy="true"
      aria-live="polite"
      aria-label={label ?? phrases[index]}
    >
      <span className="ai-loading__halo" aria-hidden="true">
        <AiriaMascot motion="understand" size={compact ? 44 : 72} decorative />
      </span>
      <span key={index} className="ai-loading__phrase">
        {label ?? phrases[index]}
      </span>
      <span className="ai-loading__dots" aria-hidden="true">
        <i /><i /><i />
      </span>
    </div>
  );
}
