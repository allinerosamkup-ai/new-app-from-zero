import { readFileSync } from "node:fs";
import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import "../i18n";
import { InstallCTA } from "./InstallCTA";

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

const ANDROID_UA =
  "Mozilla/5.0 (Linux; Android 14; Pixel 8) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/126.0 Mobile Safari/537.36";
const IOS_UA =
  "Mozilla/5.0 (iPhone; CPU iPhone OS 17_0 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/17.0 Mobile/15E148 Safari/604.1";

let container: HTMLDivElement;
let root: Root;

function setUserAgent(ua: string) {
  Object.defineProperty(window.navigator, "userAgent", { value: ua, configurable: true });
}

function setStandalone(standalone: boolean) {
  window.matchMedia = vi.fn().mockImplementation((query: string) => ({
    matches: standalone && query.includes("standalone"),
    media: query,
    addEventListener: vi.fn(),
    removeEventListener: vi.fn(),
    addListener: vi.fn(),
    removeListener: vi.fn(),
    dispatchEvent: vi.fn(),
    onchange: null,
  }));
}

async function render(element: React.ReactNode) {
  await act(async () => {
    root.render(element);
  });
}

function installButton() {
  return container.querySelector<HTMLButtonElement>(
    'button[aria-label="Instalar a Airia na tela inicial"]',
  );
}

beforeEach(() => {
  container = document.createElement("div");
  document.body.appendChild(container);
  root = createRoot(container);
  setStandalone(false);
  setUserAgent(ANDROID_UA);
});

afterEach(async () => {
  await act(async () => root.unmount());
  container.remove();
  vi.restoreAllMocks();
});

describe("InstallCTA botãozinho de instalar", () => {
  it("mostra botão Instalar tocável com aria-label", async () => {
    await render(<InstallCTA variant="button" />);
    const button = installButton();
    expect(button).not.toBeNull();
    expect(button?.textContent).toContain("Instalar");
    expect(button?.style.minHeight).toBe("40px");
  });

  it("Android sem prompt nativo abre instruções do menu, nunca botão morto", async () => {
    await render(<InstallCTA variant="button" />);
    await act(async () => installButton()?.click());
    expect(container.textContent).toContain("Instalar app");
    expect(container.textContent).toContain("Adicionar à tela inicial");
    expect(container.textContent).toContain("sem loja de aplicativos");
  });

  it("Android com beforeinstallprompt abre o prompt nativo", async () => {
    await render(<InstallCTA variant="button" />);
    const prompt = vi.fn().mockResolvedValue(undefined);
    const event = new Event("beforeinstallprompt") as Event & {
      prompt: () => Promise<void>;
      userChoice: Promise<{ outcome: "accepted" }>;
    };
    event.prompt = prompt;
    event.userChoice = Promise.resolve({ outcome: "accepted" as const });
    await act(async () => {
      window.dispatchEvent(event);
    });
    await act(async () => installButton()?.click());
    expect(prompt).toHaveBeenCalledTimes(1);
    // Aceitou: na página pública o botão vira "Abrir app".
    expect(container.textContent).toContain("Abrir app");
  });

  it("iOS abre instruções do Safari Adicionar à Tela de Início", async () => {
    setUserAgent(IOS_UA);
    await render(<InstallCTA variant="button" />);
    await act(async () => installButton()?.click());
    expect(container.textContent).toContain("Adicionar à Tela de Início");
  });

  it("tem classe própria com exceção no CSS global da Home (não esmaga a 40x40)", async () => {
    await render(<InstallCTA variant="button" hideWhenInstalled />);
    expect(installButton()?.className).toContain("airia-install-button");
    const css = readFileSync("src/styles/redesign.css", "utf8");
    expect(css).toContain(".home-header button.airia-install-button");
    expect(css).toMatch(/\.home-header button\.airia-install-button\{width:auto!important/);
  });

  it("já instalado (standalone): Home esconde, página pública vira Abrir app", async () => {
    setStandalone(true);
    await render(<InstallCTA variant="button" hideWhenInstalled />);
    expect(installButton()).toBeNull();
    expect(container.textContent).not.toContain("Instalar");

    await render(<InstallCTA variant="button" />);
    expect(container.textContent).toContain("Abrir app");
  });
});
