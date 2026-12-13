"use client";

import Link from "next/link";
import { useCallback, useEffect, useState } from "react";
import { Confirm, CopyField, Dialog, Empty, Loading, PageHead, useLoad } from "@/components/dash/ui";
import * as api from "@/lib/api";
import { useAuth } from "@/lib/auth";
import { type I18n, type Text, useI18n } from "@/lib/i18n";

const ASK: { scope: api.ShareScope; name: Text; help: Text }[] = [
  { scope: "delivery", name: "Address", help: "Street, city, postcode, country" },
  { scope: "full", name: "Address and phone", help: "Street, city, postcode, country, phone" },
  { scope: "zone", name: "City and postcode", help: "City, postcode, country. No street." },
];
const ASK_NAME: Record<string, Text> = { delivery: "Address", full: "Address and phone", zone: "City and postcode", verify: "Country" };

const STATE: Record<api.AnswerState, { text: Text; cls: string }> = {
  new: { text: "New|answer", cls: "status-live" },
  read: { text: "Read|answer", cls: "status-idle" },
  changed: { text: "Changed|answer", cls: "status-warn" },
  withdrawn: { text: "Withdrawn|answer", cls: "status-idle" },
};

/** Plan refusals in the reader's terms. */
function explain(err: unknown, fallback: Text, { t, failure }: I18n) {
  const m = err instanceof Error ? err.message : "";
  if (m.includes("open request limit")) return t("Your plan has no room for another open request. Close one first, or change plan under Account and plan.");
  if (m.includes("resolution limit")) return t("You have used all of this month's reads on your plan. Nothing was read. Change plan under Account and plan, or wait for next month.");
  if (m.includes("withdrawn")) return t("This answer was withdrawn. The address can no longer be read.");
  return failure(err, fallback);
}

function RequestDialog({ onClose, onCreated }: { onClose: () => void; onCreated: (r: api.AddressRequest) => void }) {
  const i18n = useI18n();
  const { t, inline } = i18n;
  const { token } = useAuth();
  const [title, setTitle] = useState("");
  const [note, setNote] = useState("");
  const [scope, setScope] = useState<api.ShareScope>("delivery");
  const [closes, setCloses] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");

  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!token) return;
    setBusy(true);
    setError("");
    try {
      const input: Parameters<typeof api.createRequest>[1] = { title, note, scope };
      // The request stays open through the chosen day.
      if (closes) input.closes_at = new Date(`${closes}T23:59:59`).toISOString();
      const resp = await api.createRequest(token, input);
      onCreated(resp.request);
      onClose();
    } catch (err) {
      setError(explain(err, "The request could not be created.", i18n));
      setBusy(false);
    }
  };

  return (
    <Dialog title={t("New request")} onClose={onClose}>
      <form onSubmit={submit} className="flex flex-col gap-3">
        {error && <p role="alert" className="notice-err">{error}</p>}
        <label className="field">
          {t("What it is for")}
          <input className="input" required maxLength={120} placeholder={t("Wedding invitations")} value={title} onChange={(e) => setTitle(e.target.value)} />
        </label>
        <label className="field">
          {t("Note to the people you ask (optional)")}
          <textarea className="input min-h-20 py-2" maxLength={500} value={note} onChange={(e) => setNote(e.target.value)} />
        </label>
        <label className="field">
          {t("Ask for")}
          <select className="input" value={scope} onChange={(e) => setScope(e.target.value as api.ShareScope)}>
            {ASK.map((a) => <option key={a.scope} value={a.scope}>{t(a.name)}: {inline(a.help)}</option>)}
          </select>
        </label>
        <label className="field">
          {t("Last day to answer (optional)")}
          <input className="input" type="date" min={new Date().toISOString().slice(0, 10)} value={closes} onChange={(e) => setCloses(e.target.value)} />
        </label>
        <p className="text-[13px] text-fg-3">{t("People see your name, this text and exactly what will be shared before they answer. Each of them needs an AddrPass account.")}</p>
        <button type="submit" className="btn" disabled={busy}>{busy ? t("Creating…") : t("Create request")}</button>
      </form>
    </Dialog>
  );
}

