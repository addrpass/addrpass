"use client";

import Link from "next/link";
import { useEffect, useState } from "react";
import { PassDialog } from "@/components/dash/forms";
import { ActivityRow, Confirm, CopyField, Empty, Loading, PageHead, SCOPES, SCOPE_NAME, fmt, msg, passStatus, useLoad } from "@/components/dash/ui";
import * as api from "@/lib/api";
import { useAuth } from "@/lib/auth";

function Holders({ share }: { share: api.Share }) {
  const { token } = useAuth();
  const [list, setList] = useState<api.Delegation[] | null>(null);
  const [adding, setAdding] = useState(false);
  const [to, setTo] = useState("");
  const [scope, setScope] = useState<api.ShareScope>(share.scope);
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);

  const load = () => token && api.listDelegations(token, share.id).then((d) => setList(d ?? [])).catch(() => setList([]));
  useEffect(() => {
    setList(null);
    setAdding(false);
    setError("");
    load();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [token, share.id]);

  const grant = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!token) return;
    setBusy(true);
    setError("");
    try {
      await api.createDelegation(token, { share_id: share.id, to_business_id: to.trim(), scope });
      setTo("");
      setAdding(false);
      await load();
    } catch (err) {
      setError(msg(err, "Access could not be granted."));
    }
    setBusy(false);
  };
  const revoke = async (id: string) => {
    if (!token) return;
    try {
      await api.revokeDelegation(token, id);
      await load();
    } catch (err) {
      setError(msg(err, "Access could not be revoked."));
    }
  };

  return (
    <div>
      <h3 className="label mb-2 text-fg-3">Businesses holding access</h3>
      {error && <p role="alert" className="notice-err mb-2">{error}</p>}
      {list === null ? (
        <p className="text-sm text-fg-3">Loading…</p>
      ) : list.length === 0 ? (
        <p className="text-sm text-fg-2">None. Anyone with the link can read this pass within its scope.</p>
      ) : (
        <ul className="flex flex-col text-sm">
          {list.map((d) => (
            <li key={d.id} className="flex items-center justify-between gap-3 border-b border-line-2 py-2 last:border-b-0">
              <span className="min-w-0">
                <span className="block truncate font-semibold">{d.to_business_name || d.to_business_id}</span>
                <span className="block truncate text-[12.5px] text-fg-3">
                  {SCOPE_NAME[d.scope] ?? d.scope}
                  {d.from_business_name ? ` · passed on by ${d.from_business_name}` : ""}
                  {` · ${d.access_count} ${d.access_count === 1 ? "read" : "reads"}`}
                </span>
              </span>
              {d.active ? (
                <button type="button" className="btn btn-danger !min-h-11 !px-3 !text-sm" onClick={() => revoke(d.id)} aria-label={`Revoke access of ${d.to_business_name || "this business"}`}>Revoke</button>
              ) : (
                <span className="status status-idle">Revoked</span>
              )}
            </li>
          ))}
        </ul>
      )}
      {share.active &&
        (adding ? (
          <form onSubmit={grant} className="mt-3 flex flex-col gap-2 rounded-xl bg-surface-2 p-3">
            <label className="field">Business ID<input className="input font-mono !text-[13px]" required placeholder="From the business's dashboard" value={to} onChange={(e) => setTo(e.target.value)} /></label>
            <label className="field">
              Scope
              <select className="input" value={scope} onChange={(e) => setScope(e.target.value as api.ShareScope)}>
                {SCOPES.map((s) => <option key={s} value={s}>{SCOPE_NAME[s]}</option>)}
              </select>
            </label>
            <div className="flex gap-2">
              <button type="button" className="btn btn-quiet flex-1" onClick={() => setAdding(false)}>Cancel</button>
              <button type="submit" className="btn flex-1" disabled={busy}>{busy ? "Granting…" : "Grant access"}</button>
            </div>
          </form>
        ) : (
          <button type="button" className="mt-2 min-h-11 text-sm font-bold text-deep underline" onClick={() => setAdding(true)}>Grant a business access</button>
        ))}
    </div>
  );
}

