"use client";

import { useRouter, useSearchParams } from "next/navigation";
import { Suspense, useEffect, useState } from "react";
import AuthCard, { Spinner } from "@/components/AuthCard";
import { API_URL } from "@/lib/api";
import { useAuth } from "@/lib/auth";
import { type Text, useI18n } from "@/lib/i18n";

type ConsentData = {
  app: { name: string; logo_url: string };
  addresses: { id: string; label: string; line1: string; city: string; country: string }[];
  scope: string;
  state: string;
};

// Narrowest first. The owner may narrow a request, never widen it.
const SCOPES = ["verify", "zone", "delivery", "full"] as const;
const SCOPE_TEXT: Record<string, { name: Text; shared: Text; withheld: Text }> = {
  verify: { name: "Country", shared: "Country", withheld: "Street, city, postcode, phone" },
  zone: { name: "Delivery zone", shared: "City, postcode, country", withheld: "Street, phone" },
  delivery: { name: "Delivery address", shared: "Street, city, postcode, country", withheld: "Phone" },
  full: { name: "Full address", shared: "Street, city, postcode, country, phone", withheld: "Nothing" },
};

const REQUESTS: Record<string, Text> = {
  full: "{app} requests your full address",
  delivery: "{app} requests a delivery address",
  zone: "{app} requests your delivery zone",
  verify: "{app} requests your country",
};

/** Origin of the app's redirect URI: the only window allowed to receive the code. */
function originOf(uri: string): string | null {
  try {
    const u = new URL(uri);
    return u.protocol === "https:" || u.hostname === "localhost" || u.hostname === "127.0.0.1" ? u.origin : null;
  } catch {
    return null;
  }
}

