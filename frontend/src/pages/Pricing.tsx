import { useEffect, useRef, useState } from "react";
import type { Stripe, StripeElements } from "@stripe/stripe-js";
import { Link, useNavigate, useSearchParams } from "react-router-dom";
import { ArrowLeft, Check, Loader2, Lock } from "lucide-react";
import { CARD_BRANDS, PaymentLogo, PaymentLogos, StripeBadge } from "../components/PaymentLogos";
import { SitePage } from "../components/Site";
import { Modal } from "../components/Modal";
import { api, formatNumber, money } from "../lib/api";
import { useI18n, type TKey } from "../lib/i18n";
import { useSession, type PlanInfo } from "../lib/session";

function features(p: PlanInfo, t: (k: TKey, v?: any) => string): string[] {
  if (p.id === "free") return [t("pricing.feat.standard"), t("pricing.feat.api"), t("pricing.feat.history"), t("pricing.feat.images"), t("pricing.feat.basicProjects"), t("pricing.feat.zipDownloads"), t("pricing.feat.preview"), t("pricing.feat.copy"), t("pricing.feat.basicUploads")];
  if (p.id === "pro") return [t("pricing.feat.priority"), t("pricing.feat.api"), t("pricing.feat.advancedProjects"), t("pricing.feat.zipDownloads"), t("pricing.feat.preview"), t("pricing.feat.images"), t("pricing.feat.zipUploads"), t("pricing.feat.voice"), t("pricing.feat.pinned")];
  if (p.id === "premium") return [t("pricing.feat.priority"), t("pricing.feat.api"), t("pricing.feat.advancedProjects"), t("pricing.feat.zipDownloads"), t("pricing.feat.preview"), t("pricing.feat.advancedUploads"), t("pricing.feat.voice"), t("pricing.feat.noAds"), t("pricing.feat.promo"), t("pricing.feat.team"), t("pricing.feat.invite", { n: p.maxTeamInvites })];
  return [t("pricing.feat.custom1"), t("pricing.feat.custom2"), t("pricing.feat.custom3"), t("pricing.feat.team")];
}

function period(hours: number, t: (k: TKey, v?: any) => string) {
  return hours % 24 === 0 && hours >= 48 ? t("pricing.days", { n: hours / 24 }) : t("pricing.hours", { n: hours });
}

let stripePromise: Promise<Stripe | null> | null = null;

function loadStripeOnce(key: string) {
  stripePromise ??= import("@stripe/stripe-js").then((m) => m.loadStripe(key));
  return stripePromise;
}

function cssVar(name: string, fallback: string) {
  const v = getComputedStyle(document.documentElement).getPropertyValue(name).trim();
  return v || fallback;
}

const brl = (cents: number, locale: string) => new Intl.NumberFormat(locale === "fr" ? "fr-FR" : "pt-BR", { style: "currency", currency: "BRL" }).format(cents / 100);

