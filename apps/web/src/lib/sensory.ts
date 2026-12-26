// Botões sensoriais: vibração leve no toque e som opcional (desligado por padrão).
// Respeita movimento reduzido: sem vibração e sem som.
export function installSensoryButtons() {
  if (typeof window === "undefined") return;
  const reduced = window.matchMedia?.("(prefers-reduced-motion: reduce)").matches;
  let audio: AudioContext | null = null;
  window.addEventListener("pointerdown", (event) => {
    const target = (event.target as HTMLElement)?.closest?.("button, a, [role='button']");
    if (!target || (target as HTMLButtonElement).disabled) return;
    if (reduced) return;
    try { navigator.vibrate?.(8); } catch { /* sem vibração */ }
    try {
      if (window.localStorage.getItem("airia.sound") !== "on") return;
      audio ??= new AudioContext();
      const osc = audio.createOscillator();
      const gain = audio.createGain();
      osc.frequency.value = 660;
      gain.gain.setValueAtTime(0.04, audio.currentTime);
      gain.gain.exponentialRampToValueAtTime(0.0001, audio.currentTime + 0.09);
      osc.connect(gain).connect(audio.destination);
      osc.start(); osc.stop(audio.currentTime + 0.1);
    } catch { /* som é opcional */ }
  }, { passive: true });
}