function PassDetail({ share, address, onChanged }: { share: api.Share; address?: api.Address; onChanged: () => Promise<void> }) {
  const { token } = useAuth();
  const [logs, setLogs] = useState<api.AccessLog[] | null>(null);
  const [confirm, setConfirm] = useState<null | "revoke" | "delete">(null);
  const st = passStatus(share);
  // An answer to an address request: readable by one person, not by link.
  const held = Boolean(share.request_id || share.held_by);

  useEffect(() => {
    if (!token) return;
    setLogs(null);
    api.getAccessLogs(token, share.id).then((l) => setLogs(l ?? [])).catch(() => setLogs([]));
  }, [token, share.id, share.access_count]);

  return (
    <aside aria-label="Pass detail" className="panel flex flex-col gap-4 p-5">
      <div className="flex items-center justify-between gap-3">
        <h2 className="text-lg font-extrabold">{address?.label || address?.line1 || "Pass"}</h2>
        <span className={`status ${st.cls}`}>{st.text}</span>
      </div>
      {held ? (
        <p className="rounded-xl bg-surface-2 px-3.5 py-3 text-sm">
          <span className="block font-bold">Held by {share.held_by || "the person who asked"}</span>
          <span className="block text-fg-2">
            {share.request_title ? `Your answer to "${share.request_title}". ` : "Your answer to an address request. "}
            Only they can read it, signed in. It has no link.
          </span>
        </p>
      ) : (
        <>
          {/* eslint-disable-next-line @next/next/no-img-element */}
          <img src={api.getQRCodeURL(share.token)} alt="QR code of this pass" width={168} height={168} className="self-center rounded-xl border border-line p-2" />
          <CopyField label="Pass link" value={api.passURL(share.token)} />
        </>
      )}
      <dl className="grid grid-cols-2 gap-x-4 gap-y-3 text-sm">
        {[
          ["Scope", SCOPE_NAME[share.scope] ?? share.scope],
          held ? ["Shared", fmt(share.created_at)] : ["PIN", share.has_pin ? "Required" : "None"],
          ["Expires", share.expires_at ? fmt(share.expires_at) : "Never"],
          ["Reads", share.max_accesses != null ? `${share.access_count} of ${share.max_accesses}` : String(share.access_count)],
        ].map(([k, v]) => (
          <div key={k}><dt className="text-fg-3">{k}</dt><dd className="font-bold">{v}</dd></div>
        ))}
      </dl>
      {!held && <Holders share={share} />}
      <div>
        <h3 className="label mb-2 text-fg-3">Access log</h3>
        {logs === null ? (
          <p className="text-sm text-fg-3">Loading…</p>
        ) : logs.length === 0 ? (
          <p className="text-sm text-fg-2">No access yet.</p>
        ) : (
          <ul className="flex max-h-56 flex-col overflow-y-auto text-sm">{logs.map((l) => <ActivityRow key={l.id} l={l} />)}</ul>
        )}
      </div>
      {share.active ? (
        <button type="button" className="btn btn-danger" onClick={() => setConfirm("revoke")}>Revoke pass</button>
      ) : (
        <button type="button" className="btn btn-danger" onClick={() => setConfirm("delete")}>Delete pass and its log</button>
      )}
      {confirm === "revoke" && (
        <Confirm
          title="Revoke this pass?"
          body={held ? `${share.held_by || "The person who asked"} loses access at once. You can answer their request again later.` : "Everyone holding it loses access at once, including businesses it was passed on to. This cannot be undone."}
          action="Revoke pass"
          onCancel={() => setConfirm(null)}
          onConfirm={async () => {
            if (!token) return;
            await api.revokeShare(token, share.id);
            setConfirm(null);
            await onChanged();
          }}
        />
      )}
      {confirm === "delete" && (
        <Confirm
          title="Delete this pass?"
          body="The pass and its access log are removed for good."
          action="Delete pass"
          onCancel={() => setConfirm(null)}
          onConfirm={async () => {
            if (!token) return;
            await api.deleteShare(token, share.id);
            setConfirm(null);
            await onChanged();
          }}
        />
      )}
    </aside>
  );
}