function StripeForm({ clientSecret, reference, amountLabel, publishableKey, onBack, onDone }: { clientSecret: string; reference: string; amountLabel: string; publishableKey: string; onBack: () => void; onDone: (status: string) => void }) {
  const { t, locale } = useI18n();
  const mount = useRef<HTMLDivElement>(null);
  const stripeRef = useRef<Stripe | null>(null);
  const elementsRef = useRef<StripeElements | null>(null);
  const [ready, setReady] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  useEffect(() => {
    let alive = true;
    let element: { destroy: () => void } | null = null;
    void (async () => {
      const stripe = await loadStripeOnce(publishableKey).catch(() => null);
      if (!alive) return;
      if (!stripe || !mount.current) {
        setError(t("pricing.stripeLoadFailed"));
        return;
      }
      const elements = stripe.elements({
        clientSecret,
        locale: locale === "fr" ? "fr" : "en",
        appearance: {
          theme: "night",
          variables: {
            colorPrimary: cssVar("--primary", "#FAFAFA"),
            colorBackground: cssVar("--surface-secondary", "#18181B"),
            colorText: cssVar("--text-primary", "#FAFAFA"),
            colorTextSecondary: cssVar("--text-secondary", "#A1A1AA"),
            colorDanger: cssVar("--error", "#EF4444"),
            fontFamily: "Inter, system-ui, -apple-system, Segoe UI, Roboto, sans-serif",
            borderRadius: "10px",
            spacingUnit: "4px"
          },
          rules: {
            ".Input": { border: `1px solid ${cssVar("--border", "#27272A")}`, boxShadow: "none" },
            ".Tab": { border: `1px solid ${cssVar("--border", "#27272A")}`, boxShadow: "none" },
            ".Tab--selected": { borderColor: cssVar("--primary", "#FAFAFA") }
          }
        }
      });
      const payment = elements.create("payment", { layout: { type: "tabs", defaultCollapsed: false }, wallets: { applePay: "auto", googlePay: "auto" } });
      payment.on("ready", () => alive && setReady(true));
      payment.mount(mount.current);
      element = payment;
      stripeRef.current = stripe;
      elementsRef.current = elements;
    })();
    return () => {
      alive = false;
      element?.destroy();
    };
  }, [clientSecret, publishableKey]);
  const pay = async () => {
    const stripe = stripeRef.current;
    const elements = elementsRef.current;
    if (!stripe || !elements) return;
    setBusy(true);
    setError("");
    const submitted = await elements.submit();
    if (submitted.error) {
      setError(submitted.error.message || t("pricing.paymentFailed"));
      setBusy(false);
      return;
    }
    const returnUrl = `${window.location.origin}/app/billing?checkout=success&provider=stripe&subscription_id=${encodeURIComponent(reference)}`;
    const result = await stripe.confirmPayment({ elements, clientSecret, confirmParams: { return_url: returnUrl }, redirect: "if_required" });
    if (result.error) {
      setError(result.error.message || t("pricing.paymentFailed"));
      setBusy(false);
      return;
    }
    onDone(result.paymentIntent?.status || "succeeded");
  };
  return (
    <div className="stack" style={{ gap: 16 }}>
      <button type="button" className="btn ghost sm pay-back" onClick={onBack} disabled={busy}>
        <ArrowLeft size={14} /> {t("pricing.changeMethod")}
      </button>
      <div ref={mount} className="pay-element" />
      {!ready && !error && (
        <div className="pay-element-loading">
          <Loader2 size={16} className="spin" /> {t("pricing.loadingPayment")}
        </div>
      )}
      {error && <div className="alert error">{error}</div>}
      <button className="btn primary block" onClick={pay} disabled={!ready || busy}>
        {busy ? <Loader2 size={15} className="spin" /> : <Lock size={14} />} {t("pricing.payNow", { amount: amountLabel })}
      </button>
      <div className="pay-trust">
        <Lock size={14} />
        <span>{t("pricing.secure", { provider: "Stripe" })}</span>
        <span className="pay-powered"><StripeBadge /> Stripe</span>
      </div>
    </div>
  );
}

