import { act } from "react";
import { createRoot } from "react-dom/client";
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { MemoryRouter } from "react-router-dom";
import { beforeEach, describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({
  get: vi.fn(),
  post: vi.fn(),
  track: vi.fn(),
  getSession: vi.fn(async () => ({ data: { session: null } })),
}));
vi.mock("../lib/api", () => ({ api: { get: mocks.get, post: mocks.post } }));
vi.mock("../lib/track", () => ({ trackEvent: mocks.track }));
vi.mock("../lib/supabase", () => ({ supabase: { auth: { getSession: mocks.getSession } } }));

import { setLanguage } from "../i18n";
import BillingPage, {
  confirmCheckoutSession,
  readCheckoutVerification,
  storeCheckoutVerification,
} from "./billing-page";
import type { BillingAccessSummary } from "../hooks/useSubscription";

const freeSummary: BillingAccessSummary = {
  access: "free",
  source: "free",
  subscriptionStatus: null,
  provider: null,
  plan: null,
  periodEnd: null,
  trialEndsAt: null,
  daysRemaining: 0,
  checkoutAvailable: true,
  offers: [
    { plan: "monthly", amountCents: 2990, currency: "BRL", billingPeriod: "month", enabled: true },
    { plan: "annual", amountCents: 19900, currency: "BRL", billingPeriod: "year", enabled: true },
    { plan: "lifetime", amountCents: 9900, currency: "BRL", billingPeriod: "once", enabled: true },
  ],
};

