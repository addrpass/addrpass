"use client";

import Link from "next/link";
import { useEffect, useState } from "react";
import { Dialog, Loading, Meter, PageHead, useLoad } from "@/components/dash/ui";
import * as api from "@/lib/api";
import { useAuth } from "@/lib/auth";
import { type I18n, type Text, useI18n } from "@/lib/i18n";

function Profile() {
  const { t, failure, fmtDay } = useI18n();
  const { user, token, setAuth } = useAuth();
  const [name, setName] = useState(user?.name ?? "");
  const [state, setState] = useState<{ busy?: boolean; ok?: boolean; error?: string }>({});
  if (!user) return null;
  const save = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!token) return;
    setState({ busy: true });
    try {
      setAuth(token, await api.updateName(token, name.trim()));
      setState({ ok: true });
    } catch (err) {
      setState({ error: failure(err, "The name could not be saved.") });
    }
  };
  return (
    <section aria-labelledby="prof-h" className="panel flex flex-col gap-4 p-5">
      <h2 id="prof-h" className="text-lg font-extrabold">{t("Profile")}</h2>
      <form onSubmit={save} className="flex max-w-[460px] flex-col gap-3">
        {state.error && <p role="alert" className="notice-err">{state.error}</p>}
        <label className="field">{t("Name")}<input className="input" maxLength={100} autoComplete="name" value={name} onChange={(e) => { setName(e.target.value); setState({}); }} /></label>
        <div className="field">
          <span>{t("Email")}</span>
          <p className="flex flex-wrap items-center gap-2 font-medium">{user.email}<span className="status status-live">{t("Confirmed")}</span></p>
        </div>
        <p className="text-[13px] text-fg-3">{t("Member since {date}.", { date: fmtDay(user.created_at) })}</p>
        <div className="flex items-center gap-3">
          <button type="submit" className="btn" disabled={state.busy || name.trim() === user.name}>{state.busy ? t("Saving…") : t("Save name")}</button>
          {state.ok && <span role="status" className="text-sm font-semibold text-live">{t("Saved")}</span>}
        </div>
      </form>
    </section>
  );
}

function Password() {
  const { t, failure } = useI18n();
  const { token } = useAuth();
  const [cur, setCur] = useState("");
  const [next, setNext] = useState("");
  const [state, setState] = useState<{ busy?: boolean; ok?: boolean; error?: string }>({});
  const save = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!token) return;
    setState({ busy: true });
    try {
      await api.changePassword(token, cur, next);
      setCur("");
      setNext("");
      setState({ ok: true });
    } catch (err) {
      setState({ error: failure(err, "The password could not be changed.") });
    }
  };
  return (
    <section aria-labelledby="pw-h" className="panel flex flex-col gap-4 p-5">
      <h2 id="pw-h" className="text-lg font-extrabold">{t("Password")}</h2>
      <form onSubmit={save} className="flex max-w-[460px] flex-col gap-3">
        {state.error && <p role="alert" className="notice-err">{state.error}</p>}
        <label className="field">{t("Current password")}<input className="input" type="password" required autoComplete="current-password" value={cur} onChange={(e) => setCur(e.target.value)} /></label>
        <label className="field">{t("New password")}<input className="input" type="password" required minLength={8} maxLength={72} autoComplete="new-password" value={next} onChange={(e) => setNext(e.target.value)} /><span className="text-[13px] font-medium text-fg-3">{t("At least 8 characters.")}</span></label>
        <div className="flex items-center gap-3">
          <button type="submit" className="btn" disabled={state.busy}>{state.busy ? t("Changing…") : t("Change password")}</button>
          {state.ok && <span role="status" className="text-sm font-semibold text-live">{t("Password changed")}</span>}
        </div>
      </form>
    </section>
  );
}

const PAID: { plan: api.PaidPlan; name: string; month: number; year: number; what: Text }[] = [
  { plan: "pro", name: "Pro", month: 9, year: 90, what: "Unlimited addresses and passes, 1,000 reads a month, webhooks and API keys." },
  { plan: "business", name: "Business", month: 49, year: 490, what: "10,000 reads a month, checkout consent, carriers, labels and scans." },
];

/** What the payment provider says about the subscription, in one sentence. */
function subscriptionLine(sub: api.Subscription | undefined, { t, fmtDay }: I18n): string {
  if (!sub?.status || sub.status === "canceled" || sub.status === "incomplete_expired") return "";
  const until = sub.current_period_end ? fmtDay(sub.current_period_end) : "";
  const billed = sub.interval === "year" ? t("Billed yearly.") : sub.interval === "month" ? t("Billed monthly.") : "";
  if (sub.status === "past_due" || sub.status === "unpaid") return t("The last payment failed. Update your card under Manage billing to keep the plan.");
  if (sub.status === "incomplete") return t("The first payment has not gone through yet. Finish it under Manage billing.");
  if (sub.cancel_at_period_end) return until ? t("Cancelled. The plan stays until {date}, then the account returns to Free.", { date: until }) : t("Cancelled. The plan stays until the end of the paid period.");
  return [billed, until && t("Renews on {date}.", { date: until })].filter(Boolean).join(" ");
}

