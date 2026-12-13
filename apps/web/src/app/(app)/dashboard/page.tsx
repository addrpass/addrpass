"use client";

import Link from "next/link";
import { useState } from "react";
import { AddressDialog, PassDialog } from "@/components/dash/forms";
import { ActivityRow, Loading, Meter, PageHead, SCOPE_NAME, passStatus, readsText, useLoad } from "@/components/dash/ui";
import * as api from "@/lib/api";
import { useAuth } from "@/lib/auth";
import { useI18n } from "@/lib/i18n";

export default function OverviewPage() {
  const i18n = useI18n();
  const { t, count, known, fmtDay } = i18n;
  const { user } = useAuth();
  const { data, error, reload } = useLoad(async (t) => {
    const [addresses, shares, usage, activity] = await Promise.all([api.listAddresses(t), api.listShares(t), api.getUsage(t), api.listActivity(t, 6)]);
    return { addresses: addresses ?? [], shares: shares ?? [], usage, activity: activity ?? [] };
  });
  const [dialog, setDialog] = useState<null | "address" | "pass">(null);

  const first = user?.name?.trim().split(/\s+/)[0];
  const steps = data
    ? [
        { done: data.addresses.length > 0, title: t("Store an address"), body: t("It is encrypted before it is saved."), action: <button type="button" className="btn" onClick={() => setDialog("address")}>{t("Add an address")}</button> },
        { done: data.shares.length > 0, title: t("Issue a pass"), body: t("A pass is a link or QR code that shows only what its scope allows."), action: <button type="button" className="btn" disabled={data.addresses.length === 0} onClick={() => setDialog("pass")}>{t("Create a pass")}</button> },
        { done: data.shares.some((s) => s.access_count > 0), title: t("Hand it over"), body: t("Give the link to a shop or a courier. Each read appears in Activity."), action: <Link href="/dashboard/passes" className="btn btn-quiet">{t("Open passes")}</Link> },
      ]
    : [];
  const next = steps.findIndex((s) => !s.done);
  const byId = new Map(data?.addresses.map((a) => [a.id, a]));
  const shareAddr = new Map(data?.shares.map((s) => [s.id, byId.get(s.address_id)]));
  const nameOf = (s: api.Share) => byId.get(s.address_id)?.label || byId.get(s.address_id)?.line1 || t("Pass");
  const live = data?.shares.filter((s) => passStatus(s).live).length ?? 0;

  return (
    <>
      <PageHead title={first ? t("Welcome, {name}", { name: first }) : t("Overview")} lead={t("What you have stored, who can read it, and who did.")}>
        <button type="button" className="btn btn-quiet" onClick={() => setDialog("address")}>{t("New address")}</button>
        <button type="button" className="btn" disabled={!data || data.addresses.length === 0} onClick={() => setDialog("pass")}>{t("New pass")}</button>
      </PageHead>
      {error && <p role="alert" className="notice-err">{error}</p>}
      {!data ? (
        <Loading />
      ) : (
        <>
          {next !== -1 && (
            <section aria-labelledby="start-h" className="panel p-5">
              <h2 id="start-h" className="font-display text-xl font-extrabold tracking-tight">{t("Get started")}</h2>
              <ol className="mt-3 flex flex-col">
                {steps.map((s, i) => (
                  <li key={s.title} className="flex flex-wrap items-center gap-x-4 gap-y-2 border-b border-line-2 py-3 last:border-b-0">
                    <span aria-hidden="true" className={`flex h-7 w-7 flex-none items-center justify-center rounded-full text-[13px] font-extrabold ${s.done ? "bg-live-bg text-live" : i === next ? "bg-ink text-white" : "bg-bg-2 text-fg-3"}`}>
                      {s.done ? "✓" : i + 1}
                    </span>
                    <span className="min-w-[200px] flex-1">
                      <span className={`block font-bold ${s.done ? "text-fg-3 line-through" : ""}`}>{s.title}{s.done && <span className="sr-only"> {t("(done)")}</span>}</span>
                      {!s.done && <span className="block text-sm text-fg-2">{s.body}</span>}
                    </span>
                    {i === next && s.action}
                  </li>
                ))}
              </ol>
            </section>
          )}

          <section aria-label={t("Plan usage")} className="panel meters">
            <Meter label={t("Addresses")} used={data.usage.addresses_used ?? data.addresses.length} limit={data.usage.addresses_limit ?? -1} href="/dashboard/addresses" />
            <Meter label={t("Passes")} used={data.usage.shares_used ?? data.shares.length} limit={data.usage.shares_limit ?? -1} href="/dashboard/passes" />
            <Meter label={t("Reads this month")} used={data.usage.resolutions_used} limit={data.usage.resolutions_limit} href="/dashboard/account" />
            <Link href="/dashboard/account" className="meter hover:bg-surface-2">
              <p className="label text-fg-3">{t("Plan")}</p>
              <p className="mt-1 font-display text-[30px] font-extrabold capitalize leading-[1.1] tracking-tight">{data.usage.plan}</p>
              <p className="mt-1.5 text-sm text-fg-3">{count(live, "{n} active pass", "{n} active passes")}</p>
            </Link>
          </section>

          {data.shares.length > 0 && (
            <section aria-labelledby="passes-h" className="panel overflow-hidden">
              <div className="flex items-center justify-between gap-3 px-5 py-2">
                <h2 id="passes-h" className="font-display text-xl font-extrabold tracking-tight">{t("Passes")}</h2>
                <Link href="/dashboard/passes" className="inline-flex min-h-11 items-center text-sm font-bold text-deep underline">{t("All passes")}</Link>
              </div>
              <div className="overflow-x-auto border-t border-line">
                <table className="t min-w-[560px]">
                  <thead>
                    <tr>
                      <th scope="col">{t("Address")}</th>
                      <th scope="col">{t("Scope")}</th>
                      <th scope="col">{t("Reads")}</th>
                      <th scope="col">{t("Expires")}</th>
                      <th scope="col">{t("Status")}</th>
                    </tr>
                  </thead>
                  <tbody>
                    {data.shares.slice(0, 5).map((s) => {
                      const st = passStatus(s);
                      return (
                        <tr key={s.id}>
                          <th scope="row" className="font-extrabold">
                            <Link href={`/dashboard/passes/?pass=${s.id}`} className="underline decoration-line underline-offset-4 hover:decoration-ink">{nameOf(s)}</Link>
                          </th>
                          <td>{known(SCOPE_NAME[s.scope] ?? s.scope)}</td>
                          <td>{readsText(s, i18n)}</td>
                          <td className="whitespace-nowrap">{s.expires_at ? fmtDay(s.expires_at) : t("Never")}</td>
                          <td><span className={`status ${st.cls}`}>{t(st.text)}</span></td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
            </section>
          )}

          <section aria-labelledby="act-h" className="panel p-5">
            <div className="flex items-center justify-between gap-3">
              <h2 id="act-h" className="font-display text-xl font-extrabold tracking-tight">{t("Recent activity")}</h2>
              {data.activity.length > 0 && <Link href="/dashboard/activity" className="inline-flex min-h-11 items-center text-sm font-bold text-deep underline">{t("All activity")}</Link>}
            </div>
            {data.activity.length === 0 ? (
              <p className="mt-2 text-fg-2">{t("Nobody has read a pass yet. Every read, scan and refusal is listed here.")}</p>
            ) : (
              <ul className="mt-2 flex flex-col text-sm">
                {data.activity.map((l) => {
                  const a = shareAddr.get(l.share_id);
                  return <ActivityRow key={l.id} l={l} where={a?.label || a?.line1} />;
                })}
              </ul>
            )}
          </section>
        </>
      )}
      {dialog === "address" && <AddressDialog onClose={() => setDialog(null)} onSaved={reload} />}
      {dialog === "pass" && data && <PassDialog addresses={data.addresses} onClose={() => setDialog(null)} onCreated={reload} />}
    </>
  );
}
