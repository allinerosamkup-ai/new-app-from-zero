import { useEffect, useMemo, useRef, useState } from "react";
import { useNavigate } from "react-router-dom";
import { CheckCircle2, Sparkles, X } from "lucide-react";
import { AiriaMascot } from "../components/airia/AiriaMascot";

import { useLocalizedCopy, useLanguage } from "../i18n";
import { api } from "../lib/api";
import { supabase } from "../lib/supabase";
import { trackEvent } from "../lib/track";
import { CAKTO_ANNUAL_URL, CAKTO_MONTHLY_URL, trialPhase } from "../lib/trial";
import {
  useSubscription,
  type BillingOffer,
  type BillingPlan,
} from "../hooks/useSubscription";

type CheckoutVerification = {
  confirmed: boolean;
  plan: BillingPlan | null;
  status: string | null;
};

type ConfirmationDependencies = {
  get?: (path: string) => Promise<CheckoutVerification>;
  delay?: (milliseconds: number) => Promise<void>;
  attempts?: number;
};

const wait = (milliseconds: number) => new Promise<void>((resolve) => setTimeout(resolve, milliseconds));
const VERIFICATION_STORAGE_KEY = "airia:billing:verification";
// A tentativa guardada existe só para sobreviver ao retorno do checkout. Quem
// abriu o pagamento e desistiu não pode reencontrar "Confirmando seu pagamento"
// em toda visita seguinte: perder o aviso não perde compra nenhuma, porque a
// liberação vem do webhook no servidor.
const VERIFICATION_MAX_AGE_MS = 30 * 60 * 1000;

export function storeCheckoutVerification(
  verificationId: string,
  storage: Pick<Storage, "setItem"> = window.sessionStorage,
  now: () => number = () => Date.now(),
) {
  storage.setItem(VERIFICATION_STORAGE_KEY, JSON.stringify({ id: verificationId, at: now() }));
}

export function readCheckoutVerification(
  storage: Pick<Storage, "getItem" | "removeItem"> = window.sessionStorage,
  now: () => number = () => Date.now(),
): string | null {
  const raw = storage.getItem(VERIFICATION_STORAGE_KEY);
  if (!raw) return null;
  try {
    const stored = JSON.parse(raw) as { id?: unknown; at?: unknown };
    if (typeof stored.id === "string" && stored.id
      && typeof stored.at === "number" && now() - stored.at <= VERIFICATION_MAX_AGE_MS) {
      return stored.id;
    }
  } catch {
    // formato desconhecido é descartado junto com o vencido, logo abaixo
  }
  storage.removeItem(VERIFICATION_STORAGE_KEY);
  return null;
}

export async function confirmCheckoutSession(
  sessionId: string,
  dependencies: ConfirmationDependencies = {},
): Promise<CheckoutVerification> {
  const get = dependencies.get ?? ((path) => api.get(path) as Promise<CheckoutVerification>);
  const delay = dependencies.delay ?? wait;
  const attempts = dependencies.attempts ?? 5;
  let last: CheckoutVerification = { confirmed: false, plan: null, status: "pending" };
  let lastError: unknown = null;

  for (let attempt = 0; attempt < attempts; attempt += 1) {
    try {
      last = await get(`/billing/checkout-session/${encodeURIComponent(sessionId)}`);
      if (last.confirmed) return last;
      lastError = null;
    } catch (error) {
      lastError = error;
    }
    if (attempt < attempts - 1) await delay(1200);
  }
  if (lastError) throw lastError;
  return last;
}

function formatMoney(amountCents: number, language: string) {
  return new Intl.NumberFormat(language === "en" ? "en-US" : "pt-BR", {
    style: "currency",
    currency: "BRL",
    minimumFractionDigits: 2,
  }).format(amountCents / 100);
}

function offerName(plan: BillingPlan, l: ReturnType<typeof useLocalizedCopy>) {
  if (plan === "monthly") return l("Mensal", "Monthly");
  if (plan === "annual") return l("Anual", "Annual");
  return l("Oferta vitalícia", "Lifetime offer");
}