function Buy({ wanted, onError }: { wanted: string | null; onError: (m: string) => void }) {
  const { t, failure } = useI18n();
  const { token } = useAuth();
  const [period, setPeriod] = useState<"month" | "year">("month");
  const [busy, setBusy] = useState<string | null>(null);
  const buy = async (plan: api.PaidPlan) => {
    if (!token) return;
    setBusy(plan);
    try {
      const { url } = await api.startCheckout(token, plan, period);
      window.location.assign(url);
    } catch (err) {
      onError(failure(err, "The payment page could not be opened."));
      setBusy(null);
    }
  };
  return (
    <div className="flex flex-col gap-3 border-t border-line pt-4">
      <h3 className="font-extrabold">{t("Change plan")}</h3>
      <fieldset className="flex flex-wrap gap-x-5 gap-y-2">
        <legend className="sr-only">{t("How to pay")}</legend>
        <label className="flex min-h-11 items-center gap-2"><input type="radio" name="interval" checked={period === "month"} onChange={() => setPeriod("month")} /> {t("Monthly")}</label>
        <label className="flex min-h-11 items-center gap-2"><input type="radio" name="interval" checked={period === "year"} onChange={() => setPeriod("year")} /> {t("Yearly, two months free")}</label>
      </fieldset>
      <ul className="grid gap-3 [grid-template-columns:repeat(auto-fit,minmax(240px,1fr))]">
        {PAID.map((p) => (
          <li key={p.plan} className={`tile flex flex-col gap-2 p-4 ${wanted === p.plan ? "!border-2 !border-ink" : ""}`}>
            <p className="font-extrabold">{p.name} <span className="font-mono text-[15px] font-bold text-fg-2">{period === "year" ? t("${price} a year", { price: p.year }) : t("${price} a month", { price: p.month })}</span></p>
            <p className="flex-1 text-sm text-fg-2">{t(p.what)}</p>
            <button type="button" className={wanted === p.plan ? "btn" : "btn btn-quiet"} disabled={busy !== null} onClick={() => buy(p.plan)}>
              {busy === p.plan ? t("Opening the payment page…") : t("Get {plan}", { plan: p.name })}
            </button>
          </li>
        ))}
      </ul>
      <p className="text-sm text-fg-3">{t("Payment is handled by Stripe. Cancel at any time; the plan then stays until the end of the paid period.")}</p>
    </div>
  );
}