function Checkout({ plan, onClose }: { plan: PlanInfo; onClose: () => void }) {
  const { t, locale, errorText } = useI18n();
  const { config } = useSession();
  const navigate = useNavigate();
  const providers = (["stripe", "paypal", "brl"] as const).filter((p) => (p === "brl" ? Boolean(config?.payments.brl) : config?.payments[p]));
  const [provider, setProvider] = useState<"stripe" | "paypal" | "brl">(providers[0] || "stripe");
  const [quote, setQuote] = useState<{ brlCents: number; rate: number; days: number } | null>(null);
  const [quoteError, setQuoteError] = useState("");
  const [code, setCode] = useState("");
  const [promo, setPromo] = useState<{ code: string; discountCents: number; finalCents: number } | null>(null);
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const [intent, setIntent] = useState<{ clientSecret: string; reference: string; amountLabel: string } | null>(null);
  const price = Math.round(plan.priceUsd * 100);
  const publishableKey = config?.payments.stripePublishableKey || "";
  const apply = async () => {
    setError("");
    try {
      setPromo(await api.post("/api/billing/promo/validate", { code, plan: plan.id }));
    } catch (e) {
      setPromo(null);
      setError(errorText(e));
    }
  };
  useEffect(() => {
    if (provider !== "brl") return;
    let alive = true;
    setQuoteError("");
    api
      .post("/api/billing/brl/quote", { plan: plan.id, promoCode: promo?.code })
      .then((q) => alive && setQuote(q))
      .catch((e) => {
        if (!alive) return;
        setQuote(null);
        setQuoteError(errorText(e));
      });
    return () => {
      alive = false;
    };
  }, [provider, promo?.code, plan.id]);
  const done = (reference: string, status = "succeeded") => {
    onClose();
    navigate(`/app/billing?checkout=success&provider=stripe&subscription_id=${encodeURIComponent(reference)}${status !== "succeeded" && status !== "active" ? "&pending=1" : ""}`);
  };
  const go = async () => {
    setBusy(true);
    setError("");
    try {
      if (provider === "brl") {
        const r = await api.post("/api/billing/brl/intent", { plan: plan.id, promoCode: promo?.code });
        setIntent({ clientSecret: r.clientSecret, reference: r.paymentIntentId, amountLabel: brl(r.amountBrlCents, locale) });
        setBusy(false);
        return;
      }
      if (provider === "stripe" && publishableKey) {
        const r = await api.post("/api/billing/stripe/intent", { plan: plan.id, promoCode: promo?.code });
        if (r.active || !r.clientSecret) return done(r.subscriptionId);
        setIntent({ clientSecret: r.clientSecret, reference: r.subscriptionId, amountLabel: money(r.amountCents, locale) });
        setBusy(false);
        return;
      }
      const r = await api.post("/api/billing/checkout", { plan: plan.id, provider, promoCode: promo?.code });
      if (r.url) window.location.href = r.url;
    } catch (e) {
      setError(errorText(e));
      setBusy(false);
    }
  };
  const name = t(`plan.${plan.id}` as TKey);
  return (
    <Modal
      open
      onClose={onClose}
      title={t("pricing.checkoutTitle", { plan: name })}
      footer={
        providers.length && !intent ? (
          <button className="btn primary block" onClick={go} disabled={busy || (provider === "brl" && !quote)}>
            {busy && <Loader2 size={15} className="spin" />} {t("pricing.checkout")}
          </button>
        ) : undefined
      }
    >
      {!providers.length ? (
        <div className="alert info">{t("pricing.noProviders")} <a className="link" href={`mailto:${config?.app.email}`}>{config?.app.email}</a></div>
      ) : intent ? (
        <StripeForm clientSecret={intent.clientSecret} reference={intent.reference} amountLabel={intent.amountLabel} publishableKey={publishableKey} onBack={() => setIntent(null)} onDone={(status) => done(intent.reference, status)} />
      ) : (
        <div className="stack" style={{ gap: 18 }}>
          <div className="field">
            <span>{t("pricing.payWith")}</span>
            <div className="pay-options">
              {providers.map((p) => (
                <button key={p} type="button" className={`pay-option ${provider === p ? "active" : ""}`} aria-pressed={provider === p} onClick={() => setProvider(p)}>
                  <span className="pay-radio" />
                  <span className="pay-option-body">
                    <strong>{p === "stripe" ? t("pricing.cardWallets") : p === "brl" ? (config?.payments.brl?.methods || []).map((m) => (m === "pix" ? "Pix" : "Boleto")).join(" · ") : "PayPal"}</strong>
                    {p === "stripe" ? <PaymentLogos brands={CARD_BRANDS} /> : p === "brl" ? <PaymentLogos brands={config?.payments.brl?.methods || []} /> : <PaymentLogos brands={["paypal"]} />}
                    {p === "brl" && <small className="dim">{t("pricing.brlNote", { days: config?.payments.brl?.days ?? 30 })}</small>}
                  </span>
                </button>
              ))}
            </div>
          </div>
          {plan.promoEligible && (
            <div className="field">
              <span>{t("pricing.promo")} <span className="dim">({t("common.optional")})</span></span>
              <div className="row">
                <input className="input mono" value={code} onChange={(e) => setCode(e.target.value.toUpperCase())} placeholder="CODE" maxLength={40} />
                <button className="btn" onClick={apply} disabled={!code.trim()}>{t("pricing.apply")}</button>
              </div>
              <small>{t("pricing.promoNote")}</small>
            </div>
          )}
          <dl className="kv" style={{ padding: 14, border: "1px solid var(--border)", borderRadius: 10 }}>
            <dt>{name}</dt>
            <dd style={{ textAlign: "right" }}>{money(price, locale)}</dd>
            {promo && (
              <>
                <dt>{t("pricing.discount")} · <span className="mono">{promo.code}</span></dt>
                <dd style={{ textAlign: "right", color: "var(--success)" }}>−{money(promo.discountCents, locale)}</dd>
              </>
            )}
            <dt style={{ color: "var(--text-primary)", fontWeight: 600 }}>{t("pricing.total")}</dt>
            <dd style={{ textAlign: "right", fontWeight: 650 }}>{money(promo ? promo.finalCents : price, locale)}</dd>
          </dl>
          {provider === "brl" ? (
            quote ? (
              <div className="pay-brl">
                <div className="pay-brl-row">
                  <span>{t("pricing.brlTotal")}</span>
                  <strong>{brl(quote.brlCents, locale)}</strong>
                </div>
                <small className="dim">{t("pricing.brlRate", { rate: quote.rate.toLocaleString(locale === "fr" ? "fr-FR" : "en-US", { maximumFractionDigits: 4 }), days: quote.days })}</small>
              </div>
            ) : quoteError ? (
              <div className="alert error">{quoteError}</div>
            ) : (
              <div className="pay-element-loading"><Loader2 size={14} className="spin" /> {t("pricing.brlLoading")}</div>
            )
          ) : (
            promo && <small className="dim">{t("pricing.then", { price: money(price, locale) })}</small>
          )}
          {error && <div className="alert error">{error}</div>}
          <div className="pay-trust">
            <Lock size={14} />
            <span>{t("pricing.secure", { provider: provider === "paypal" ? "PayPal" : "Stripe" })}</span>
            {provider !== "paypal" ? <span className="pay-powered"><StripeBadge /> Stripe</span> : <PaymentLogo brand="paypal" />}
          </div>
        </div>
      )}
    </Modal>
  );
}

