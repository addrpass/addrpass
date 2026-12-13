"use client";

import { useState } from "react";
import { Empty, Loading, PageHead, SCOPE_NAME, eventText, useLoad } from "@/components/dash/ui";
import * as api from "@/lib/api";
import { useI18n } from "@/lib/i18n";

export default function ActivityPage() {
  const { t, known, fmt } = useI18n();
  const { data, error } = useLoad(async (t) => {
    const [activity, shares, addresses] = await Promise.all([api.listActivity(t, 200), api.listShares(t), api.listAddresses(t)]);
    return { activity: activity ?? [], shares: shares ?? [], addresses: addresses ?? [] };
  });
  const [refused, setRefused] = useState(false);

  const addr = new Map(data?.addresses.map((a) => [a.id, a]));
  const share = new Map(data?.shares.map((s) => [s.id, s]));
  const rows = data?.activity.filter((l) => !refused || l.outcome === "refused") ?? [];

  return (
    <>
      <PageHead title={t("Activity")} lead={t("Every read, courier scan and refusal across your passes, newest first.")} />
      {error && <p role="alert" className="notice-err">{error}</p>}
      {!data ? (
        <Loading />
      ) : data.activity.length === 0 ? (
        <Empty title={t("No activity yet")}>{t("When someone opens a pass or a courier scans a label, it is recorded here with the time and who it was.")}</Empty>
      ) : (
        <>
          <label className="flex min-h-11 items-center gap-2 self-start text-sm font-semibold">
            <input type="checkbox" className="h-4 w-4 accent-[var(--color-ink)]" checked={refused} onChange={(e) => setRefused(e.target.checked)} />
            {t("Refused attempts only")}
          </label>
          <div className="panel overflow-x-auto">
            <table className="t min-w-[680px] text-sm">
              <thead>
                <tr>
                  <th scope="col">{t("When")}</th>
                  <th scope="col">{t("Who")}</th>
                  <th scope="col">{t("What")}</th>
                  <th scope="col">{t("Pass")}</th>
                  <th scope="col">{t("Result")}</th>
                </tr>
              </thead>
              <tbody>
                {rows.length === 0 && <tr><td colSpan={5} className="text-fg-2">{t("No refused attempt.")}</td></tr>}
                {rows.map((l) => {
                  const s = share.get(l.share_id);
                  const a = addr.get(l.address_id) ?? (s ? addr.get(s.address_id) : undefined);
                  return (
                    <tr key={l.id}>
                      <td className="whitespace-nowrap font-mono text-[12.5px] text-fg-2"><time dateTime={l.access_at}>{fmt(l.access_at)}</time></td>
                      <th scope="row" className="font-semibold">
                        {l.business_name || l.ip || t("Unknown")}
                        {l.courier_id && <span className="block text-[12.5px] font-normal text-fg-3">{t("Courier {id}", { id: l.courier_id })}</span>}
                        {l.business_name && l.ip && <span className="block font-mono text-[12px] font-normal text-fg-3">{l.ip}</span>}
                      </th>
                      <td>
                        {t(eventText(l))}
                        {l.label_reference && <span className="block font-mono text-[12px] text-fg-3">{l.label_reference}</span>}
                      </td>
                      <td>
                        {a?.label || a?.line1 || t("Deleted address")}
                        {s && <span className="block text-[12.5px] text-fg-3">{known(SCOPE_NAME[s.scope] ?? s.scope)}</span>}
                      </td>
                      <td>
                        {l.outcome === "refused" ? (
                          <>
                            <span className="status status-warn">{t("Refused")}</span>
                            {l.reason && <span className="mt-1 block text-[12.5px] text-fg-3">{known(l.reason)}</span>}
                          </>
                        ) : (
                          <span className="status status-live">{t("Allowed")}</span>
                        )}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
          {data.activity.length >= 200 && <p className="text-sm text-fg-3">{t("The latest 200 entries are shown. Each pass keeps its full log.")}</p>}
        </>
      )}
    </>
  );
}