function Plan() {
  const i18n = useI18n();
  const { t, rich, failure } = i18n;
  const { token } = useAuth();
  // Read once: ?billing=success is where the payment page sends a buyer back,
  // ?buy=pro is where the pricing page sends a visitor who chose a plan.
  const [query] = useState(() => (typeof window === "undefined" ? new URLSearchParams() : new URLSearchParams(window.location.search)));
  const returned = query.get("billing") === "success";
  const wanted = query.get("buy");
  const { data, error, reload, setError } = useLoad((t) => (returned ? api.refreshBilling(t) : api.getUsage(t)), [returned]);
  const [waited, setWaited] = useState(0);
  const [opening, setOpening] = useState(false);
  const history = data?.history ?? [];
  const peak = Math.max(1, ...history.map((h) => h.resolutions));
  const paid = !!data && data.plan !== "free";

  // The payment can reach the server a moment after the buyer does.
  useEffect(() => {
    if (!returned || !data || paid || waited >= 6) return;
    const timer = window.setTimeout(() => { setWaited((n) => n + 1); reload(); }, 2000);
    return () => window.clearTimeout(timer);
  }, [returned, data, paid, waited, reload]);

  const manage = async () => {
    if (!token) return;
    setOpening(true);
    try {
      const { url } = await api.openBillingPortal(token);
      window.location.assign(url);
    } catch (err) {
      setError(failure(err, "The billing page could not be opened."));
      setOpening(false);
    }
  };

  const sub = data?.subscription;
  const line = subscriptionLine(sub, i18n);
  const running = !!sub?.status && !["canceled", "incomplete_expired"].includes(sub.status);
  return (
    <section aria-labelledby="plan-h" className="panel flex flex-col gap-4 p-5">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <h2 id="plan-h" className="text-lg font-extrabold">{t("Plan and usage")}</h2>
        <Link href="/pricing" className="inline-flex min-h-11 items-center text-sm font-bold text-deep underline">{t("Compare plans")}</Link>
      </div>
      {error && <p role="alert" className="notice-err">{error}</p>}
      {!data ? (
        <Loading />
      ) : (
        <>
          {returned && paid && <p role="status" className="text-sm font-semibold text-live">{t("Payment received. The plan is active.")}</p>}
          {returned && !paid && waited < 6 && <p role="status" className="text-sm font-semibold text-fg-2">{t("Waiting for the payment to be confirmed…")}</p>}
          {returned && !paid && waited >= 6 && <p role="alert" className="notice-err">{t("The payment is not confirmed yet. It can take a minute; reload this page. If you were charged and the plan does not change, write to support@addrpass.com.")}</p>}
          <p className="text-fg-2">
            {rich("You are on the {plan} plan.", { plan: <strong className="capitalize text-ink">{data.plan}</strong> })}{" "}
            {data.hard_limit ? t("When a limit is reached, new reads are refused until next month.") : t("Reads above the included amount are still served, at no extra charge.")}
            {line && <> {line}</>}
          </p>
          {data.billing_available && (running || sub?.has_customer) && (
            <div>
              <button type="button" className="btn btn-quiet" disabled={opening} onClick={manage}>{opening ? t("Opening…") : t("Manage billing")}</button>
              <p className="mt-2 text-sm text-fg-3">{t("Change plan or card, read invoices, or cancel. Opens Stripe.")}</p>
            </div>
          )}
          <div className="panel meters">
            <Meter label={t("Addresses")} used={data.addresses_used ?? 0} limit={data.addresses_limit ?? -1} />
            <Meter label={t("Passes")} used={data.shares_used ?? 0} limit={data.shares_limit ?? -1} />
            <Meter label={t("Reads in {month}", { month: data.month })} used={data.resolutions_used} limit={data.resolutions_limit} />
          </div>
          {history.length > 0 && (
            <table className="t max-w-[460px] text-sm">
              <caption className="label pb-2 text-left text-fg-3">{t("Reads per month")}</caption>
              <tbody>
                {history.map((h) => (
                  <tr key={h.month}>
                    <th scope="row" className="w-24 whitespace-nowrap font-mono text-[12.5px] font-medium">{h.month}</th>
                    <td><div aria-hidden="true" className="h-2 rounded-full bg-violet" style={{ width: `${Math.max(2, (h.resolutions / peak) * 100)}%` }} /></td>
                    <td className="w-14 text-right font-mono font-bold">{h.resolutions}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          )}
          {data.plan === "free" && !running && (data.billing_available
            ? <Buy wanted={wanted} onError={setError} />
            : wanted && <p className="notice-err" role="alert">{t("Paid plans cannot be bought here yet.")}</p>)}
        </>
      )}
    </section>
  );
}

function Danger() {
  const { t, failure } = useI18n();
  const { token } = useAuth();
  const [open, setOpen] = useState(false);
  const [password, setPassword] = useState("");
  const [state, setState] = useState<{ busy?: boolean; error?: string }>({});
  const remove = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!token) return;
    setState({ busy: true });
    try {
      await api.deleteAccount(token, password);
      // A full navigation: clearing the session in place would let the
      // dashboard guard redirect to the sign-in page first.
      localStorage.removeItem("addrpass_token");
      window.location.assign("/");
    } catch (err) {
      setState({ error: failure(err, "The account could not be deleted.") });
    }
  };
  return (
    <section aria-labelledby="del-h" className="panel flex flex-col items-start gap-3 border-[#f3c9c5] p-5">
      <h2 id="del-h" className="text-lg font-extrabold">{t("Delete account")}</h2>
      <p className="max-w-[600px] text-fg-2">{t("Deletes your addresses, passes, access logs, businesses, keys and webhooks. Every pass stops working at once, and a paid plan is cancelled. This cannot be undone.")}</p>
      <button type="button" className="btn btn-danger" onClick={() => setOpen(true)}>{t("Delete my account")}</button>
      {open && (
        <Dialog title={t("Delete your account?")} onClose={() => { setOpen(false); setPassword(""); setState({}); }}>
          <form onSubmit={remove} className="flex flex-col gap-3">
            {state.error && <p role="alert" className="notice-err">{state.error}</p>}
            <p className="text-fg-2">{t("Everything you stored is removed for good. Enter your password to confirm.")}</p>
            <label className="field">{t("Password")}<input className="input" type="password" required autoComplete="current-password" value={password} onChange={(e) => setPassword(e.target.value)} /></label>
            <div className="flex flex-wrap justify-end gap-2">
              <button type="button" className="btn btn-quiet" onClick={() => setOpen(false)}>{t("Cancel")}</button>
              <button type="submit" className="btn !bg-err" disabled={state.busy || !password}>{state.busy ? t("Deleting…") : t("Delete account")}</button>
            </div>
          </form>
        </Dialog>
      )}
    </section>
  );
}

export default function AccountPage() {
  const { t } = useI18n();
  return (
    <>
      <PageHead title={t("Account and plan")} />
      <Profile />
      <Plan />
      <Password />
      <Danger />
    </>
  );
}