function ConsentContent() {
  const { t, rich, failure } = useI18n();
  const params = useSearchParams();
  const router = useRouter();
  const { token, user, loading: authLoading } = useAuth();

  const clientId = params.get("client_id") || "";
  const redirectUri = params.get("redirect_uri") || "";
  const requested = SCOPES.includes(params.get("scope") as (typeof SCOPES)[number]) ? (params.get("scope") as string) : "delivery";
  const state = params.get("state") || "";

  const [data, setData] = useState<ConsentData | null>(null);
  const [addressId, setAddressId] = useState("");
  const [scope, setScope] = useState(requested);
  const [loading, setLoading] = useState(true);
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState("");
  const [refusal, setRefusal] = useState<Error | null>(null);

  useEffect(() => {
    if (authLoading) return;
    if (!user || !token) {
      router.push(`/login?return=${encodeURIComponent(window.location.href)}`);
      return;
    }
    if (!user.email_verified) {
      router.push(`/verify?return=${encodeURIComponent(window.location.href)}`);
      return;
    }
    const q = new URLSearchParams({ client_id: clientId, redirect_uri: redirectUri, scope: requested, state });
    fetch(`${API_URL}/api/v1/oauth/authorize?${q}`, { headers: { Authorization: `Bearer ${token}` } })
      .then((r) => {
        if (!r.ok) throw new Error("This request is not valid. The application or its redirect address was not recognised.");
        return r.json();
      })
      .then((d: ConsentData) => {
        setData(d);
        if (d.addresses.length > 0) setAddressId(d.addresses[0].id);
      })
      .catch((e: Error) => setRefusal(e))
      .finally(() => setLoading(false));
  }, [authLoading, user, token, clientId, redirectUri, requested, state, router]);

  const finish = (message: Record<string, string>, fallbackUrl: string) => {
    const target = originOf(redirectUri);
    if (window.opener && target) {
      window.opener.postMessage(message, target);
      window.close();
    } else {
      window.location.href = fallbackUrl;
    }
  };

  const approve = async () => {
    if (!token || !addressId) return;
    setSubmitting(true);
    setError("");
    try {
      const res = await fetch(`${API_URL}/api/v1/oauth/consent`, {
        method: "POST",
        headers: { "Content-Type": "application/json", Authorization: `Bearer ${token}` },
        body: JSON.stringify({ client_id: clientId, redirect_uri: redirectUri, scope, state, address_id: addressId }),
      });
      if (!res.ok) {
        const err = await res.json().catch(() => ({}));
        throw new Error(err.error);
      }
      const result = await res.json();
      finish({ code: result.code, state }, result.redirect_url);
    } catch (e: unknown) {
      setError(failure(e, "The address could not be shared."));
      setSubmitting(false);
    }
  };

  const deny = () => {
    const sep = redirectUri.includes("?") ? "&" : "?";
    finish({ error: "access_denied", state }, `${redirectUri}${sep}error=access_denied${state ? `&state=${encodeURIComponent(state)}` : ""}`);
  };

  if (authLoading || loading) return <Spinner label={t("Loading the request…")} />;

  if (!data)
    return (
      <>
        <h1 className="text-xl font-extrabold">{t("Request not valid")}</h1>
        <p role="alert" className="notice-err mt-3">{failure(refusal, "This request is not valid. The application or its redirect address was not recognised.")}</p>
      </>
    );

  const allowed = SCOPES.slice(0, SCOPES.indexOf(requested as (typeof SCOPES)[number]) + 1);
  const text = SCOPE_TEXT[scope];

  return (
    <div className="flex flex-col gap-5">
      <header className="flex flex-col gap-1">
        <span className="label text-deep">{t("Address request")}</span>
        <h1 className="text-[22px] font-extrabold leading-tight tracking-tight">
          {t(REQUESTS[requested], { app: data.app.name })}
        </h1>
        <p className="text-sm text-fg-2">{t("Signed in as {email}", { email: user?.email ?? "" })}</p>
      </header>

      {error && <p role="alert" className="notice-err">{error}</p>}

      {data.addresses.length === 0 ? (
        <p className="rounded-xl bg-warn-bg px-3 py-2.5 text-sm font-semibold text-warn">
          {rich("No address is stored yet. Add one in the {dashboard}, then return to this request.", { dashboard: <a className="underline" href="/dashboard/">{t("dashboard")}</a> })}
        </p>
      ) : (
        <fieldset className="flex flex-col gap-2">
          <legend className="mb-2 text-sm font-bold">{t("Address")}</legend>
          {data.addresses.map((a) => (
            <label key={a.id} className={`flex cursor-pointer items-start gap-3 rounded-xl border p-3.5 ${addressId === a.id ? "border-ink bg-surface-2" : "border-line"}`}>
              <input type="radio" name="address" className="mt-1 h-4 w-4 accent-ink" checked={addressId === a.id} onChange={() => setAddressId(a.id)} />
              <span>
                <span className="block font-bold">{a.label || t("Address")}</span>
                <span className="block text-sm text-fg-2">{[a.line1, a.city, a.country].filter(Boolean).join(", ")}</span>
              </span>
            </label>
          ))}
        </fieldset>
      )}

      {allowed.length > 1 && (
        <label className="field">
          {t("Share")}
          <select className="input" value={scope} onChange={(e) => setScope(e.target.value)}>
            {allowed.map((s) => (
              <option key={s} value={s}>
                {t(SCOPE_TEXT[s].name)}
                {s === requested ? ` ${t("(requested)")}` : ""}
              </option>
            ))}
          </select>
        </label>
      )}

      <dl className="rounded-xl border border-line text-sm">
        {[
          [t("Shared"), t(text.shared)],
          [t("Withheld"), t(text.withheld)],
          [t("Stored by them"), t("A token. Not the address.")],
          [t("Control"), t("Revoke at any time in the dashboard.")],
        ].map(([k, v]) => (
          <div key={k} className="flex gap-4 border-b border-line-2 px-3.5 py-2.5 last:border-b-0">
            <dt className="w-28 flex-none font-bold">{k}</dt>
            <dd className="text-fg-2">{v}</dd>
          </div>
        ))}
      </dl>

      <div className="flex flex-wrap gap-2">
        <button type="button" className="btn btn-quiet flex-1" onClick={deny} disabled={submitting}>
          {t("Decline")}
        </button>
        <button type="button" className="btn flex-1" onClick={approve} disabled={submitting || !addressId}>
          {submitting ? t("Sharing…") : t("Share address")}
        </button>
      </div>
    </div>
  );
}

export default function AuthorizePage() {
  const { t } = useI18n();
  return (
    <AuthCard wide>
      <Suspense fallback={<Spinner label={t("Loading…")} />}>
        <ConsentContent />
      </Suspense>
    </AuthCard>
  );
}
