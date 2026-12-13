"use client";

import Link from "next/link";
import { useSearchParams } from "next/navigation";
import { Suspense, useCallback, useEffect, useState } from "react";
import AuthCard, { Spinner } from "@/components/AuthCard";
import { AddressDialog } from "@/components/dash/forms";
import * as api from "@/lib/api";
import { useAuth } from "@/lib/auth";
import { type Text, useI18n } from "@/lib/i18n";

const ASKS: Record<string, Text> = {
  full: "your address and phone number",
  delivery: "your address",
  zone: "your city and postcode",
  verify: "your country",
};
const SCOPE_TEXT: Record<string, { shared: Text; withheld: Text }> = {
  verify: { shared: "Country", withheld: "Street, city, postcode, phone" },
  zone: { shared: "City, postcode, country", withheld: "Street, phone" },
  delivery: { shared: "Street, city, postcode, country", withheld: "Phone" },
  full: { shared: "Street, city, postcode, country, phone", withheld: "Nothing" },
};

type Mine = { addresses: api.Address[]; answer: api.Share | null; own: boolean };

const line = (a: api.Address) => [a.line1, a.post_code, a.city, a.country].filter(Boolean).join(", ");

function RequestContent() {
  const { t, rich } = useI18n();
  const linkToken = useSearchParams().get("t");
  const { user, token, loading: authLoading } = useAuth();
  const [link, setLink] = useState<api.RequestLink | null>(null);
  const [missing, setMissing] = useState(false);
  const [mine, setMine] = useState<Mine | null>(null);
  const [addressId, setAddressId] = useState("");
  const [adding, setAdding] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [done, setDone] = useState(false);

  useEffect(() => {
    if (!linkToken) return;
    api.getRequestLink(linkToken).then(setLink).catch(() => setMissing(true));
  }, [linkToken]);

  const verified = Boolean(user?.email_verified);
  const loadMine = useCallback(async () => {
    if (!token || !link || !verified) return;
    try {
      const [addresses, shares, requests] = await Promise.all([api.listAddresses(token), api.listShares(token), api.listRequests(token)]);
      const answer = (shares ?? []).find((s) => s.request_id === link.id && s.active) ?? null;
      setMine({ addresses: addresses ?? [], answer, own: (requests ?? []).some((r) => r.id === link.id) });
      setAddressId((current) => current || answer?.address_id || addresses?.[0]?.id || "");
    } catch {
      setError(t("Your addresses could not be loaded. Reload the page to try again."));
    }
  }, [token, link, verified]);
  useEffect(() => {
    loadMine();
  }, [loadMine]);

  if (!linkToken)
    return (
      <>
        <h1 className="text-xl font-extrabold">{t("No request in this link")}</h1>
        <p className="mt-2 text-fg-2">{t("This page answers a request for an address. Ask the sender for the full link.")}</p>
      </>
    );
  if (missing)
    return (
      <>
        <h1 className="text-xl font-extrabold">{t("This request no longer exists")}</h1>
        <p className="mt-2 text-fg-2">{t("The person who asked has deleted it, or the link is incomplete. Nothing was shared.")}</p>
      </>
    );
  if (!link || authLoading) return <Spinner label={t("Loading the request…")} />;

  const who = link.requester_name || t("Someone");
  const text = SCOPE_TEXT[link.scope] ?? SCOPE_TEXT.delivery;
  const back = typeof window === "undefined" ? "" : encodeURIComponent(window.location.href);

  const share = async () => {
    if (!token || !addressId) return;
    setBusy(true);
    setError("");
    try {
      await api.answerRequest(token, linkToken, addressId);
      setDone(true);
      await loadMine();
    } catch (err) {
      const m = err instanceof Error ? err.message : "";
      setError(
        m.includes("cannot take more answers")
          ? t("This request has reached the number of answers {who} can receive. Nothing was shared. Let {who} know.", { who })
          : m.includes("closed")
            ? t("This request was closed a moment ago. Nothing was shared.")
            : t("The address could not be shared. Try again."),
      );
    }
    setBusy(false);
  };

  const shared = mine?.answer ? mine.addresses.find((a) => a.id === mine.answer?.address_id) : undefined;

  let body: React.ReactNode;
  if (!user || !token) {
    body = link.open ? (
      <>
        <p className="text-sm text-fg-2">
          {t("You answer from your own AddrPass account. Your address stays in your account, and {who} gets permission to read it.", { who })}
        </p>
        <div className="flex flex-wrap gap-2">
          <Link href={`/register?return=${back}`} className="btn flex-1">{t("Create an account")}</Link>
          <Link href={`/login?return=${back}`} className="btn btn-quiet flex-1">{t("Sign in")}</Link>
        </div>
      </>
    ) : (
      <p className="rounded-xl bg-warn-bg px-3 py-2.5 text-sm font-semibold text-warn">{t("This request is closed. It takes no new answers.")}</p>
    );
  } else if (!verified) {
    body = (
      <>
        <p className="text-sm text-fg-2">{t("Confirm your email address first. You come back to this request afterwards.")}</p>
        <Link href={`/verify?return=${back}`} className="btn">{t("Confirm email")}</Link>
      </>
    );
  } else if (!mine) {
    body = error ? <p role="alert" className="notice-err">{error}</p> : <Spinner label={t("Loading your addresses…")} />;
  } else if (mine.own) {
    body = (
      <>
        <p className="text-sm text-fg-2">{t("This is your own request. Send this page's link to the people you are asking.")}</p>
        <Link href="/dashboard/requests" className="btn">{t("See the answers")}</Link>
      </>
    );
  } else if (!link.open && !mine.answer) {
    body = <p className="rounded-xl bg-warn-bg px-3 py-2.5 text-sm font-semibold text-warn">{t("This request is closed. It takes no new answers.")}</p>;
  } else {
    const changed = Boolean(mine.answer) && addressId !== mine.answer?.address_id;
    body = (
      <>
        {mine.answer && (
          <p role="status" className="rounded-xl bg-live-bg px-3 py-2.5 text-sm font-semibold text-live">
            {done ? `${t("Shared.")} ` : ""}
            {shared?.label ? t('{who} can read "{label}".', { who, label: shared.label }) : t("{who} can read your address.", { who })}{" "}
            {rich("To stop that, revoke the pass under {passes}.", { passes: <Link href="/dashboard/passes" className="underline">{t("Passes")}</Link> })}
          </p>
        )}
        {error && <p role="alert" className="notice-err">{error}</p>}
        {mine.addresses.length === 0 ? (
          <>
            <p className="text-sm text-fg-2">{t("No address is stored in your account yet.")}</p>
            <button type="button" className="btn" onClick={() => setAdding(true)}>{t("Add your address")}</button>
          </>
        ) : (
          link.open && (
            <>
              <fieldset className="flex flex-col gap-2">
                <legend className="mb-2 text-sm font-bold">{mine.answer ? t("Address shared") : t("Address to share")}</legend>
                {mine.addresses.map((a) => (
                  <label key={a.id} className={`flex cursor-pointer items-start gap-3 rounded-xl border p-3.5 ${addressId === a.id ? "border-ink bg-surface-2" : "border-line"}`}>
                    <input type="radio" name="address" className="mt-1 h-4 w-4 accent-ink" checked={addressId === a.id} onChange={() => setAddressId(a.id)} />
                    <span>
                      <span className="block font-bold">{a.label || t("Address")}</span>
                      <span className="block text-sm text-fg-2">{line(a)}</span>
                    </span>
                  </label>
                ))}
              </fieldset>
              <button type="button" className="min-h-11 self-start text-sm font-bold text-deep underline" onClick={() => setAdding(true)}>{t("Add another address")}</button>
              {(!mine.answer || changed) && (
                <button type="button" className="btn" onClick={share} disabled={busy || !addressId}>
                  {busy ? t("Sharing…") : mine.answer ? t("Share this address instead") : t("Share with {who}", { who })}
                </button>
              )}
            </>
          )
        )}
      </>
    );
  }

  return (
    <div className="flex flex-col gap-5">
      <header className="flex flex-col gap-1">
        <span className="label text-deep">{t("Address request")}</span>
        <h1 className="text-[22px] font-extrabold leading-tight tracking-tight">
          {t("{who} asks for {what}", { who, what: t(ASKS[link.scope] ?? "your address") })}
        </h1>
        <p className="font-bold">{link.title}</p>
        {link.note && <p className="text-fg-2">{link.note}</p>}
        <p className="text-sm text-fg-2">
          {t("Asked by {who}", { who })}
          {link.requester_email ? ` (${link.requester_email})` : ""}
          {user ? ` · ${t("You are signed in as {email}", { email: user.email })}` : ""}
        </p>
      </header>

      <dl className="rounded-xl border border-line text-sm">
        {[
          [t("Shared"), t(text.shared)],
          [t("Withheld"), t(text.withheld)],
          [t("Who can read it"), t("Only {who}, signed in. There is no link that others could open.", { who })],
          [t("What they can do"), t("Read it and copy it, for example to print labels. Each read is recorded for you.")],
          [t("Your control"), t("Withdraw access at any time. If you move, change the address once and {who} sees the new one.", { who })],
        ].map(([k, v]) => (
          <div key={k} className="flex gap-4 border-b border-line-2 px-3.5 py-2.5 last:border-b-0">
            <dt className="w-32 flex-none font-bold">{k}</dt>
            <dd className="text-fg-2">{v}</dd>
          </div>
        ))}
      </dl>

      {body}

      {adding && (
        <AddressDialog
          onClose={() => setAdding(false)}
          onSaved={() => {
            setAddressId("");
            loadMine();
          }}
        />
      )}
    </div>
  );
}

export default function RequestPage() {
  const { t } = useI18n();
  return (
    <AuthCard wide>
      <Suspense fallback={<Spinner label={t("Loading…")} />}>
        <RequestContent />
      </Suspense>
    </AuthCard>
  );
}