function AddressView({ read }: { read: api.AnswerAddress }) {
  const { t } = useI18n();
  const a = read.address;
  const lines = [a.recipient, a.line1, a.line2, [a.post_code, a.city].filter(Boolean).join(" ") + (a.state ? `, ${a.state}` : ""), a.country, a.phone].filter((x): x is string => Boolean(x && x.trim()));
  const [copied, setCopied] = useState(false);
  return (
    <div className="mt-2 flex flex-wrap items-start justify-between gap-3 rounded-xl border border-line bg-surface-2 p-3">
      <address className="text-sm font-semibold not-italic leading-relaxed">
        {lines.map((l, i) => <span key={i} className="block">{l}</span>)}
      </address>
      <button
        type="button"
        className="btn btn-quiet !min-h-11 !px-3 !text-sm"
        aria-live="polite"
        onClick={async () => {
          try {
            await navigator.clipboard.writeText(lines.join("\n"));
            setCopied(true);
            setTimeout(() => setCopied(false), 2000);
          } catch {
            /* the address stays selectable */
          }
        }}
      >
        {copied ? t("Copied") : t("Copy")}
      </button>
    </div>
  );
}

function RequestDetail({ id, onChanged, onDeleted }: { id: string; onChanged: () => Promise<void>; onDeleted: () => Promise<void> }) {
  const i18n = useI18n();
  const { t, known, failure, fmt, fmtDay } = i18n;
  const { token } = useAuth();
  const [detail, setDetail] = useState<{ request: api.AddressRequest; answers: api.RequestAnswer[] } | null>(null);
  const [shown, setShown] = useState<Record<string, api.AnswerAddress>>({});
  const [error, setError] = useState("");
  const [busy, setBusy] = useState("");
  const [confirm, setConfirm] = useState<null | "close" | "delete">(null);

  const load = useCallback(async () => {
    if (!token) return;
    try {
      setDetail(await api.getRequest(token, id));
    } catch (err) {
      setError(failure(err, "The request could not be loaded."));
    }
  }, [token, id]);
  useEffect(() => {
    setDetail(null);
    setShown({});
    setError("");
    load();
  }, [load]);

  if (!detail) return <div className="panel p-6">{error ? <p role="alert" className="notice-err">{error}</p> : <Loading />}</div>;
  const { request: r, answers } = detail;
  const readable = answers.filter((a) => a.state !== "withdrawn").length;

  const show = async (a: api.RequestAnswer) => {
    if (!token) return;
    setBusy(a.share_id);
    setError("");
    try {
      const read = await api.readAnswer(token, r.id, a.share_id);
      setShown((s) => ({ ...s, [a.share_id]: read }));
      await Promise.all([load(), onChanged()]);
    } catch (err) {
      setError(explain(err, "The address could not be read.", i18n));
      await load();
    }
    setBusy("");
  };

  const exportAll = async () => {
    if (!token) return;
    setBusy("export");
    setError("");
    try {
      const blob = await api.exportRequest(token, r.id);
      const url = URL.createObjectURL(blob);
      const link = document.createElement("a");
      link.href = url;
      link.download = `${r.title.replace(/[^\p{L}\p{N}]+/gu, "-").replace(/^-|-$/g, "") || t("addresses")}.csv`;
      link.click();
      URL.revokeObjectURL(url);
      await Promise.all([load(), onChanged()]);
    } catch (err) {
      setError(explain(err, "The export failed.", i18n));
    }
    setBusy("");
  };

  return (
    <aside aria-label={t("Request detail")} className="panel flex flex-col gap-4 p-5">
      <div className="flex items-center justify-between gap-3">
        <h2 className="text-lg font-extrabold">{r.title}</h2>
        <span className={`status ${r.open ? "status-live" : "status-idle"}`}>{r.open ? t("Open") : t("Closed")}</span>
      </div>
      {r.note && <p className="text-sm text-fg-2">{r.note}</p>}
      <dl className="grid grid-cols-2 gap-x-4 gap-y-3 text-sm">
        <div><dt className="text-fg-3">{t("Asks for")}</dt><dd className="font-bold">{known(ASK_NAME[r.scope] ?? r.scope)}</dd></div>
        <div><dt className="text-fg-3">{r.open ? t("Open until") : t("Closed")}</dt><dd className="font-bold">{r.open ? (r.closes_at ? fmtDay(r.closes_at) : t("You close it")) : fmtDay(r.closed_at || r.closes_at || r.created_at)}</dd></div>
      </dl>

      {r.open && (
        <>
          <CopyField label={t("Link to send")} value={api.requestURL(r.token)} />
          <details className="text-sm">
            <summary className="min-h-11 cursor-pointer py-2.5 font-bold text-deep underline">{t("Show QR code")}</summary>
            {/* eslint-disable-next-line @next/next/no-img-element */}
            <img src={api.requestQRCodeURL(r.token)} alt={t("QR code of this request")} width={168} height={168} className="mt-1 rounded-xl border border-line p-2" />
          </details>
        </>
      )}

      <div>
        <div className="flex flex-wrap items-center justify-between gap-2">
          <h3 className="label text-fg-3">{t("Answers")}</h3>
          <button type="button" className="btn btn-quiet !min-h-11 !px-3 !text-sm" disabled={readable === 0 || busy !== ""} onClick={exportAll}>
            {busy === "export" ? t("Exporting…") : t("Export as CSV")}
          </button>
        </div>
        {error && <p role="alert" className="notice-err mt-2">{error}</p>}
        {answers.length === 0 ? (
          <p className="mt-2 text-sm text-fg-2">{t("Nobody has answered yet. Send the link above to the people you are asking.")}</p>
        ) : (
          <ul className="mt-1 flex flex-col text-sm">
            {answers.map((a) => (
              <li key={a.share_id} className="border-b border-line-2 py-2.5 last:border-b-0">
                <div className="flex items-center justify-between gap-3">
                  <span className="min-w-0 flex-1">
                    <span className="block truncate font-semibold">{a.name || t("No name")}</span>
                    <span className="block truncate text-[12.5px] text-fg-3">{t("Answered {time}", { time: fmt(a.answered_at) })}</span>
                  </span>
                  <span className={`status flex-none ${STATE[a.state].cls}`}>{t(STATE[a.state].text)}</span>
                  {a.state !== "withdrawn" && (
                    <button type="button" className="btn btn-quiet !min-h-11 flex-none whitespace-nowrap !px-3 !text-sm" disabled={busy !== ""} onClick={() => show(a)} aria-label={t("Show the address of {name}", { name: a.name || t("this person") })}>
                      {busy === a.share_id ? t("Reading…") : shown[a.share_id] ? t("Read again") : t("Show address")}
                    </button>
                  )}
                </div>
                {shown[a.share_id] && a.state !== "withdrawn" && <AddressView read={shown[a.share_id]} />}
              </li>
            ))}
          </ul>
        )}
        {readable > 0 && <p className="mt-2 text-[13px] text-fg-3">{t("Showing or exporting an address is recorded for its owner and counts as one read on your plan.")}</p>}
      </div>

      <div className="flex flex-wrap gap-2">
        {r.open && <button type="button" className="btn btn-quiet flex-1" onClick={() => setConfirm("close")}>{t("Close request")}</button>}
        <button type="button" className="btn btn-danger flex-1" onClick={() => setConfirm("delete")}>{t("Delete request")}</button>
      </div>

      {confirm === "close" && (
        <Confirm
          title={t("Close this request?")}
          body={t("The link stops taking answers. You keep the answers you have. A closed request cannot be opened again.")}
          action={t("Close request")}
          onCancel={() => setConfirm(null)}
          onConfirm={async () => {
            if (!token) return;
            await api.closeRequest(token, r.id);
            setConfirm(null);
            await Promise.all([load(), onChanged()]);
          }}
        />
      )}
      {confirm === "delete" && (
        <Confirm
          title={t("Delete this request?")}
          body={t("You lose access to every address shared for it, at once. Files you already exported are not affected. This cannot be undone.")}
          action={t("Delete request")}
          onCancel={() => setConfirm(null)}
          onConfirm={async () => {
            if (!token) return;
            await api.deleteRequest(token, r.id);
            setConfirm(null);
            await onDeleted();
          }}
        />
      )}
    </aside>
  );
}

