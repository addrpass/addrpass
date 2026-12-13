"use client";

import { useEffect, useState } from "react";
import { Confirm, Dialog, Empty, Loading, PageHead, SecretDialog, useLoad } from "@/components/dash/ui";
import * as api from "@/lib/api";
import { useAuth } from "@/lib/auth";
import { type Text, useI18n } from "@/lib/i18n";

const EVENTS: { id: string; name: Text; help: Text }[] = [
  { id: "access", name: "Read", help: "A pass was read, or a read was refused" },
  { id: "scan", name: "Courier scan", help: "A label was scanned at the door" },
  { id: "delivered", name: "Delivered", help: "A delivery was marked done" },
];
const EVENT_NAME: Record<string, Text> = Object.fromEntries(EVENTS.map((e) => [e.id, e.name]));

function CreateHook({ onClose, onCreated }: { onClose: () => void; onCreated: (w: api.Webhook) => void }) {
  const { t, failure } = useI18n();
  const { token } = useAuth();
  const [url, setUrl] = useState("");
  const [events, setEvents] = useState<string[]>(["access"]);
  const [state, setState] = useState<{ busy?: boolean; error?: string }>({});
  const toggle = (s: string) => setEvents(events.includes(s) ? events.filter((x) => x !== s) : [...events, s]);
  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!token) return;
    setState({ busy: true });
    try {
      onCreated(await api.createWebhook(token, { url: url.trim(), events }));
    } catch (err) {
      setState({ error: failure(err, "The webhook could not be created.") });
    }
  };
  return (
    <Dialog title={t("New webhook")} onClose={onClose}>
      <form onSubmit={submit} className="flex flex-col gap-3">
        {state.error && <p role="alert" className="notice-err">{state.error}</p>}
        <label className="field">{t("Endpoint address")}<input className="input font-mono !text-[13px]" type="url" required placeholder="https://example.com/hooks/addrpass" value={url} onChange={(e) => setUrl(e.target.value)} /><span className="text-[13px] font-medium text-fg-3">{t("Must be HTTPS and reachable from the internet.")}</span></label>
        <fieldset className="flex flex-col gap-1">
          <legend className="mb-1 text-sm font-bold">{t("Events to send")}</legend>
          {EVENTS.map((ev) => (
            <label key={ev.id} className="flex min-h-11 items-center gap-3 rounded-lg px-2 hover:bg-bg-2">
              <input type="checkbox" className="h-4 w-4 accent-[var(--color-ink)]" checked={events.includes(ev.id)} onChange={() => toggle(ev.id)} />
              <span className="font-semibold">{t(ev.name)}</span>
              <span className="text-sm text-fg-3">{t(ev.help)}</span>
            </label>
          ))}
        </fieldset>
        <button type="submit" className="btn" disabled={state.busy || !url.trim() || events.length === 0}>{state.busy ? t("Creating…") : t("Create webhook")}</button>
      </form>
    </Dialog>
  );
}