function offerPrice(offer: BillingOffer, language: string) {
  return formatMoney(offer.amountCents, language).replace(/,00$/, "");
}

export default function BillingPage() {
  const l = useLocalizedCopy();
  const language = useLanguage();
  const navigate = useNavigate();
  const subscription = useSubscription();
  const enabledOffers = useMemo(
    // Vitalícia saiu da oferta (20/12/2026): mesmo que um catálogo antigo
    // ainda a traga, ela não aparece para compra nova.
    () => subscription.offers.filter((offer) => offer.enabled && offer.plan !== "lifetime"),
    [subscription.offers],
  );
  const displayOffers = useMemo<BillingOffer[]>(() => {
    const defaults: BillingOffer[] = [
      { plan: "annual", amountCents: 19900, currency: "BRL", billingPeriod: "year", enabled: true },
      { plan: "monthly", amountCents: 2990, currency: "BRL", billingPeriod: "month", enabled: true },
    ];
    return defaults.map((fallback) => enabledOffers.find((offer) => offer.plan === fallback.plan) ?? fallback);
  }, [enabledOffers]);
  const [selectedPlan, setSelectedPlan] = useState<BillingPlan>("annual");
  const [checkoutLoading, setCheckoutLoading] = useState(false);
  const [checkoutError, setCheckoutError] = useState<string | null>(null);
  const [cancelLoading, setCancelLoading] = useState(false);
  const [cancelConfirm, setCancelConfirm] = useState(false);
  const [cancelMessage, setCancelMessage] = useState<string | null>(null);
  const [verification, setVerification] = useState<"idle" | "pending" | "confirmed" | "delayed" | "error">("idle");
  const checkoutAttempt = useRef<{ plan: BillingPlan; key: string } | null>(null);
  const checkoutInFlight = useRef(false);

  const [sessionId] = useState<string | null>(() => new URLSearchParams(window.location.search).get("session_id")
    ?? readCheckoutVerification());

  useEffect(() => {
    if (!enabledOffers.some((offer) => offer.plan === selectedPlan) && enabledOffers[0]) {
      setSelectedPlan(enabledOffers[0].plan);
    }
  }, [enabledOffers, selectedPlan]);

  useEffect(() => {
    if (!sessionId) return;
    let alive = true;
    setVerification("pending");
    confirmCheckoutSession(sessionId)
      .then((result) => {
        if (!alive) return;
        if (result.confirmed) {
          window.sessionStorage.removeItem(VERIFICATION_STORAGE_KEY);
          setVerification("confirmed");
          trackEvent("subscription_started", { plan: result.plan });
          subscription.refresh();
        } else {
          setVerification("delayed");
        }
      })
      .catch(() => { if (alive) setVerification("error"); });
    return () => { alive = false; };
  }, [sessionId]);

  async function handleCheckout() {
    if (checkoutInFlight.current) return;
    checkoutInFlight.current = true;
    setCheckoutLoading(true);
    setCheckoutError(null);
    trackEvent("upgrade_clicked", { plan: selectedPlan });
    try {
      if (!checkoutAttempt.current || checkoutAttempt.current.plan !== selectedPlan) {
        checkoutAttempt.current = { plan: selectedPlan, key: globalThis.crypto.randomUUID() };
      }
      const { data: { session } } = await supabase.auth.getSession();
      const result = await api.post("/billing/checkout", {
        email: session?.user?.email,
        plan: selectedPlan,
        attemptKey: checkoutAttempt.current.key,
      }) as { url: string; verificationId: string };
      storeCheckoutVerification(result.verificationId);
      window.location.assign(result.url);
    } catch {
      setCheckoutError("checkout_failed");
    } finally {
      setCheckoutLoading(false);
      checkoutInFlight.current = false;
    }
  }

  async function handleCancel() {
    setCancelLoading(true);
    setCancelMessage(null);
    try {
      await api.post("/billing/cancel", { confirm: true });
      setCancelConfirm(false);
      setCancelMessage("canceled");
      subscription.refresh();
    } catch {
      setCancelMessage("error");
    } finally {
      setCancelLoading(false);
    }
  }

  const paid = subscription.source === "paid";
  const showOffers = subscription.source === "free" || subscription.source === "trial";
  /**
   * Comprar depende de duas coisas independentes: existir oferta ligada e o
   * provedor de pagamento estar configurado no servidor (`checkoutAvailable`).
   *
   * Faltando qualquer uma delas, a seção não pode sumir nem virar um botão que
   * existe e não faz nada. Quem chega aqui vindo do "Ver planos" do onboarding
   * leria as duas coisas como o mesmo defeito: "o botão não funcionou". O
   * estado explícito abaixo diz o que houve e que o acesso atual não mudou.
   */
  const checkoutReady = enabledOffers.length > 0 && subscription.checkoutAvailable;
  const showCheckoutUnavailable = showOffers && !checkoutReady
    && !subscription.loading && !subscription.error;

  return (
    <main className="stitch-billing" style={{ minHeight: "100dvh", background: "#fef8f6", paddingBottom: 32 }}>
      <div style={{ maxWidth: 520, margin: "0 auto", padding: "20px 20px 0", display: "grid", gap: 16 }}>
        {/* Topo Stitch: pill 14 dias grátis + X para /home */}
        <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between" }}>
          <span style={{ borderRadius: 999, background: "#ffd9de", color: "#7d444f", fontSize: 13, fontWeight: 800, padding: "7px 14px", fontFamily: "'Plus Jakarta Sans', sans-serif" }}>
            {l("14 dias grátis", "14 days free")}
          </span>
          <button
            type="button"
            aria-label={l("Voltar", "Back")}
            onClick={() => navigate("/home")}
            style={{ width: 40, height: 40, borderRadius: 999, border: 0, background: "#f5efed", color: "#1d1b1a", cursor: "pointer", display: "flex", alignItems: "center", justifyContent: "center" }}
          >
            <X size={19} strokeWidth={2.4} aria-hidden="true" />
          </button>
        </div>

        {showOffers && (
          <>
            <div style={{ textAlign: "center", display: "grid", justifyItems: "center", gap: 10 }}>
              <AiriaMascot motion="action" size={118} decorative />
              <h1 style={{ margin: 0, fontSize: 32, lineHeight: 1.18, fontWeight: 800, color: "#1d1b1a", fontFamily: "'Plus Jakarta Sans', sans-serif", maxWidth: 380 }}>
                {l("Manifeste a partir de quem você é", "Manifest from who you are")}
              </h1>
              <p style={{ margin: 0, fontSize: 15.5, lineHeight: 1.5, color: "#57423d", maxWidth: 400 }}>
                {l("Experimente por 14 dias grátis. Cancele quando quiser, sem compromisso.", "Try it free for 14 days. Cancel anytime, no commitment.")}
              </p>
            </div>

            <div style={{ display: "grid", gap: 12, padding: "4px 6px" }}>
              {[
                l("Check-ins diários por voz ou texto com avaliação acolhedora", "Daily voice or text check-ins with a caring assessment"),
                l("Gráfico completo de humor × energia e previsão de queda", "Full mood × energy chart and dip forecast"),
                l("Descoberta dos seus melhores dias e fatores de equilíbrio", "Discovery of your best days and balance factors"),
              ].map((benefit) => (
                <span key={benefit} style={{ display: "flex", gap: 10, alignItems: "flex-start", fontSize: 15, lineHeight: 1.45, color: "#32302f" }}>
                  <CheckCircle2 size={19} color="#3d674d" aria-hidden="true" style={{ flexShrink: 0, marginTop: 1 }} />
                  {benefit}
                </span>
              ))}
            </div>

            <div role="radiogroup" aria-label={l("Escolha um plano", "Choose a plan")} style={{ display: "grid", gap: 12 }}>
              {displayOffers.map((offer) => {
                const selected = selectedPlan === offer.plan;
                const annual = offer.plan === "annual";
                return (
                  <button
                    type="button"
                    role="radio"
                    aria-checked={selected}
                    key={offer.plan}
                    onClick={() => setSelectedPlan(offer.plan)}
                    style={{
                      padding: "18px", borderRadius: 20, textAlign: "left", cursor: "pointer",
                      background: selected ? "#d8f0df" : "#ffffff",
                      border: selected ? "2px solid #3d674d" : "1px solid #e7e1df",
                      fontFamily: "'Plus Jakarta Sans', sans-serif",
                    }}
                  >
                    <span style={{ display: "flex", alignItems: "flex-start", justifyContent: "space-between", gap: 12 }}>
                      <span style={{ display: "grid", gap: 5, minWidth: 0 }}>
                        <span style={{ display: "flex", alignItems: "center", gap: 9, flexWrap: "wrap" }}>
                          <strong style={{ fontSize: 19, fontWeight: 800, color: "#1d1b1a" }}>
                            {annual ? l("Plano Anual", "Annual Plan") : l("Plano Mensal", "Monthly Plan")}
                          </strong>
                          {annual && (
                            <span style={{ borderRadius: 999, background: "#ffd9de", color: "#7d444f", fontSize: 12, fontWeight: 800, padding: "4px 10px", lineHeight: 1.25 }}>
                              {l("Economize 44%", "Save 44%")}
                            </span>
                          )}
                        </span>
                        <span style={{ fontSize: 14, color: "#57423d" }}>
                          {annual
                            ? l("14 dias grátis, depois R$ 199/ano", "14 days free, then R$199/year")
                            : l("14 dias grátis, depois R$ 29,90/mês", "14 days free, then R$29.90/month")}
                        </span>
                      </span>
                      <strong style={{ fontSize: 21, fontWeight: 800, color: "#1d1b1a", whiteSpace: "nowrap" }}>
                        {offerPrice(offer, language)}
                      </strong>
                    </span>
                  </button>
                );
              })}
            </div>

            {checkoutReady ? (
              <button
                type="button"
                onClick={handleCheckout}
                disabled={checkoutLoading}
                style={{ width: "100%", minHeight: 58, borderRadius: 999, border: 0, background: "#3d674d", color: "#fff", fontSize: 16.5, fontWeight: 800, cursor: "pointer", fontFamily: "'Plus Jakarta Sans', sans-serif", boxShadow: "0 10px 24px rgba(61,103,77,.22)" }}
              >
                {checkoutLoading ? l("Abrindo pagamento...", "Opening checkout...") : l("Começar 14 dias grátis", "Start 14 days free")}
              </button>
            ) : (
              <a
                href={selectedPlan === "monthly" ? CAKTO_MONTHLY_URL : CAKTO_ANNUAL_URL}
                style={{ width: "100%", minHeight: 58, borderRadius: 999, background: "#3d674d", color: "#fff", fontSize: 16.5, fontWeight: 800, fontFamily: "'Plus Jakarta Sans', sans-serif", boxShadow: "0 10px 24px rgba(61,103,77,.22)", display: "flex", alignItems: "center", justifyContent: "center", textDecoration: "none", boxSizing: "border-box" }}
              >
                {l("Começar 14 dias grátis", "Start 14 days free")}
              </a>
            )}
            {checkoutError && <p role="alert" style={{ margin: 0, textAlign: "center" }}>{l("Não consegui abrir o pagamento. Tente novamente.", "Checkout could not be opened. Try again.")}</p>}
            <p style={{ margin: "-6px 0 0", textAlign: "center", fontSize: 13.5, color: "#57423d" }}>
              {l("Sem cobrança hoje · Lembrete antes do fim do teste", "No charge today · Reminder before the trial ends")}
            </p>
          </>
        )}

        {verification !== "idle" && (
          <section role="status" style={{ padding: 16, borderRadius: 16, background: "var(--phase-accent-soft)", border: "1px solid var(--phase-border)" }}>
            <div style={{ display: "flex", gap: 10, alignItems: "center" }}>
              {verification === "confirmed" ? <CheckCircle2 size={18} /> : <Sparkles size={18} />}
              <strong>
                {verification === "confirmed"
                  ? l("Pagamento confirmado", "Payment confirmed")
                  : verification === "pending"
                    ? l("Confirmando seu pagamento", "Confirming your payment")
                    : l("A confirmação está demorando um pouco", "Confirmation is taking a little longer")}
              </strong>
            </div>
            {(verification === "delayed" || verification === "error") && (
              <button type="button" onClick={() => window.location.reload()} style={{ marginTop: 10 }}>
                {l("Tentar novamente", "Try again")}
              </button>
            )}
          </section>
        )}

        {subscription.loading ? (
          <div role="status" aria-label={l("Carregando plano", "Loading plan")} style={{ minHeight: 96, borderRadius: 20, background: "var(--warm-border)" }} />
        ) : subscription.error ? (
          <section style={{ padding: 20, borderRadius: 20, background: "#fff", border: "1px solid var(--warm-border)" }}>
            <strong>{l("Não consegui carregar seu plano agora.", "Your plan could not be loaded right now.")}</strong>
            <button type="button" onClick={subscription.refresh} style={{ display: "block", marginTop: 12 }}>
              {l("Tentar novamente", "Try again")}
            </button>
          </section>
        ) : (
          <section style={{ padding: 20, borderRadius: 20, background: "#fff", border: "1px solid var(--warm-border)" }}>
            <small style={{ fontWeight: 900, textTransform: "uppercase", color: "var(--text-3)" }}>
              {l("Seu acesso", "Your access")}
            </small>
            <h2 style={{ margin: "5px 0", fontSize: 22 }}>
              {subscription.source === "trial"
                ? l(`Airia Pro · ${subscription.daysRemaining} dias restantes`, `Airia Pro · ${subscription.daysRemaining} days left`)
                : subscription.source === "professional"
                  ? l("Airia Pro · profissional verificada", "Airia Pro · verified professional")
                  : paid
                    ? `Airia Pro · ${offerName(subscription.plan ?? "monthly", l)}`
                    : l("Plano gratuito", "Free plan")}
            </h2>
            {subscription.trialEndsAt && subscription.source === "trial" && (
              <p style={{ margin: 0, color: "var(--text-2)" }}>
                {l("Seu período Pro continua até ", "Your Pro period continues until ")}
                {new Date(subscription.trialEndsAt).toLocaleDateString(language === "en" ? "en-US" : "pt-BR")}.
              </p>
            )}
          </section>
        )}

        {trialPhase(subscription.source, subscription.daysRemaining) === "ending" && (
          <section role="status" style={{ padding: 20, borderRadius: 20, background: "var(--phase-accent-soft)", border: "1.5px solid var(--phase-border)" }}>
            <strong>{l("Seus 14 dias grátis estão acabando", "Your 14 free days are ending")}</strong>
            <p style={{ color: "var(--text-2)" }}>{l("Nada foi cobrado até aqui. Para continuar sem perder seu padrão, escolha um plano — o pagamento é na Cakto, por Pix, Pix Automático ou cartão.", "Nothing has been charged so far. To continue without losing your pattern, choose a plan — payment is via Cakto, by Pix, automatic Pix or card.")}</p>
            <div style={{ display: "grid", gap: 8 }}>
              <a href={CAKTO_ANNUAL_URL} style={{ padding: 14, borderRadius: 999, background: "var(--phase-accent-solid)", color: "#fff", fontWeight: 900, textAlign: "center", textDecoration: "none" }}>{l("Anual · R$ 199/ano", "Annual · R$199/year")}</a>
              <a href={CAKTO_MONTHLY_URL} style={{ padding: 14, borderRadius: 999, background: "#fff", color: "var(--text-1)", fontWeight: 900, textAlign: "center", textDecoration: "none", border: "1px solid var(--warm-border)" }}>{l("Mensal · R$ 29,90/mês", "Monthly · R$29.90/month")}</a>
            </div>
          </section>
        )}

        {showCheckoutUnavailable && (
          <section role="status" style={{ padding: 20, borderRadius: 20, background: "var(--airia-surface-strong)", border: "1.5px solid var(--phase-border)" }}>
            <div style={{ display: "flex", alignItems: "center", gap: 8, marginBottom: 10 }}>
              <Sparkles size={17} />
              <strong>{l("Continue com a Airia Pro pela Cakto", "Continue with Airia Pro via Cakto")}</strong>
            </div>
            <p style={{ margin: "0 0 8px", color: "var(--text-2)" }}>
              {l(
                "Escolha mensal ou anual abaixo. Pix, Pix Automático e cartão no checkout da Cakto.",
                "Choose monthly or annual below. Pix, Pix Automático, and card at Cakto checkout.",
              )}
            </p>
            <p style={{ margin: "0 0 14px", color: "var(--text-2)" }}>
              {subscription.source === "trial" && subscription.trialEndsAt
                ? l(
                  `Seu acesso Pro continua valendo até ${new Date(subscription.trialEndsAt).toLocaleDateString("pt-BR")} e nada muda até lá.`,
                  `Your Pro access remains valid until ${new Date(subscription.trialEndsAt).toLocaleDateString("en-US")} and nothing changes until then.`,
                )
                : l(
                  "Seu acesso atual continua valendo do mesmo jeito — check-in, objetivos, padrões e diário seguem abertos.",
                  "Your current access keeps working exactly as it is — check-in, goals, patterns, and journal stay open.",
                )}
            </p>
            <div style={{ display: "grid", gap: 8, marginBottom: 10 }}>
              <a href={CAKTO_ANNUAL_URL} style={{ padding: 14, borderRadius: 999, background: "var(--phase-accent-solid)", color: "#fff", fontWeight: 900, textAlign: "center", textDecoration: "none" }}>{l("Anual · R$ 199/ano na Cakto", "Annual · R$199/year via Cakto")}</a>
              <a href={CAKTO_MONTHLY_URL} style={{ padding: 14, borderRadius: 999, background: "#fff", color: "var(--text-1)", fontWeight: 900, textAlign: "center", textDecoration: "none", border: "1px solid var(--warm-border)" }}>{l("Mensal · R$ 29,90/mês na Cakto", "Monthly · R$29.90/month via Cakto")}</a>
            </div>
            <button type="button" onClick={subscription.refresh} style={{ width: "100%", minHeight: 48, borderRadius: 999, border: "1px solid var(--warm-border)", background: "#fff", fontWeight: 800, cursor: "pointer" }}>
              {l("Verificar de novo", "Check again")}
            </button>
          </section>
        )}

        {paid && subscription.provider === "cakto" && subscription.plan !== "lifetime" && (
          <section style={{ display: "grid", gap: 10 }}>
            {!cancelConfirm ? (
              <button type="button" onClick={() => setCancelConfirm(true)} style={{ minHeight: 48, borderRadius: 999, border: "1px solid var(--warm-border)", background: "#fff", fontWeight: 800 }}>
                {l("Cancelar renovação", "Cancel renewal")}
              </button>
            ) : (
              <div role="alert" style={{ padding: 16, borderRadius: 16, background: "#fff", border: "1px solid var(--warm-border)" }}>
                <strong>{l("Confirmar cancelamento da renovação?", "Confirm renewal cancellation?")}</strong>
                <p>{l("Seu acesso continua até o fim do período já pago.", "Your access continues through the paid period.")}</p>
                <div style={{ display: "flex", gap: 8 }}>
                  <button type="button" onClick={handleCancel} disabled={cancelLoading}>
                    {cancelLoading ? l("Cancelando...", "Canceling...") : l("Confirmar cancelamento", "Confirm cancellation")}
                  </button>
                  <button type="button" onClick={() => setCancelConfirm(false)} disabled={cancelLoading}>
                    {l("Manter assinatura", "Keep subscription")}
                  </button>
                </div>
              </div>
            )}
            {cancelMessage === "canceled" && <p role="status">{l("Renovação cancelada. Seu acesso continua até o fim do período pago.", "Renewal canceled. Access continues through the paid period.")}</p>}
            {cancelMessage === "error" && <p role="alert">{l("Não consegui cancelar agora. Tente novamente.", "Cancellation failed. Try again.")}</p>}
          </section>
        )}

        <button type="button" onClick={() => navigate("/home")} style={{ minHeight: 44, border: 0, background: "none", color: "var(--text-2)", fontWeight: 800, cursor: "pointer" }}>
          {l("Continuar gratuitamente", "Continue for free")}
        </button>
      </div>
    </main>
  );
}
