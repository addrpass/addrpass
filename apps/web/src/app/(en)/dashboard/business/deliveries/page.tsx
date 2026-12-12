"use client";

import NeedBusiness from "@/components/dash/NeedBusiness";
import { BusinessPicker } from "@/components/dash/Shell";
import { Empty, Loading, PageHead, fmt, useLoad } from "@/components/dash/ui";
import * as api from "@/lib/api";

function windowText(l: api.Label) {
  if (!l.window_start || !l.window_end) return "Not set";
  const day = new Date(l.window_start).toLocaleDateString(undefined, { day: "numeric", month: "short" });
  const t = (iso: string) => new Date(iso).toLocaleTimeString(undefined, { hour: "2-digit", minute: "2-digit" });
  return `${day}, ${t(l.window_start)} to ${t(l.window_end)}`;
}

function labelState(l: api.Label) {
  if (l.delivered_at) return { text: "Delivered", cls: "status-idle" };
  if (!l.window_start || !l.window_end) return { text: "No window", cls: "status-warn" };
  const now = Date.now();
  if (now < new Date(l.window_start).getTime()) return { text: "Scheduled", cls: "status-idle" };
  if (now > new Date(l.window_end).getTime()) return { text: "Window passed", cls: "status-warn" };
  return { text: "Out for delivery", cls: "status-live" };
}

function Labels({ b }: { b: api.Business }) {
  const { data, error } = useLoad((t) => api.listBusinessLabels(t, b.id).then((l) => l ?? []), [b.id]);
  return (
    <>
      {error && <p role="alert" className="notice-err">{error}</p>}
      {!data ? (
        <Loading />
      ) : data.length === 0 ? (
        <Empty title="No label yet">
          Labels are created by your server with an API key, for a pass that was granted to {b.name}. A label carries a reference and a zone code, never the address. The courier&rsquo;s scan reveals the address at the door, inside the delivery window.
        </Empty>
      ) : (
        <div className="panel relative overflow-x-auto">
          <table className="t min-w-[720px] text-sm">
            <thead>
              <tr><th scope="col">Reference</th><th scope="col">Zone</th><th scope="col">Delivery window</th><th scope="col">Status</th><th scope="col">Created</th><th scope="col"><span className="sr-only">Label</span></th></tr>
            </thead>
            <tbody>
              {data.map((l) => {
                const st = labelState(l);
                return (
                  <tr key={l.id}>
                    <th scope="row" className="font-mono text-[13px] font-bold">{l.reference_code}</th>
                    <td className="font-mono text-[13px]">{l.zone_code || "–"}</td>
                    <td className="whitespace-nowrap">{windowText(l)}</td>
                    <td>
                      <span className={`status ${st.cls}`}>{st.text}</span>
                      {l.delivered_at && <span className="mt-1 block font-mono text-[12px] text-fg-3">{fmt(l.delivered_at)}</span>}
                    </td>
                    <td className="whitespace-nowrap text-fg-2">{fmt(l.created_at)}</td>
                    <td className="text-right"><a href={api.labelImageURL(l.reference_code)} target="_blank" rel="noopener noreferrer" className="inline-flex min-h-11 items-center font-bold text-deep underline">Open label<span className="sr-only"> {l.reference_code} (new tab)</span></a></td>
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
  return (
    <>
      <PageHead title="Deliveries" lead="Labels your business printed, their delivery windows and whether they arrived.">
        <BusinessPicker />
      </PageHead>
      <NeedBusiness>{(b) => <Labels b={b} />}</NeedBusiness>
    </>
  );
}