export default function PassesPage() {
  const { data, error, reload } = useLoad(async (t) => {
    const [addresses, shares] = await Promise.all([api.listAddresses(t), api.listShares(t)]);
    return { addresses: addresses ?? [], shares: shares ?? [] };
  });
  const [selected, setSelected] = useState<string | null>(null);
  const [creating, setCreating] = useState(false);
  const [onlyLive, setOnlyLive] = useState(false);

  // The overview links to one pass: /dashboard/passes/?pass=<id>.
  useEffect(() => setSelected(new URLSearchParams(window.location.search).get("pass")), []);

  const byId = new Map(data?.addresses.map((a) => [a.id, a]));
  const rows = data?.shares.filter((s) => !onlyLive || passStatus(s).live) ?? [];
  const current = data?.shares.find((s) => s.id === selected) ?? null;

  return (
    <>
      <PageHead title="Passes" lead="A pass is a link or QR code. It shows only what its scope allows, and you can revoke it at any time.">
        <button type="button" className="btn" disabled={!data || data.addresses.length === 0} onClick={() => setCreating(true)}>New pass</button>
      </PageHead>
      {error && <p role="alert" className="notice-err">{error}</p>}
      {!data ? (
        <Loading />
      ) : data.addresses.length === 0 ? (
        <Empty title="Store an address first" action={<Link href="/dashboard/addresses" className="btn">Go to addresses</Link>}>A pass always points to one of your stored addresses.</Empty>
      ) : data.shares.length === 0 ? (
        <Empty title="No pass issued yet" action={<button type="button" className="btn" onClick={() => setCreating(true)}>Create a pass</button>}>
          Issue one pass per party: a shop, a courier, a friend. Each has its own scope, expiry and log.
        </Empty>
      ) : (
        <>
          <label className="flex min-h-11 items-center gap-2 self-start text-sm font-semibold">
            <input type="checkbox" className="h-4 w-4 accent-[var(--color-ink)]" checked={onlyLive} onChange={(e) => setOnlyLive(e.target.checked)} />
            Active passes only
          </label>
          <div className="flex flex-wrap items-start gap-4">
            <div className="panel min-w-0 flex-[2_1_480px] overflow-x-auto">
              <table className="t min-w-[520px] text-sm">
                <thead>
                  <tr>
                    <th scope="col">Address</th>
                    <th scope="col">Scope</th>
                    <th scope="col">Status</th>
                    <th scope="col">Reads</th>
                    <th scope="col">Created</th>
                  </tr>
                </thead>
                <tbody>
                  {rows.length === 0 && <tr><td colSpan={5} className="text-fg-2">No active pass.</td></tr>}
                  {rows.map((s) => {
                    const st = passStatus(s);
                    const a = byId.get(s.address_id);
                    return (
                      <tr key={s.id} className={selected === s.id ? "bg-surface-2" : ""}>
                        <th scope="row">
                          <button type="button" className="min-h-11 text-left font-extrabold underline decoration-line underline-offset-4 hover:decoration-ink" aria-pressed={selected === s.id} onClick={() => setSelected(s.id)}>
                            {a?.label || a?.line1 || "Address"}
                          </button>
                          {(s.request_id || s.held_by) && <span className="block text-[12.5px] font-medium text-fg-3">Held by {s.held_by || "the person who asked"}</span>}
                        </th>
                        <td className="!align-middle">{SCOPE_NAME[s.scope] ?? s.scope}</td>
                        <td className="!align-middle"><span className={`status ${st.cls}`}>{st.text}</span></td>
                        <td className="!align-middle font-mono">{s.max_accesses != null ? `${s.access_count}/${s.max_accesses}` : s.access_count}</td>
                        <td className="!align-middle whitespace-nowrap text-fg-2">{fmt(s.created_at)}</td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
            <div className="min-w-0 flex-[1_1_320px]">
              {current ? (
                <PassDetail share={current} address={byId.get(current.address_id)} onChanged={reload} />
              ) : (
                <div className="panel p-6 text-fg-2">Select a pass to see its link, QR code, who holds access and its log.</div>
              )}
            </div>
          </div>
        </>
      )}
      {creating && data && <PassDialog addresses={data.addresses} onClose={() => setCreating(false)} onCreated={(s) => { setSelected(s.id); reload(); }} />}
    </>
  );
}