export function PlanGrid({ inApp }: { inApp?: boolean }) {
  const { t, locale } = useI18n();
  const { config, user } = useSession();
  const navigate = useNavigate();
  const [checkout, setCheckout] = useState<PlanInfo | null>(null);
  const [params] = useSearchParams();
  useEffect(() => {
    const want = params.get("plan");
    const p = config?.plans.find((x) => x.id === want);
    if (user && p && (p.id === "pro" || p.id === "premium") && user.plan !== p.id) setCheckout(p);
  }, [params, config, user]);
  if (!config) return null;
  const order = ["free", "pro", "premium", "custom"];
  const plans = [...config.plans].sort((a, b) => order.indexOf(a.id) - order.indexOf(b.id));
  const choose = (p: PlanInfo) => {
    if (!user) return navigate(`/register?next=${encodeURIComponent(`/app/pricing?plan=${p.id}`)}`);
    if (!user.emailVerified) return navigate("/verify-email");
    setCheckout(p);
  };
  return (
    <>
      <div className="plans">
        {plans.map((p) => {
          const current = user?.plan === p.id;
          return (
            <div key={p.id} className={`plan ${p.id === "premium" ? "featured" : ""}`}>
              {p.id === "premium" && <span className="badge primary ribbon">{t("pricing.popular")}</span>}
              <h3>{t(`plan.${p.id}` as TKey)}</h3>
              <div className="price">
                {p.id === "custom" ? <span style={{ fontSize: 26 }}>{t("pricing.contact")}</span> : <>{money(p.priceUsd * 100, locale).replace(/\.00$/, "").replace(/,00\s/, " ")}<small>{t("pricing.month")}</small></>}
              </div>
              <div className="allow">{p.id !== "custom" && t("pricing.tokensEvery", { n: formatNumber(p.tokenLimit, locale), period: period(p.resetHours, t) })}</div>
              <ul>
                {features(p, t).map((f) => (
                  <li key={f}><Check size={14} /> {f}</li>
                ))}
              </ul>
              {p.id === "custom" ? (
                <a className="btn block" href={`mailto:${config.app.email}?subject=OBSYDIA%20AI%20Custom%20plan`}>{t("pricing.contact")}</a>
              ) : current ? (
                <button className="btn block" disabled>{t("pricing.current")}</button>
              ) : p.id === "free" ? (
                <Link className="btn block" to={user ? "/app" : "/register"}>{t("pricing.getStarted")}</Link>
              ) : (
                <button className={`btn block ${p.id === "premium" ? "primary" : ""}`} onClick={() => choose(p)}>
                  {t("pricing.choose", { plan: t(`plan.${p.id}` as TKey) })}
                </button>
              )}
            </div>
          );
        })}
      </div>
      {(config.payments.stripe || config.payments.paypal) && (
        <div className="pay-accepted">
          <span className="dim"><Lock size={13} /> {t("pricing.accepted")}</span>
          <PaymentLogos brands={[...(config.payments.stripe ? CARD_BRANDS : []), ...(config.payments.paypal ? (["paypal"] as const) : []), ...(config.payments.brl?.methods || [])]} />
        </div>
      )}
      {checkout && <Checkout plan={checkout} onClose={() => setCheckout(null)} />}
      {inApp && null}
    </>
  );
}

export function PricingPublic() {
  const { t } = useI18n();
  return (
    <SitePage>
      <section className="section" style={{ borderBottom: 0 }}>
        <div className="container">
          <div className="section-head">
            <div>
              <span className="eyebrow">{t("nav.pricing")}</span>
              <h2>{t("pricing.title")}</h2>
            </div>
            <p>{t("pricing.sub")}</p>
          </div>
          <PlanGrid />
        </div>
      </section>
    </SitePage>
  );
}

export function PricingApp() {
  const { t } = useI18n();
  return (
    <div className="content">
      <div className="page" style={{ maxWidth: 1240 }}>
        <div className="page-head has-toggle-pad">
          <div>
            <h1>{t("pricing.title")}</h1>
            <p>{t("pricing.sub")}</p>
          </div>
        </div>
        <PlanGrid inApp />
      </div>
    </div>
  );
}
