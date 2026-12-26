import { describe, expect, it } from "vitest";
import { PHASE_CONFIG } from "./mood-cycle-engine";
import {
  MOOD_PHASE_THEME,
  getMoodPhaseTheme,
  resolveLiveVisualPhase,
  resolvePhaseFromMoodEnergy,
  toMoodPhaseCssVars,
} from "./mood-phase-theme";

function luminance(hex: string) {
  const coefficients = [0.2126, 0.7152, 0.0722];
  const channels = hex.slice(1).match(/.{2}/g)?.map((value) => Number.parseInt(value, 16) / 255) ?? [];

  return channels.reduce((sum, channel, index) => {
    const linear = channel <= 0.03928 ? channel / 12.92 : ((channel + 0.055) / 1.055) ** 2.4;
    return sum + linear * coefficients[index];
  }, 0);
}

function contrast(first: string, second: string) {
  const [lighter, darker] = [luminance(first), luminance(second)].sort((a, b) => b - a);
  return (lighter + 0.05) / (darker + 0.05);
}

describe("mood phase theme", () => {
  it("assigns an exclusive accent family to every real phase", () => {
    const realPhases = ["elevated", "flowing", "stable", "falling", "low", "depleted", "recovering", "mixed"] as const;
    const accents = realPhases.map((phase) => MOOD_PHASE_THEME[phase].accent);

    expect(new Set(accents).size).toBe(realPhases.length);
    expect(MOOD_PHASE_THEME.stable.accent).toBe("#88B696");
    // Sem terracota/âmbar: flowing sálvia, falling creme/rosa suave.
    expect(MOOD_PHASE_THEME.flowing.accent).toBe("#7BA889");
    expect(MOOD_PHASE_THEME.falling.accent).toBe("#D9A08F");
    Object.values(MOOD_PHASE_THEME).forEach((theme) => {
      expect(theme.accentSolid).toBe("#3D674D");
      expect([theme.accent, theme.accentSolid]).not.toContain("#D98274");
      expect([theme.accent, theme.accentSolid]).not.toContain("#A8493A");
    });
  });

  it("uses the neutral calibration theme when no phase is available", () => {
    expect(getMoodPhaseTheme(null)).toBe(MOOD_PHASE_THEME.insufficient_data);
    expect(getMoodPhaseTheme(undefined)).toBe(MOOD_PHASE_THEME.insufficient_data);
  });

  it("exports all shell tokens required by the phase theme", () => {
    const vars = toMoodPhaseCssVars(MOOD_PHASE_THEME.mixed);

    expect(vars).toMatchObject({
      "--phase-bg": "#FDF2F0",
      "--phase-accent": "#D98C7A",
      "--phase-accent-ink": "#38231E",
      "--phase-accent-solid": "#3D674D",
      "--phase-focus-ring": "#46634F",
    });
  });

  it("keeps action text, white-on-solid CTA, readable label text, and focus ring accessible across every phase", () => {
    Object.values(MOOD_PHASE_THEME).forEach((theme) => {
      expect(contrast(theme.accent, theme.accentInk)).toBeGreaterThanOrEqual(4.5);
      expect(contrast(theme.accentSolid, "#FFFFFF")).toBeGreaterThanOrEqual(4.5);
      expect(contrast(theme.accentText, theme.background)).toBeGreaterThanOrEqual(4.5);
      expect(contrast(theme.focusRing, theme.background)).toBeGreaterThanOrEqual(3);
    });
  });

  it("shares its accent source with the mood-cycle metadata", () => {
    Object.entries(MOOD_PHASE_THEME).forEach(([phase, theme]) => {
      expect(PHASE_CONFIG[phase as keyof typeof PHASE_CONFIG].color).toBe(theme.accent);
    });
  });

  it("maps every single emotional state to its own phase immediately", () => {
    expect(resolvePhaseFromMoodEnergy(9, 9)).toBe("elevated");
    expect(resolvePhaseFromMoodEnergy(8, 7)).toBe("flowing");
    expect(resolvePhaseFromMoodEnergy(6, 6)).toBe("stable");
    expect(resolvePhaseFromMoodEnergy(5, 5)).toBe("falling");
    expect(resolvePhaseFromMoodEnergy(4, 4)).toBe("low");
    expect(resolvePhaseFromMoodEnergy(2, 3)).toBe("depleted");
    expect(resolvePhaseFromMoodEnergy(6, 6, { previousComposite: 3.5 })).toBe("recovering");
    expect(resolvePhaseFromMoodEnergy(6, 6, { previousComposite: 8.2 })).toBe("falling");
    expect(resolvePhaseFromMoodEnergy(8, 3)).toBe("mixed");
    expect(resolvePhaseFromMoodEnergy(6, 6, { dayType: "mixed" })).toBe("mixed");
  });

  it("reacts on the very first check-in and always uses the newest entry regardless of sort order", () => {
    expect(resolveLiveVisualPhase([])).toBe("insufficient_data");
    expect(resolveLiveVisualPhase([{ date: "2026-12-07", humor: 8, energia: 8 }])).toBe("flowing");

    const older = { date: "2026-12-06", recordedAt: "2026-12-06T09:00:00Z", humor: 3, energia: 3 };
    const newer = { date: "2026-12-07", recordedAt: "2026-12-07T09:00:00Z", humor: 6, energia: 6 };
    expect(resolveLiveVisualPhase([older, newer])).toBe("recovering");
    expect(resolveLiveVisualPhase([newer, older])).toBe("recovering");
  });
});
