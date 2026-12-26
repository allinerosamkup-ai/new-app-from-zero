import { act } from "react";
import { createRoot } from "react-dom/client";
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { beforeEach, describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({
  get: vi.fn(),
  post: vi.fn(),
}));

vi.mock("../lib/api", () => ({ api: { get: mocks.get, post: mocks.post } }));

import { setLanguage } from "../i18n";
import { PrivacyDataSection, PrivacyDeleteSection } from "./preferences-page";

function buttonWith(host: HTMLElement, text: string) {
  return [...host.querySelectorAll("button")].find((button) => button.textContent?.includes(text));
}

describe("configurações: privacidade e dados", () => {
  beforeEach(async () => {
    mocks.get.mockReset();
    mocks.post.mockReset();
    await setLanguage("pt");
  });

  it("exportar baixa o arquivo real da rota de privacidade e confirma na tela", async () => {
    mocks.get.mockResolvedValue({ profile: { name: "Teste" }, checkins: [] });
    const createObjectURL = vi.fn(() => "blob:airia-dados");
    const revokeObjectURL = vi.fn();
    Object.defineProperty(URL, "createObjectURL", { configurable: true, value: createObjectURL });
    Object.defineProperty(URL, "revokeObjectURL", { configurable: true, value: revokeObjectURL });
    const click = vi.spyOn(HTMLAnchorElement.prototype, "click").mockImplementation(() => undefined);

    const host = document.createElement("div");
    const root = createRoot(host);
    await act(async () => root.render(<PrivacyDataSection onStatusChange={() => undefined} />));
    expect(host.textContent).toContain("Baixar uma cópia dos meus dados");

    await act(async () => { buttonWith(host, "Baixar uma cópia")?.click(); await Promise.resolve(); });

    expect(mocks.get).toHaveBeenCalledWith("/privacy/export");
    expect(createObjectURL).toHaveBeenCalled();
    expect(click).toHaveBeenCalled();
    expect(host.textContent).toContain("Pronto. O arquivo com seus dados foi baixado.");
    click.mockRestore();
    await act(async () => root.unmount());
  });

  it("apagar conta pede confirmação na tela antes de chamar a rota", async () => {
    mocks.get.mockResolvedValue({ status: "none" });
    mocks.post.mockResolvedValue({
      status: "requested",
      token: "token-de-teste",
      requestedAt: "2026-12-26T12:00:00.000Z",
      confirmDeadline: "2026-12-27T12:00:00.000Z",
    });

    const host = document.createElement("div");
    const root = createRoot(host);
    await act(async () => root.render(<PrivacyDeleteSection onStatusChange={() => undefined} />));
    await act(async () => { await Promise.resolve(); });

    await act(async () => { buttonWith(host, "Apagar minha conta")?.click(); });
    expect(host.textContent).toContain("Tem certeza de que quer apagar sua conta?");
    expect(mocks.post).not.toHaveBeenCalled();

    await act(async () => { buttonWith(host, "Sim, iniciar pedido de exclusão")?.click(); await Promise.resolve(); });
    expect(mocks.post).toHaveBeenCalledWith("/privacy/delete-request", {});
    expect(host.textContent).toContain("Falta a confirmação final");
    expect(host.textContent).toContain("Confirmar exclusão da conta");
    expect(host.textContent).toContain("Cancelar pedido");
    await act(async () => root.unmount());
  });

  it("confirmação final usa o token do pedido e mostra como cancelar", async () => {
    mocks.get.mockResolvedValue({
      status: "requested",
      token: "token-de-teste",
      requestedAt: "2026-12-26T12:00:00.000Z",
      confirmDeadline: "2026-12-27T12:00:00.000Z",
    });
    mocks.post.mockResolvedValue({
      status: "confirmed",
      confirmedAt: "2026-12-26T13:00:00.000Z",
      scheduledFor: "2027-01-25T13:00:00.000Z",
    });

    const host = document.createElement("div");
    const root = createRoot(host);
    await act(async () => root.render(<PrivacyDeleteSection onStatusChange={() => undefined} />));
    await act(async () => { await Promise.resolve(); });

    await act(async () => { buttonWith(host, "Confirmar exclusão da conta")?.click(); await Promise.resolve(); });
    expect(mocks.post).toHaveBeenCalledWith("/privacy/delete-confirm", { token: "token-de-teste" });
    expect(host.textContent).toContain("Cancelar exclusão e manter minha conta");
    await act(async () => root.unmount());
  });

  it("a página tem assinatura, lembretes, privacidade e ajuda com rotas reais", () => {
    const source = readFileSync(resolve(process.cwd(), "src/routes/preferences-page.tsx"), "utf8");
    for (const id of ["settings-subscription", "settings-reminders", "settings-privacy", "settings-help"]) {
      expect(source).toContain(`id="${id}"`);
    }
    expect(source).toContain('navigate("/billing")');
    expect(source).toContain('navigate("/privacy")');
    expect(source).toContain('navigate("/terms")');
    expect(source).toContain("mailto:support@airia.pro");
    expect(source).not.toContain("confirm(t(\"config.data");
  });
});