function Deliveries({ hook }: { hook: api.Webhook }) {
  const { t, known, fmt } = useI18n();
  const { token } = useAuth();
  const [list, setList] = useState<api.WebhookDelivery[] | null>(null);
  useEffect(() => {
    if (!token) return;
    setList(null);
    api.listWebhookDeliveries(token, hook.id).then((d) => setList(d ?? [])).catch(() => setList([]));
  }, [token, hook.id]);
  return (
    <section aria-labelledby="dl-h" className="panel p-5">
      <h2 id="dl-h" className="font-extrabold">{t("Recent deliveries")}</h2>
      <p className="truncate font-mono text-[12.5px] text-fg-3">{hook.url}</p>
      {list === null ? (
        <Loading />
      ) : list.length === 0 ? (
        <p className="mt-2 text-fg-2">{t("Nothing has been sent to this endpoint yet.")}</p>
      ) : (
        <ul className="mt-2 flex flex-col text-sm">
          {list.map((d) => (
            <li key={d.id} className="flex items-center justify-between gap-3 border-b border-line-2 py-2.5 last:border-b-0">
              <span className="font-semibold">{known(EVENT_NAME[d.event] ?? d.event)}</span>
              <span className="flex-1" />
              <span className={`status ${d.success ? "status-live" : "status-warn"}`}>{d.success ? t("Delivered") : t("Failed")}{d.status_code ? ` · ${d.status_code}` : ""}</span>
              <time dateTime={d.attempted_at} className="flex-none font-mono text-[12.5px] text-fg-3">{fmt(d.attempted_at)}</time>
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}

export default function WebhooksPage() {
  const { t, known, fmt } = useI18n();
  const { token } = useAuth();
  const { data, error, reload } = useLoad((t) => api.listWebhooks(t).then((w) => w ?? []));
  const [dialog, setDialog] = useState<null | "new" | { secret: api.Webhook } | { remove: api.Webhook }>(null);
  const [selected, setSelected] = useState<string | null>(null);
  const current = data?.find((w) => w.id === selected) ?? null;

  return (
    <>
      <PageHead title={t("Webhooks")} lead={t("AddrPass calls your endpoint when one of your passes is read, scanned or delivered. Each call is signed.")}>
        <button type="button" className="btn" onClick={() => setDialog("new")}>{t("New webhook")}</button>
      </PageHead>
      {error && <p role="alert" className="notice-err">{error}</p>}
      {!data ? (
        <Loading />
      ) : data.length === 0 ? (
        <Empty title={t("No webhook yet")} action={<button type="button" className="btn" onClick={() => setDialog("new")}>{t("Create a webhook")}</button>}>
          {t("Use a webhook to react in your own system: mark an order as delivered, or alert on a refused read.")}
        </Empty>
      ) : (
        <>
          <div className="panel relative overflow-x-auto">
            <table className="t min-w-[680px] text-sm">
              <thead>
                <tr><th scope="col">{t("Endpoint")}</th><th scope="col">{t("Events")}</th><th scope="col">{t("Last call")}</th><th scope="col">{t("Status")}</th><th scope="col"><span className="sr-only">{t("Actions")}</span></th></tr>
              </thead>
              <tbody>
                {data.map((w) => (
                  <tr key={w.id} className={selected === w.id ? "bg-surface-2" : ""}>
                    <th scope="row">
                      <button type="button" className="min-h-11 text-left font-mono text-[12.5px] font-semibold underline decoration-line underline-offset-4 [overflow-wrap:anywhere] hover:decoration-ink" aria-pressed={selected === w.id} onClick={() => setSelected(w.id)}>{w.url}</button>
                    </th>
                    <td className="!align-middle">{w.events.map((e) => known(EVENT_NAME[e] ?? e)).join(", ")}</td>
                    <td className="!align-middle whitespace-nowrap text-fg-2">{w.last_triggered_at ? fmt(w.last_triggered_at) : t("Never")}</td>
                    <td className="!align-middle">
                      {!w.active ? <span className="status status-idle">{t("Paused")}</span> : w.failure_count > 0 ? <span className="status status-warn">{t("{n} failed", { n: w.failure_count })}</span> : <span className="status status-live">{t("Active")}</span>}
                    </td>
                    <td className="!align-middle text-right"><button type="button" className="btn btn-danger !min-h-11 !px-3 !text-sm" onClick={() => setDialog({ remove: w })} aria-label={t("Delete webhook {url}", { url: w.url })}>{t("Delete")}</button></td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          {current ? <Deliveries hook={current} /> : <p className="text-sm text-fg-3">{t("Select an endpoint to see its recent deliveries.")}</p>}
        </>
      )}
      {dialog === "new" && <CreateHook onClose={() => setDialog(null)} onCreated={(w) => { setDialog({ secret: w }); reload(); }} />}
      {dialog && typeof dialog === "object" && "secret" in dialog && (
        <SecretDialog title={t("Webhook created")} fields={[{ label: t("Signing secret"), value: dialog.secret.secret ?? "" }]} onClose={() => setDialog(null)} />
      )}
      {dialog && typeof dialog === "object" && "remove" in dialog && (
        <Confirm
          title={t("Delete this webhook?")}
          body={t("AddrPass stops calling {url} and its delivery history is removed. This cannot be undone.", { url: dialog.remove.url })}
          action={t("Delete webhook")}
          onCancel={() => setDialog(null)}
          onConfirm={async () => {
            if (!token) return;
            await api.deleteWebhook(token, dialog.remove.id);
            setDialog(null);
            setSelected(null);
            await reload();
          }}
        />
      )}
    </>
  );
}
