import { useEffect, useMemo, useRef, useState } from "react";
import { useNavigate } from "react-router-dom";
import { CheckCircle2, Sparkles, X } from "lucide-react";
import { AiriaMascot } from "../components/airia/AiriaMascot";

import { useLocalizedCopy, useLanguage } from "../i18n";
import { api } from "../lib/api";
import { supabase } from "../lib/supabase";
import { trackEvent } from "../lib/track";
import { CAKTO_ANNUAL_URL, CAKTO_MONTHLY_URL, DEFAULT_BILLING_PLAN, resolveTrialSchedule, trialPhase } from "../lib/trial";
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

function formatBillingDate(date: Date, language: string) {
  return date.toLocaleDateString(language === "en" ? "en-US" : "pt-BR", {
    day: "numeric",
    month: "long",
    year: "numeric",
  });
}

function parseBillingDate(value: string | null) {
  if (!value) return null;
  const date = new Date(value);
  return Number.isNaN(date.getTime()) ? null : date;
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
    // Mensal primeiro e selecionado por padrão; anual é a alternativa.
    const defaults: BillingOffer[] = [
      { plan: "monthly", amountCents: 2990, currency: "BRL", billingPeriod: "month", enabled: true },
      { plan: "annual", amountCents: 19900, currency: "BRL", billingPeriod: "year", enabled: true },
    ];
    // Preço canônico da oferta (199/29,90) vence catálogo antigo do backend.
    return defaults;
  }, [enabledOffers]);
  const [selectedPlan, setSelectedPlan] = useState<BillingPlan>(DEFAULT_BILLING_PLAN);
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
    // Só troca o padrão se o catálogo real não tiver o mensal ligado.
    if (enabledOffers.length > 0 && !enabledOffers.some((offer) => offer.plan === selectedPlan)) {
      setSelectedPlan(enabledOffers.find((offer) => offer.plan === DEFAULT_BILLING_PLAN)?.plan ?? enabledOffers[0].plan);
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
  const showOffers = !subscription.loading && (subscription.source === "free" || subscription.source === "trial");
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
  const selectedOffer = displayOffers.find((offer) => offer.plan === selectedPlan) ?? displayOffers[0];
  const trialSchedule = resolveTrialSchedule({
    trialEndsAt: subscription.source === "trial" ? subscription.trialEndsAt : null,
  });
  const periodEnd = parseBillingDate(subscription.periodEnd);
  const renewalCanceled = subscription.subscriptionStatus === "canceled"
    || subscription.subscriptionStatus === "cancelled";
  const selectedPrice = selectedOffer ? offerPrice(selectedOffer, language) : "";
  const selectedPeriod = selectedPlan === "annual" ? l("por ano", "per year") : l("por mês", "per month");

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
                l("Conte como você está, por voz ou texto, em poucos segundos", "Say how you feel, by voice or text, in a few seconds"),
                l("Veja seu humor e sua energia no gráfico, dia após dia", "See your mood and energy on the chart, day after day"),
                l("Descubra quais dias costumam ser melhores para você", "Find out which days usually feel better for you"),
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
                          {annual ? (
                            <span style={{ borderRadius: 999, background: "#ffd9de", color: "#7d444f", fontSize: 12, fontWeight: 800, padding: "4px 10px", lineHeight: 1.25 }}>
                              {l("Economize 44%", "Save 44%")}
                            </span>
                          ) : (
                            <span style={{ borderRadius: 999, background: "#d8f0df", color: "#254f36", fontSize: 12, fontWeight: 800, padding: "4px 10px", lineHeight: 1.25 }}>
                              {l("Para começar", "Start here")}
                            </span>
                          )}
                        </span>
                        <span style={{ fontSize: 14, color: "#57423d" }}>
                          {annual
                            ? l("14 dias grátis, depois R$ 199/ano", "14 days free, then R$ 199/year")
                            : l("14 dias grátis, depois R$ 29,90/mês", "14 days free, then R$ 29.90/month")}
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

            {/* Datas sem letra miúda: teste, primeira cobrança e cancelamento. */}
            <section
              aria-label={l("Datas do teste e da primeira cobrança", "Trial and first-charge dates")}
              style={{ padding: 18, borderRadius: 20, background: "#ffffff", border: "1px solid #e7e1df", display: "grid", gap: 12 }}
            >
              <strong style={{ fontSize: 16, color: "#1d1b1a", fontFamily: "'Plus Jakarta Sans', sans-serif" }}>
                {l("Como funciona, com as datas", "How it works, with the dates")}
              </strong>
              {[
                {
                  title: trialSchedule.isExistingTrial
                    ? l("Agora: você já está no teste grátis", "Now: your free trial is already running")
                    : l(`Hoje, ${formatBillingDate(trialSchedule.startsAt ?? new Date(), language)}: começa o teste`, `Today, ${formatBillingDate(trialSchedule.startsAt ?? new Date(), language)}: your trial starts`),
                  text: l("Você não paga nada hoje.", "You pay nothing today."),
                },
                {
                  title: l(`Fim do teste: ${formatBillingDate(trialSchedule.trialEndsAt, language)}`, `Trial ends: ${formatBillingDate(trialSchedule.trialEndsAt, language)}`),
                  text: l("Avisamos antes de o teste terminar.", "We will remind you before the trial ends."),
                },
                {
                  title: l(`Primeira cobrança: ${formatBillingDate(trialSchedule.firstChargeAt, language)}`, `First charge: ${formatBillingDate(trialSchedule.firstChargeAt, language)}`),
                  text: l(
                    `${selectedPrice} ${selectedPeriod}, só se você não cancelar antes dessa data.`,
                    `${selectedPrice} ${selectedPeriod}, only if you do not cancel before that date.`,
                  ),
                },
              ].map((row) => (
                <div key={row.title} style={{ display: "flex", gap: 10, alignItems: "flex-start" }}>
                  <CheckCircle2 size={18} color="#3d674d" aria-hidden="true" style={{ flexShrink: 0, marginTop: 2 }} />
                  <span style={{ fontSize: 14.5, lineHeight: 1.45, color: "#57423d" }}>
                    <strong style={{ color: "#1d1b1a" }}>{row.title}.</strong> {row.text}
                  </span>
                </div>
              ))}
              <p style={{ margin: 0, paddingTop: 12, borderTop: "1px solid #f0e9e6", fontSize: 14.5, lineHeight: 1.5, color: "#57423d" }}>
                <strong style={{ color: "#1d1b1a" }}>{l("Para cancelar: ", "To cancel: ")}</strong>
                {l(
                  `volte aqui em Configurações → Assinatura e toque em “Cancelar renovação” antes de ${formatBillingDate(trialSchedule.firstChargeAt, language)}. Você continua com o Pro até o fim do teste e não recebe essa cobrança.`,
                  `come back to Settings → Subscription and tap “Cancel renewal” before ${formatBillingDate(trialSchedule.firstChargeAt, language)}. You keep Pro until the trial ends and that charge will not happen.`,
                )}
              </p>
              <p style={{ margin: 0, fontSize: 14.5, lineHeight: 1.5, color: "#57423d" }}>
                {l(
                  "Quem cobra é a Cakto, por Pix, Pix Automático ou cartão — é esse nome que aparece na cobrança. Avisamos 2 dias antes do fim do teste. O anual de R$ 199 equivale a cerca de R$ 16,58 por mês.",
                  "Billing is handled by Cakto, via Pix, automatic Pix or card — that is the name on the charge. We remind you 2 days before the trial ends. The R$ 199 yearly plan equals about R$ 16.58 per month.",
                )}
              </p>
            </section>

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
              {l("Sua assinatura hoje", "Your subscription today")}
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
            {subscription.source === "trial" && (
              <p style={{ margin: 0, color: "var(--text-2)", lineHeight: 1.5 }}>
                {l(
                  `Teste grátis até ${formatBillingDate(trialSchedule.trialEndsAt, language)}. Se você assinar e não cancelar, a primeira cobrança é em ${formatBillingDate(trialSchedule.firstChargeAt, language)}.`,
                  `Free trial until ${formatBillingDate(trialSchedule.trialEndsAt, language)}. If you subscribe and do not cancel, the first charge is on ${formatBillingDate(trialSchedule.firstChargeAt, language)}.`,
                )}
              </p>
            )}
            {paid && periodEnd && (
              <p style={{ margin: 0, color: "var(--text-2)", lineHeight: 1.5 }}>
                {renewalCanceled
                  ? l(
                    `A renovação já está cancelada. Você continua com o Pro até ${formatBillingDate(periodEnd, language)} e não recebe outra cobrança.`,
                    `Renewal is already canceled. You keep Pro until ${formatBillingDate(periodEnd, language)} and will not be charged again.`,
                  )
                  : l(
                    `Próxima renovação: ${formatBillingDate(periodEnd, language)}. Se cancelar antes, você continua com o Pro até essa data.`,
                    `Next renewal: ${formatBillingDate(periodEnd, language)}. If you cancel before then, you keep Pro until that date.`,
                  )}
              </p>
            )}
            {subscription.source === "free" && (
              <p style={{ margin: 0, color: "var(--text-2)", lineHeight: 1.5 }}>
                {l("Você pode usar o plano gratuito. Se começar o teste, as datas aparecem acima antes de qualquer cobrança.", "You can keep using the free plan. If you start the trial, the dates appear above before any charge.")}
              </p>
            )}
          </section>
        )}

        {trialPhase(subscription.source, subscription.daysRemaining) === "ending" && (
          <section role="status" style={{ padding: 20, borderRadius: 20, background: "var(--phase-accent-soft)", border: "1.5px solid var(--phase-border)" }}>
            <strong>{l("Seus 14 dias grátis estão acabando", "Your 14 free days are ending")}</strong>
            <p style={{ color: "var(--text-2)" }}>{l(`Nada foi cobrado até aqui. O teste termina em ${formatBillingDate(trialSchedule.trialEndsAt, language)}. Para continuar, escolha um plano — o pagamento é na Cakto, por Pix, Pix Automático ou cartão.`, `Nothing has been charged so far. The trial ends on ${formatBillingDate(trialSchedule.trialEndsAt, language)}. To continue, choose a plan — payment is via Cakto, by Pix, automatic Pix or card.`)}</p>
            <div style={{ display: "grid", gap: 8 }}>
              <a href={CAKTO_MONTHLY_URL} style={{ padding: 14, borderRadius: 999, background: "var(--phase-accent-solid)", color: "#fff", fontWeight: 900, textAlign: "center", textDecoration: "none" }}>{l("Mensal · R$ 29,90/mês", "Monthly · R$ 29.90/month")}</a>
              <a href={CAKTO_ANNUAL_URL} style={{ padding: 14, borderRadius: 999, background: "#fff", color: "var(--text-1)", fontWeight: 900, textAlign: "center", textDecoration: "none", border: "1px solid var(--warm-border)" }}>{l("Anual · R$ 199/ano", "Annual · R$ 199/year")}</a>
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
              <a href={CAKTO_MONTHLY_URL} style={{ padding: 14, borderRadius: 999, background: "var(--phase-accent-solid)", color: "#fff", fontWeight: 900, textAlign: "center", textDecoration: "none" }}>{l("Mensal · R$ 29,90/mês na Cakto", "Monthly · R$ 29.90/month via Cakto")}</a>
              <a href={CAKTO_ANNUAL_URL} style={{ padding: 14, borderRadius: 999, background: "#fff", color: "var(--text-1)", fontWeight: 900, textAlign: "center", textDecoration: "none", border: "1px solid var(--warm-border)" }}>{l("Anual · R$ 199/ano na Cakto", "Annual · R$ 199/year via Cakto")}</a>
            </div>
            <button type="button" onClick={subscription.refresh} style={{ width: "100%", minHeight: 48, borderRadius: 999, border: "1px solid var(--warm-border)", background: "#fff", fontWeight: 800, cursor: "pointer" }}>
              {l("Verificar de novo", "Check again")}
            </button>
          </section>
        )}

        {paid && subscription.provider === "cakto" && subscription.plan !== "lifetime" && !renewalCanceled && (
          <section aria-label={l("Cancelar assinatura", "Cancel subscription")} style={{ display: "grid", gap: 10, padding: 18, borderRadius: 20, background: "#fff", border: "1px solid var(--warm-border)" }}>
            <strong>{l("Quer cancelar?", "Want to cancel?")}</strong>
            <p style={{ margin: 0, color: "var(--text-2)", lineHeight: 1.5 }}>
              {periodEnd
                ? l(
                  `Cancele a renovação aqui. Você continua com o Pro até ${formatBillingDate(periodEnd, language)} e não recebe a próxima cobrança.`,
                  `Cancel renewal here. You keep Pro until ${formatBillingDate(periodEnd, language)} and will not receive the next charge.`,
                )
                : l("Cancele a renovação aqui. Você continua com o Pro até o fim do período já pago e não recebe a próxima cobrança.", "Cancel renewal here. You keep Pro through the paid period and will not receive the next charge.")}
            </p>
            {!cancelConfirm ? (
              <button type="button" onClick={() => setCancelConfirm(true)} style={{ minHeight: 48, borderRadius: 999, border: "1px solid var(--warm-border)", background: "#fff", fontWeight: 800 }}>
                {l("Cancelar renovação", "Cancel renewal")}
              </button>
            ) : (
              <div role="alert" style={{ padding: 16, borderRadius: 16, background: "#fff", border: "1px solid var(--warm-border)" }}>
                <strong>{l("Confirmar cancelamento da renovação?", "Confirm renewal cancellation?")}</strong>
                <p>{periodEnd
                  ? l(`Você continua com o Pro até ${formatBillingDate(periodEnd, language)}. Depois disso, volta ao plano gratuito.`, `You keep Pro until ${formatBillingDate(periodEnd, language)}. After that, you return to the free plan.`)
                  : l("Você continua com o Pro até o fim do período já pago. Depois disso, volta ao plano gratuito.", "You keep Pro through the paid period. After that, you return to the free plan.")}</p>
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
            {cancelMessage === "error" && (
              <p role="alert" style={{ margin: 0, lineHeight: 1.5 }}>
                {l("Não consegui cancelar agora. Tente de novo ou fale com a gente em ", "Cancellation failed. Try again or contact us at ")}
                <a href={`mailto:support@airia.pro?subject=${encodeURIComponent(l("Cancelar assinatura Airia", "Cancel Airia subscription"))}`}>support@airia.pro</a>.
              </p>
            )}
          </section>
        )}

        {paid && subscription.provider !== "cakto" && subscription.plan !== "lifetime" && !renewalCanceled && (
          <section style={{ padding: 18, borderRadius: 20, background: "#fff", border: "1px solid var(--warm-border)", display: "grid", gap: 8 }}>
            <strong>{l("Quer cancelar?", "Want to cancel?")}</strong>
            <p style={{ margin: 0, color: "var(--text-2)", lineHeight: 1.5 }}>
              {l("Fale com a gente e cancelamos a renovação para você: ", "Contact us and we will cancel renewal for you: ")}
              <a href={`mailto:support@airia.pro?subject=${encodeURIComponent(l("Cancelar assinatura Airia", "Cancel Airia subscription"))}`}>support@airia.pro</a>.
            </p>
          </section>
        )}

        <button type="button" onClick={() => navigate("/home")} style={{ minHeight: 44, border: 0, background: "none", color: "var(--text-2)", fontWeight: 800, cursor: "pointer" }}>
          {paid || subscription.source === "trial" || subscription.source === "professional"
            ? l("Voltar para a tela inicial", "Back to home")
            : l("Continuar gratuitamente", "Continue for free")}
        </button>
      </div>
    </main>
  );
}
