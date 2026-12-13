"use client";

import NeedBusiness from "@/components/dash/NeedBusiness";
import { BusinessPicker } from "@/components/dash/Shell";
import { Empty, Loading, PageHead, useLoad } from "@/components/dash/ui";
import * as api from "@/lib/api";
import { type I18n, type Text, useI18n } from "@/lib/i18n";

function windowText(l: api.Label, { t, fmtDate, fmtTime }: I18n) {
  if (!l.window_start || !l.window_end) return t("Not set");
  return t("{day}, {from} to {to}", { day: fmtDate(l.window_start), from: fmtTime(l.window_start), to: fmtTime(l.window_end) });
}

function labelState(l: api.Label): { text: Text; cls: string } {
  if (l.delivered_at) return { text: "Delivered", cls: "status-idle" };
  if (!l.window_start || !l.window_end) return { text: "No window", cls: "status-warn" };
  const now = Date.now();
  if (now < new Date(l.window_start).getTime()) return { text: "Scheduled", cls: "status-idle" };
  if (now > new Date(l.window_end).getTime()) return { text: "Window passed", cls: "status-warn" };
  return { text: "Out for delivery", cls: "status-live" };
}

function Labels({ b }: { b: api.Business }) {
  const i18n = useI18n();
  const { t, fmt } = i18n;
  const { data, error } = useLoad((t) => api.listBusinessLabels(t, b.id).then((l) => l ?? []), [b.id]);
  return (
    <>
      {error && <p role="alert" className="notice-err">{error}</p>}
      {!data ? (
        <Loading />
      ) : data.length === 0 ? (
        <Empty title={t("No label yet")}>
          {t("Labels are created by your server with an API key, for a pass that was granted to {name}. A label carries a reference and a zone code, never the address. The courier’s scan reveals the address at the door, inside the delivery window.", { name: b.name })}
        </Empty>
      ) : (
        <div className="panel relative overflow-x-auto">
          <table className="t min-w-[720px] text-sm">
            <thead>
              <tr><th scope="col">{t("Reference")}</th><th scope="col">{t("Zone")}</th><th scope="col">{t("Delivery window")}</th><th scope="col">{t("Status")}</th><th scope="col">{t("Created")}</th><th scope="col"><span className="sr-only">{t("Label")}</span></th></tr>
            </thead>
            <tbody>
              {data.map((l) => {
                const st = labelState(l);
                return (
                  <tr key={l.id}>
                    <th scope="row" className="font-mono text-[13px] font-bold">{l.reference_code}</th>
                    <td className="font-mono text-[13px]">{l.zone_code || "–"}</td>
                    <td className="whitespace-nowrap">{windowText(l, i18n)}</td>
                    <td>
                      <span className={`status ${st.cls}`}>{t(st.text)}</span>
                      {l.delivered_at && <span className="mt-1 block font-mono text-[12px] text-fg-3">{fmt(l.delivered_at)}</span>}
                    </td>
                    <td className="whitespace-nowrap text-fg-2">{fmt(l.created_at)}</td>
                    <td className="text-right"><a href={api.labelImageURL(l.reference_code)} target="_blank" rel="noopener noreferrer" className="inline-flex min-h-11 items-center font-bold text-deep underline">{t("Open label")}<span className="sr-only"> {l.reference_code} {t("(new tab)")}</span></a></td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      )}
    </>
  );
}

export default function DeliveriesPage() {
  const { t } = useI18n();
  return (
    <>
      <PageHead title={t("Deliveries")} lead={t("Labels your business printed, their delivery windows and whether they arrived.")}>
        <BusinessPicker />
      </PageHead>
      <NeedBusiness>{(b) => <Labels b={b} />}</NeedBusiness>
    </>
  );
}