describe("BillingPage", () => {
  beforeEach(async () => {
    vi.useRealTimers();
    mocks.get.mockReset();
    mocks.post.mockReset();
    mocks.track.mockReset();
    window.history.replaceState({}, "", "/billing");
    window.sessionStorage.clear();
    await setLanguage("pt");
  });

  it("stores the provider-neutral verification id before leaving checkout", async () => {
    const storage = { setItem: vi.fn() };
    storeCheckoutVerification("attempt-123", storage, () => 1_000);
    expect(storage.setItem).toHaveBeenCalledWith(
      "airia:billing:verification",
      JSON.stringify({ id: "attempt-123", at: 1_000 }),
    );
  });

  it("forgets an abandoned checkout instead of confirming a payment that never happened", async () => {
    const storage = {
      getItem: vi.fn(() => JSON.stringify({ id: "attempt-abandoned", at: 0 })),
      removeItem: vi.fn(),
    };
    expect(readCheckoutVerification(storage, () => 31 * 60 * 1000)).toBeNull();
    expect(storage.removeItem).toHaveBeenCalledWith("airia:billing:verification");
    expect(readCheckoutVerification(
      { getItem: vi.fn(() => JSON.stringify({ id: "attempt-fresh", at: 0 })), removeItem: vi.fn() },
      () => 29 * 60 * 1000,
    )).toBe("attempt-fresh");
  });

  it("uses the stored verification id after returning without trusting the URL", async () => {
    storeCheckoutVerification("attempt-stored", window.sessionStorage);
    mocks.get.mockImplementation((path: string) => path === "/billing/status"
      ? Promise.resolve(freeSummary)
      : Promise.resolve({ confirmed: true, plan: "monthly", status: "paid" }));
    const host = document.createElement("div");
    const root = createRoot(host);
    await act(async () => root.render(<MemoryRouter><BillingPage /></MemoryRouter>));
    await act(async () => { await Promise.resolve(); });
    expect(mocks.get).toHaveBeenCalledWith("/billing/checkout-session/attempt-stored");
    expect(host.textContent).toContain("Pagamento confirmado");
    await act(async () => root.unmount());
  });

  it("requires two explicit steps to cancel a Cakto subscription", async () => {
    mocks.get.mockResolvedValue({ ...freeSummary, access: "pro", source: "paid", provider: "cakto", plan: "monthly" });
    mocks.post.mockResolvedValue({ canceled: true, periodEnd: "2026-09-13T00:00:00.000Z" });
    const host = document.createElement("div");
    const root = createRoot(host);
    await act(async () => root.render(<MemoryRouter><BillingPage /></MemoryRouter>));
    await act(async () => { await Promise.resolve(); });
    const first = [...host.querySelectorAll("button")].find((button) => button.textContent?.includes("Cancelar renovação"));
    expect(first).toBeTruthy();
    await act(async () => { first?.click(); });
    expect(mocks.post).not.toHaveBeenCalled();
    const confirm = [...host.querySelectorAll("button")].find((button) => button.textContent?.includes("Confirmar cancelamento"));
    await act(async () => { confirm?.click(); await Promise.resolve(); });
    expect(mocks.post).toHaveBeenCalledWith("/billing/cancel", { confirm: true });
    await act(async () => root.unmount());
  });

  it("does not offer cancellation for lifetime access", async () => {
    mocks.get.mockResolvedValue({ ...freeSummary, access: "pro", source: "paid", provider: "cakto", plan: "lifetime" });
    const host = document.createElement("div");
    const root = createRoot(host);
    await act(async () => root.render(<MemoryRouter><BillingPage /></MemoryRouter>));
    await act(async () => { await Promise.resolve(); });
    expect(host.textContent).not.toContain("Cancelar renovação");
    await act(async () => root.unmount());
  });

  it("shows monthly and annual offers and hides lifetime from new purchases", async () => {
    mocks.get.mockResolvedValue(freeSummary);
    const host = document.createElement("div");
    const root = createRoot(host);
    await act(async () => root.render(<MemoryRouter><BillingPage /></MemoryRouter>));
    await act(async () => { await Promise.resolve(); });
    expect(host.textContent).toContain("R$ 29,90");
    expect(host.textContent).toContain("R$ 199");
    expect(host.textContent).not.toContain("R$ 199,00");
    expect(host.textContent).toContain("Manifeste a partir de quem você é");
    expect(host.textContent).toContain("Economize 44%");
    expect(host.textContent).toContain("14 dias grátis, depois R$ 199/ano");
    expect(host.textContent).toContain("Sem cobrança hoje · Lembrete antes do fim do teste");
    const radios = [...host.querySelectorAll('[role="radio"]')];
    const monthly = radios.find((el) => el.textContent?.includes("Plano Mensal"));
    const annual = radios.find((el) => el.textContent?.includes("Plano Anual"));
    expect(radios[0]).toBe(monthly);
    expect(monthly?.getAttribute("aria-checked")).toBe("true");
    expect(annual?.getAttribute("aria-checked")).toBe("false");
    expect(host.textContent).not.toContain("R$ 99,00");
    expect(host.textContent).not.toContain("Oferta vitalícia");
    expect(host.textContent).toContain("14 dias grátis");
    expect(host.textContent).toContain("Continuar gratuitamente");
    await act(async () => root.unmount());
  });

  it("explains that purchase is unavailable instead of showing an empty screen", async () => {
    mocks.get.mockResolvedValue({ ...freeSummary, offers: [] });
    const host = document.createElement("div");
    const root = createRoot(host);
    await act(async () => root.render(<MemoryRouter><BillingPage /></MemoryRouter>));
    await act(async () => { await Promise.resolve(); });
    expect(host.textContent).toContain("Continue com a Airia Pro pela Cakto");
    expect(host.textContent).toContain("Seu acesso atual continua valendo");
    expect(host.textContent).toContain("Verificar de novo");
    await act(async () => root.unmount());
  });

  it("never renders a disabled purchase button when checkout is not configured", async () => {
    mocks.get.mockResolvedValue({ ...freeSummary, checkoutAvailable: false });
    const host = document.createElement("div");
    const root = createRoot(host);
    await act(async () => root.render(<MemoryRouter><BillingPage /></MemoryRouter>));
    await act(async () => { await Promise.resolve(); });
    expect([...host.querySelectorAll("button")].filter((button) => button.disabled)).toHaveLength(0);
    expect(host.textContent).toContain("Começar 14 dias grátis");
    expect(host.textContent).toContain("Continue com a Airia Pro pela Cakto");
    await act(async () => root.unmount());
  });

  it("does not promise Planner or Habits, which are switched off", async () => {
    mocks.get.mockResolvedValue(freeSummary);
    const host = document.createElement("div");
    const root = createRoot(host);
    await act(async () => root.render(<MemoryRouter><BillingPage /></MemoryRouter>));
    await act(async () => { await Promise.resolve(); });
    expect(host.textContent).toContain("Começar 14 dias grátis");
    expect(host.textContent).not.toMatch(/Planner|Hábitos/);
    await act(async () => root.unmount());
  });

  it("keeps checkout pending until server verification confirms ownership and payment", async () => {
    window.history.replaceState({}, "", "/billing?session_id=cs_paid");
    let resolveVerification!: (value: unknown) => void;
    const verification = new Promise<unknown>((resolve) => { resolveVerification = resolve; });
    mocks.get.mockImplementation((path: string) => (
      path === "/billing/status" ? Promise.resolve(freeSummary) : verification
    ));
    const host = document.createElement("div");
    const root = createRoot(host);
    await act(async () => root.render(<MemoryRouter><BillingPage /></MemoryRouter>));
    await act(async () => { await Promise.resolve(); });
    expect(host.textContent).toContain("Confirmando seu pagamento");
    expect(host.textContent).not.toContain("Pagamento confirmado");
    await act(async () => resolveVerification({ confirmed: true, plan: "lifetime", status: "paid" }));
    expect(host.textContent).toContain("Pagamento confirmado");
    expect(mocks.track).toHaveBeenCalledWith("subscription_started", { plan: "lifetime" });
    await act(async () => root.unmount());
  });

  it("bounds verification retries and returns pending", async () => {
    const get = vi.fn(async () => ({ confirmed: false, plan: "annual", status: "open" }));
    const result = await confirmCheckoutSession("cs_pending", { get, delay: async () => undefined, attempts: 3 });
    expect(get).toHaveBeenCalledTimes(3);
    expect(get).toHaveBeenCalledWith("/billing/checkout-session/cs_pending");
    expect(result.confirmed).toBe(false);
  });

  it("does not duplicate the /api prefix already owned by the API client", () => {
    for (const file of [
      "src/hooks/useSubscription.ts",
      "src/routes/billing-page.tsx",
      "src/components/ProfessionalPartnerSection.tsx",
    ]) {
      const fileSource = readFileSync(resolve(process.cwd(), file), "utf8");
      expect(fileSource, file).not.toMatch(/api\.(?:get|post|patch|put|delete)\(["']\/api\//);
    }
  });

  it("shows retry and free continuation when billing status fails", async () => {
    mocks.get.mockRejectedValue(new Error("offline"));
    const host = document.createElement("div");
    const root = createRoot(host);
    await act(async () => root.render(<MemoryRouter><BillingPage /></MemoryRouter>));
    await act(async () => { await Promise.resolve(); });
    expect(host.textContent).toContain("Tentar novamente");
    expect(host.textContent).toContain("Continuar gratuitamente");
    await act(async () => root.unmount());
  });

  it("reuses one checkout attempt key when a network retry is needed", async () => {
    mocks.get.mockResolvedValue(freeSummary);
    mocks.post.mockRejectedValue(new Error("offline"));
    const host = document.createElement("div");
    const root = createRoot(host);
    await act(async () => root.render(<MemoryRouter><BillingPage /></MemoryRouter>));
    await act(async () => { await Promise.resolve(); });
    const checkout = [...host.querySelectorAll("button")]
      .find((button) => button.textContent?.includes("Começar 14 dias grátis"));
    expect(checkout).toBeTruthy();
    await act(async () => { checkout?.click(); });
    await act(async () => { checkout?.click(); });
    expect(mocks.post).toHaveBeenCalledTimes(2);
    const firstAttempt = mocks.post.mock.calls[0][1]?.attemptKey;
    const secondAttempt = mocks.post.mock.calls[1][1]?.attemptKey;
    expect(firstAttempt).toMatch(/^[a-zA-Z0-9-]{8,100}$/);
    expect(secondAttempt).toBe(firstAttempt);
    await act(async () => root.unmount());
  });

  it("uses a new checkout attempt key after the selected plan changes", async () => {
    mocks.get.mockResolvedValue(freeSummary);
    mocks.post.mockRejectedValue(new Error("offline"));
    const host = document.createElement("div");
    const root = createRoot(host);
    await act(async () => root.render(<MemoryRouter><BillingPage /></MemoryRouter>));
    await act(async () => { await Promise.resolve(); });
    const checkout = [...host.querySelectorAll("button")]
      .find((button) => button.textContent?.includes("Começar 14 dias grátis"));
    await act(async () => { checkout?.click(); });
    expect(mocks.post.mock.calls[0][1]?.plan).toBe("monthly");
    const monthlyAttempt = mocks.post.mock.calls[0][1]?.attemptKey;
    const annual = [...host.querySelectorAll("button")]
      .find((button) => button.textContent?.includes("Plano Anual"));
    await act(async () => { annual?.click(); });
    await act(async () => { checkout?.click(); });
    expect(mocks.post.mock.calls[1][1]?.plan).toBe("annual");
    const annualAttempt = mocks.post.mock.calls[1][1]?.attemptKey;
    expect(annualAttempt).not.toBe(monthlyAttempt);
    await act(async () => root.unmount());
  });

  it("shows trial end, first charge date and how to cancel before checkout", async () => {
    vi.useFakeTimers({ shouldAdvanceTime: true });
    vi.setSystemTime(new Date(2026, 11, 26, 12, 0, 0));
    try {
      mocks.get.mockResolvedValue(freeSummary);
      const host = document.createElement("div");
      const root = createRoot(host);
      await act(async () => root.render(<MemoryRouter><BillingPage /></MemoryRouter>));
      await act(async () => { await Promise.resolve(); });
      expect(host.textContent).toContain("Como funciona, com as datas");
      expect(host.textContent).toContain("Você não paga nada hoje");
      expect(host.textContent).toContain("Fim do teste: 9 de janeiro de 2027");
      expect(host.textContent).toContain("Primeira cobrança: 9 de janeiro de 2027");
      expect(host.textContent).toContain("só se você não cancelar antes dessa data");
      expect(host.textContent).toContain("Configurações → Assinatura");
      expect(host.textContent).toContain("Cancelar renovação");
      await act(async () => root.unmount());
    } finally {
      vi.useRealTimers();
    }
  });

  it("paid plan shows renewal date and clear cancellation; canceled renewal is not offered again", async () => {
    mocks.get.mockResolvedValue({
      ...freeSummary,
      access: "pro",
      source: "paid",
      provider: "cakto",
      plan: "monthly",
      subscriptionStatus: "active",
      periodEnd: "2027-01-26T12:00:00.000Z",
    });
    const host = document.createElement("div");
    const root = createRoot(host);
    await act(async () => root.render(<MemoryRouter><BillingPage /></MemoryRouter>));
    await act(async () => { await Promise.resolve(); });
    expect(host.textContent).toContain("Próxima renovação: 26 de janeiro de 2027");
    expect(host.textContent).toContain("Quer cancelar?");
    expect(host.textContent).toContain("não recebe a próxima cobrança");
    expect(host.textContent).toContain("Voltar para a tela inicial");
    await act(async () => root.unmount());

    mocks.get.mockResolvedValue({
      ...freeSummary,
      access: "pro",
      source: "paid",
      provider: "cakto",
      plan: "monthly",
      subscriptionStatus: "canceled",
      periodEnd: "2027-01-26T12:00:00.000Z",
    });
    const host2 = document.createElement("div");
    const root2 = createRoot(host2);
    await act(async () => root2.render(<MemoryRouter><BillingPage /></MemoryRouter>));
    await act(async () => { await Promise.resolve(); });
    expect(host2.textContent).toContain("A renovação já está cancelada");
    expect(host2.textContent).not.toContain("Quer cancelar?");
    await act(async () => root2.unmount());
  });
});
