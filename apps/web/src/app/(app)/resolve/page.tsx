"use client";

import { useSearchParams } from "next/navigation";
import { Suspense, useCallback, useEffect, useState } from "react";
import AuthCard, { Spinner } from "@/components/AuthCard";
import { SCOPE_NAME } from "@/components/dash/ui";
import { resolvePass, type ResolveResult } from "@/lib/api";
import { type Text, useI18n } from "@/lib/i18n";

type State = { status: "loading" } | { status: "no_token" } | ResolveResult;

const SCOPE_NOTE: Record<string, Text> = {
  full: "Full address and phone.",
  delivery: "Delivery address. No phone number.",
  zone: "Delivery zone only. No street.",
  verify: "Country only.",
};

function ResolveContent() {
  const { t, known, failure, locale } = useI18n();
  const token = useSearchParams().get("t");
  const [state, setState] = useState<State>(token ? { status: "loading" } : { status: "no_token" });
  const [pin, setPin] = useState("");
  const [pinTried, setPinTried] = useState(false);
  const [copied, setCopied] = useState(false);

  const run = useCallback(
    async (pinValue?: string) => {
      if (!token) return;
      setState({ status: "loading" });
      setState(await resolvePass(token, pinValue));
    },
    [token],
  );

  useEffect(() => {
    run();
  }, [run]);

  if (state.status === "loading") return <Spinner label={t("Reading the pass…")} />;

  if (state.status === "no_token")
    return (
      <>
        <h1 className="text-xl font-extrabold">{t("No pass in this link")}</h1>
        <p className="mt-2 text-fg-2">{t("This page shows an address shared through an AddrPass link.")}</p>
      </>
    );

  if (state.status === "pin_required")
    return (
      <form
        onSubmit={(e) => {
          e.preventDefault();
          setPinTried(true);
          run(pin);
        }}
        className="flex flex-col gap-4"
      >
        <h1 className="text-xl font-extrabold">{t("This pass requires a PIN")}</h1>
        {pinTried && <p role="alert" className="notice-err">{t("The PIN was not accepted.")}</p>}
        <label className="field">
          {t("PIN")}
          <input className="input font-mono tracking-widest" inputMode="numeric" autoComplete="off" required autoFocus value={pin} onChange={(e) => setPin(e.target.value)} />
        </label>
        <button type="submit" className="btn">{t("Show address")}</button>
      </form>
    );

  if (state.status === "error")
    return (
      <>
        <h1 className="text-xl font-extrabold">{t("This pass cannot be read")}</h1>
        <p role="alert" className="notice-err mt-3">{failure(new Error(state.message), "This pass cannot be read.")}</p>
        <p className="mt-3 text-sm text-fg-2">{t("A pass stops working when it expires, reaches its access limit or is revoked by its owner.")}</p>
      </>
    );

  const a = state.address;
  const lines = [a.line1, a.line2, [a.post_code, a.city].filter(Boolean).join(" ") + (a.state ? `, ${a.state}` : ""), a.country, a.phone].filter((x): x is string => Boolean(x && x.trim()));
  const copy = async () => {
    try {
      await navigator.clipboard.writeText(lines.join("\n"));
      setCopied(true);
      setTimeout(() => setCopied(false), 2000);
    } catch {
      /* clipboard refused: the address is selectable on screen */
    }
  };

  return (
    <div className="flex flex-col gap-4">
      <div className="flex items-center justify-between gap-3">
        <h1 className="text-xl font-extrabold">{t("Shared address")}</h1>
        <span className="status status-live">{locale === "en" ? state.scope : known(SCOPE_NAME[state.scope] ?? state.scope)}</span>
      </div>
      <address className="rounded-xl border border-line bg-surface-2 p-4 text-[17px] font-semibold not-italic leading-relaxed">
        {lines.map((l) => (
          <span key={l} className="block">{l}</span>
        ))}
      </address>
      <p className="text-sm text-fg-2">{SCOPE_NOTE[state.scope] && t(SCOPE_NOTE[state.scope])}</p>
      <div className="flex flex-wrap gap-2">
        <button type="button" className="btn flex-1" onClick={copy}>
          {copied ? t("Copied") : t("Copy address")}
        </button>
        <a className="btn btn-quiet flex-1" href={`https://www.openstreetmap.org/search?query=${encodeURIComponent(lines.filter((l) => l !== a.phone).join(", "))}`} rel="noopener noreferrer" target="_blank">
          {t("Open in a map")}
        </a>
      </div>
      <p className="rounded-xl bg-warn-bg px-3 py-2.5 text-sm font-semibold text-warn">{t("This view was recorded. The owner sees the time and origin of each access.")}</p>
    </div>
  );
}

export default function ResolvePage() {
  const { t } = useI18n();
  return (
    <AuthCard>
      <Suspense fallback={<Spinner label={t("Loading…")} />}>
        <ResolveContent />
      </Suspense>
    </AuthCard>
  );
}