export default function RequestsPage() {
  const { t, count, fmtDay } = useI18n();
  const { data, error, reload } = useLoad(async (t) => {
    const [requests, usage] = await Promise.all([api.listRequests(t), api.getUsage(t)]);
    return { requests: requests ?? [], usage };
  });
  const [selected, setSelected] = useState<string | null>(null);
  const [creating, setCreating] = useState(false);

  const current = data?.requests.find((r) => r.id === selected) ?? null;
  const cap = data?.usage.request_answers_limit ?? -1;

  return (
    <>
      <PageHead title={t("Requests")} lead={t("Ask people for their address with one link. Each answer is a pass only you can read, and it shows the new address when they move.")}>
        <button type="button" className="btn" disabled={!data} onClick={() => setCreating(true)}>{t("New request")}</button>
      </PageHead>
      {error && <p role="alert" className="notice-err">{error}</p>}
      {!data ? (
        <Loading />
      ) : data.requests.length === 0 ? (
        <Empty title={t("No request yet")} action={<button type="button" className="btn" onClick={() => setCreating(true)}>{t("Create a request")}</button>}>
          {t("For invitations, a club list or a small shop's orders. You send one link. People answer from their own account and can withdraw at any time.")}
        </Empty>
      ) : (
        <div className="flex flex-wrap items-start gap-4">
          <div className="panel min-w-0 flex-[2_1_480px] overflow-x-auto">
            <table className="t min-w-[520px] text-sm">
              <thead>
                <tr>
                  <th scope="col">{t("Request")}</th>
                  <th scope="col">{t("Status")}</th>
                  <th scope="col">{t("Answers")}</th>
                  <th scope="col">{t("To look at")}</th>
                  <th scope="col">{t("Created")}</th>
                </tr>
              </thead>
              <tbody>
                {data.requests.map((r) => {
                  const fresh = r.unread + r.changed;
                  return (
                    <tr key={r.id} className={selected === r.id ? "bg-surface-2" : ""}>
                      <th scope="row">
                        <button type="button" className="min-h-11 text-left font-extrabold underline decoration-line underline-offset-4 hover:decoration-ink" aria-pressed={selected === r.id} onClick={() => setSelected(r.id)}>
                          {r.title}
                        </button>
                      </th>
                      <td className="!align-middle"><span className={`status ${r.open ? "status-live" : "status-idle"}`}>{r.open ? t("Open") : t("Closed")}</span></td>
                      <td className="!align-middle font-mono">{cap >= 0 ? `${r.answers}/${cap}` : r.answers}</td>
                      <td className="!align-middle">{fresh > 0 ? <span className="status status-warn">{[r.unread > 0 && count(r.unread, "{n} new|one", "{n} new|several"), r.changed > 0 && count(r.changed, "{n} changed|one", "{n} changed|several")].filter(Boolean).join(", ")}</span> : <span className="text-fg-3">{t("Nothing")}</span>}</td>
                      <td className="!align-middle whitespace-nowrap text-fg-2">{fmtDay(r.created_at)}</td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
            {cap >= 0 && (
              <p className="border-t border-line-2 px-4 py-3 text-[13px] text-fg-3">
                {count(data.usage.requests_limit ?? 0, "Your plan allows {n} open request with up to {max} answers each.", "Your plan allows {n} open requests with up to {max} answers each.", { max: cap })} <Link href="/dashboard/account" className="font-bold text-deep underline">{t("Account and plan")}</Link>
              </p>
            )}
          </div>
          <div className="min-w-0 flex-[1_1_360px]">
            {current ? (
              <RequestDetail
                id={current.id}
                onChanged={reload}
                onDeleted={async () => {
                  setSelected(null);
                  await reload();
                }}
              />
            ) : (
              <div className="panel p-6 text-fg-2">{t("Select a request to see its link and its answers.")}</div>
            )}
          </div>
        </div>
      )}
      {creating && <RequestDialog onClose={() => setCreating(false)} onCreated={(r) => { setSelected(r.id); reload(); }} />}
    </>
  );
}
