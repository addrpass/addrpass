"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useCallback, useEffect, useRef, useState } from "react";
import { Spinner } from "@/components/AuthCard";
import { Mark } from "@/components/Logo";
import * as api from "@/lib/api";
import { useAuth } from "@/lib/auth";

const EMPTY = { label: "", line1: "", line2: "", city: "", state: "", post_code: "", country: "", phone: "" };
const SCOPE_NAME: Record<string, string> = { full: "Full", delivery: "Delivery", zone: "Zone", verify: "Verify" };
const fmt = (iso: string) => new Date(iso).toLocaleString(undefined, { day: "numeric", month: "short", hour: "2-digit", minute: "2-digit" });

function passStatus(s: api.Share): { text: string; cls: string } {
  if (!s.active) return { text: "Revoked", cls: "status-idle" };
  if (s.expires_at && new Date(s.expires_at) < new Date()) return { text: "Expired", cls: "status-idle" };
  if (s.max_accesses != null && s.access_count >= s.max_accesses) return { text: "Used up", cls: "status-warn" };
  return { text: "Active", cls: "status-live" };
}

/** Native dialog: focus trap, Escape and backdrop come from the browser. */
function Dialog({ title, onClose, children }: { title: string; onClose: () => void; children: React.ReactNode }) {
  const ref = useRef<HTMLDialogElement>(null);
  useEffect(() => {
    const d = ref.current;
    if (d && !d.open) d.showModal();
  }, []);
  return (
    <dialog ref={ref} onClose={onClose} onClick={(e) => e.target === ref.current && onClose()} aria-labelledby="dlg-h" className="m-auto w-[min(480px,calc(100vw-24px))] rounded-2xl border border-line p-0 text-ink backdrop:bg-ink/40">
      <div className="flex flex-col gap-4 p-6">
        <div className="flex items-start justify-between gap-4">
          <h2 id="dlg-h" className="text-xl font-extrabold">{title}</h2>
          <button type="button" onClick={onClose} aria-label="Close" className="-m-2 flex h-11 w-11 items-center justify-center rounded-lg text-fg-2 hover:bg-bg-2">
            <svg aria-hidden="true" width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round"><path d="M6 6l12 12M18 6L6 18" /></svg>
          </button>
        </div>
        {children}
      </div>
    </dialog>
  );
}

function AddressDialog({ onClose, onSaved }: { onClose: () => void; onSaved: () => void }) {
  const { token } = useAuth();
  const [form, setForm] = useState(EMPTY);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const set = (k: keyof typeof EMPTY) => (e: React.ChangeEvent<HTMLInputElement>) => setForm({ ...form, [k]: e.target.value });

  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!token) return;
    setBusy(true);
    setError("");
    try {
      await api.createAddress(token, form);
      onSaved();
      onClose();
    } catch (err: unknown) {
      setError(err instanceof Error ? err.message : "The address could not be saved.");
      setBusy(false);
    }
  };

  return (
    <Dialog title="New address" onClose={onClose}>
      <form onSubmit={submit} className="grid grid-cols-2 gap-3">
        {error && <p role="alert" className="notice-err col-span-2">{error}</p>}
        <label className="field col-span-2">Label<input className="input" placeholder="Home" value={form.label} onChange={set("label")} /></label>
        <label className="field col-span-2">Address line 1<input className="input" required autoComplete="address-line1" value={form.line1} onChange={set("line1")} /></label>
        <label className="field col-span-2">Address line 2 (optional)<input className="input" autoComplete="address-line2" value={form.line2} onChange={set("line2")} /></label>
        <label className="field">Postcode<input className="input" required autoComplete="postal-code" value={form.post_code} onChange={set("post_code")} /></label>
        <label className="field">City<input className="input" required autoComplete="address-level2" value={form.city} onChange={set("city")} /></label>
        <label className="field">State or region (optional)<input className="input" autoComplete="address-level1" value={form.state} onChange={set("state")} /></label>
        <label className="field">Country code<input className="input uppercase" required maxLength={2} placeholder="NL" autoComplete="country" value={form.country} onChange={set("country")} /></label>
        <label className="field col-span-2">Phone (optional)<input className="input" type="tel" autoComplete="tel" value={form.phone} onChange={set("phone")} /></label>
        <p className="col-span-2 text-[13px] text-fg-3">The address is encrypted before it is stored.</p>
        <button type="submit" className="btn col-span-2" disabled={busy}>{busy ? "Saving…" : "Save address"}</button>
      </form>
    </Dialog>
  );
}

function PassDialog({ addresses, initial, onClose, onCreated }: { addresses: api.Address[]; initial: string; onClose: () => void; onCreated: (s: api.Share) => void }) {
  const { token } = useAuth();
  const [addressId, setAddressId] = useState(initial);
  const [scope, setScope] = useState<api.ShareScope>("delivery");
  const [days, setDays] = useState("14");
  const [max, setMax] = useState("");
  const [pin, setPin] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");

  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!token) return;
    setBusy(true);
    setError("");
    try {
      const input: api.CreateShareInput = { address_id: addressId, access_type: "public", scope };
      if (days) input.expires_at = new Date(Date.now() + Number(days) * 86400000).toISOString();
      if (max) input.max_accesses = Number(max);
      if (pin) input.pin = pin;
      const resp = await api.createShare(token, input);
      onCreated(resp.share);
      onClose();
    } catch (err: unknown) {
      setError(err instanceof Error ? err.message : "The pass could not be created.");
      setBusy(false);
    }
  };

  return (
    <Dialog title="New pass" onClose={onClose}>
      <form onSubmit={submit} className="grid grid-cols-2 gap-3">
        {error && <p role="alert" className="notice-err col-span-2">{error}</p>}
        <label className="field col-span-2">
          Address
          <select className="input" value={addressId} onChange={(e) => setAddressId(e.target.value)}>
            {addresses.map((a) => <option key={a.id} value={a.id}>{a.label || a.line1}</option>)}
          </select>
        </label>
        <label className="field col-span-2">
          Scope
          <select className="input" value={scope} onChange={(e) => setScope(e.target.value as api.ShareScope)}>
            <option value="full">Full: address and phone</option>
            <option value="delivery">Delivery: address, no phone</option>
            <option value="zone">Zone: city, postcode, country</option>
            <option value="verify">Verify: country only</option>
          </select>
        </label>
        <label className="field">
          Expires
          <select className="input" value={days} onChange={(e) => setDays(e.target.value)}>
            <option value="1">In 1 day</option>
            <option value="7">In 7 days</option>
            <option value="14">In 14 days</option>
            <option value="30">In 30 days</option>
            <option value="">Never</option>
          </select>
        </label>
        <label className="field">Access limit (optional)<input className="input" type="number" min={1} placeholder="No limit" value={max} onChange={(e) => setMax(e.target.value)} /></label>
        <label className="field col-span-2">PIN (optional)<input className="input font-mono" inputMode="numeric" autoComplete="off" value={pin} onChange={(e) => setPin(e.target.value)} /></label>
        <button type="submit" className="btn col-span-2" disabled={busy || !addressId}>{busy ? "Creating…" : "Create pass"}</button>
      </form>
    </Dialog>
  );
}

function PassDetail({ share, address, onRevoke }: { share: api.Share; address?: api.Address; onRevoke: () => void }) {
  const { token } = useAuth();
  const [logs, setLogs] = useState<api.AccessLog[] | null>(null);
  const [copied, setCopied] = useState(false);
  const [confirming, setConfirming] = useState(false);
  const url = api.passURL(share.token);
  const st = passStatus(share);

  useEffect(() => {
    if (!token) return;
    setLogs(null);
    setConfirming(false);
    api.getAccessLogs(token, share.id).then(setLogs).catch(() => setLogs([]));
  }, [token, share.id, share.access_count]);

  const copy = async () => {
    try {
      await navigator.clipboard.writeText(url);
      setCopied(true);
      setTimeout(() => setCopied(false), 2000);
    } catch {
      /* the link stays selectable */
    }
  };

  return (
    <aside aria-label="Pass detail" className="panel flex flex-col gap-4 p-5">
      <div className="flex items-center justify-between gap-3">
        <h2 className="text-lg font-extrabold">{address?.label || address?.line1 || "Pass"}</h2>
        <span className={`status ${st.cls}`}>{st.text}</span>
      </div>
      {/* eslint-disable-next-line @next/next/no-img-element */}
      <img src={api.getQRCodeURL(share.token)} alt="QR code of this pass" width={168} height={168} className="self-center rounded-xl border border-line p-2" />
      <div className="flex gap-2">
        <input readOnly aria-label="Pass link" value={url} onFocus={(e) => e.target.select()} className="input min-w-0 flex-1 font-mono !text-[12.5px]" />
        <button type="button" className="btn btn-quiet" onClick={copy}>{copied ? "Copied" : "Copy"}</button>
      </div>
      <dl className="grid grid-cols-2 gap-x-4 gap-y-3 text-sm">
        {[
          ["Scope", SCOPE_NAME[share.scope] ?? share.scope],
          ["PIN", share.has_pin ? "Required" : "None"],
          ["Expires", share.expires_at ? fmt(share.expires_at) : "Never"],
          ["Accesses", share.max_accesses != null ? `${share.access_count} of ${share.max_accesses}` : String(share.access_count)],
        ].map(([k, v]) => (
          <div key={k}><dt className="text-fg-3">{k}</dt><dd className="font-bold">{v}</dd></div>
        ))}
      </dl>
      <div>
        <h3 className="label mb-2 text-fg-3">Access log</h3>
        {logs === null ? (
          <p className="text-sm text-fg-3">Loading…</p>
        ) : logs.length === 0 ? (
          <p className="text-sm text-fg-2">No access yet.</p>
        ) : (
          <ul className="flex max-h-56 flex-col overflow-y-auto text-sm">
            {logs.map((l) => (
              <li key={l.id} className="flex items-center justify-between gap-3 border-b border-line-2 py-2 last:border-b-0">
                <span className="min-w-0">
                  <span className="block truncate font-semibold">
                    {l.business_name || l.ip || "Unknown"}
                    {l.courier_id ? ` · courier ${l.courier_id}` : ""}
                  </span>
                  <span className="block text-[12.5px] text-fg-3">
                    {l.event === "scan" ? "Scan at the door" : l.event === "delivered" ? "Marked delivered" : "Read"}
                    {l.outcome === "refused" ? ` · refused${l.reason ? `: ${l.reason}` : ""}` : ""}
                  </span>
                </span>
                {l.outcome === "refused" && <span className="status status-warn">Refused</span>}
                <time dateTime={l.access_at} className="flex-none font-mono text-[12.5px] text-fg-3">{fmt(l.access_at)}</time>
              </li>
            ))}
          </ul>
        )}
      </div>
      {share.active &&
        (confirming ? (
          <div className="flex flex-col gap-2 rounded-xl bg-err-bg p-3">
            <p className="text-sm font-semibold text-err">Revoke this pass? Everyone holding it loses access. This cannot be undone.</p>
            <div className="flex gap-2">
              <button type="button" className="btn btn-quiet flex-1" onClick={() => setConfirming(false)}>Keep</button>
              <button type="button" className="btn flex-1 !bg-err" onClick={onRevoke}>Revoke</button>
            </div>
          </div>
        ) : (
          <button type="button" className="btn btn-danger" onClick={() => setConfirming(true)}>Revoke pass</button>
        ))}
    </aside>
  );
}

export default function DashboardPage() {
  const { user, token, loading: authLoading, logout } = useAuth();
  const router = useRouter();
  const [addresses, setAddresses] = useState<api.Address[]>([]);
  const [shares, setShares] = useState<api.Share[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [selected, setSelected] = useState<string | null>(null);
  const [dialog, setDialog] = useState<null | "address" | { pass: string }>(null);
  const [removing, setRemoving] = useState<string | null>(null);

  const load = useCallback(async () => {
    if (!token) return;
    try {
      const [a, s] = await Promise.all([api.listAddresses(token), api.listShares(token)]);
      setAddresses(a ?? []);
      setShares(s ?? []);
      setError("");
    } catch (err: unknown) {
      setError(err instanceof Error ? err.message : "The dashboard could not be loaded.");
    } finally {
      setLoading(false);
    }
  }, [token]);

  useEffect(() => {
    if (authLoading) return;
    if (!user) {
      router.push("/login");
      return;
    }
    if (!user.email_verified) {
      router.push("/verify");
      return;
    }
    load();
  }, [authLoading, user, router, load]);

  if (authLoading || !user || !user.email_verified) return <div className="min-h-screen bg-bg"><Spinner label="Loading…" /></div>;

  const byId = new Map(addresses.map((a) => [a.id, a]));
  const current = shares.find((s) => s.id === selected) ?? null;

  const revoke = async (id: string) => {
    if (!token) return;
    try {
      await api.revokeShare(token, id);
      await load();
    } catch (err: unknown) {
      setError(err instanceof Error ? err.message : "The pass could not be revoked.");
    }
  };
  const removeAddress = async (id: string) => {
    if (!token) return;
    try {
      await api.deleteAddress(token, id);
      setRemoving(null);
      await load();
    } catch (err: unknown) {
      setError(err instanceof Error ? err.message : "The address could not be deleted.");
    }
  };

  return (
    <div className="min-h-screen bg-bg text-[15px]">
      <header className="flex flex-wrap items-center gap-x-6 gap-y-2 border-b border-line bg-white px-4 py-2.5 sm:px-6">
        <Link href="/" className="flex items-center gap-2.5 font-extrabold"><Mark size={24} />AddrPass</Link>
        <span className="flex-1" />
        <span className="hidden text-sm text-fg-2 sm:block">{user.email}</span>
        <button type="button" className="btn btn-quiet !min-h-11 !text-sm" onClick={() => { logout(); router.push("/"); }}>Sign out</button>
      </header>

      <main className="mx-auto flex max-w-[1180px] flex-col gap-8 px-4 py-8 sm:px-6">
        {error && <p role="alert" className="notice-err">{error}</p>}

        <section aria-labelledby="addr-h" className="flex flex-col gap-3">
          <div className="flex items-center justify-between gap-3">
            <h1 id="addr-h" className="text-xl font-extrabold">Addresses</h1>
            <button type="button" className="btn" onClick={() => setDialog("address")}>New address</button>
          </div>
          {loading ? (
            <Spinner label="Loading addresses…" />
          ) : addresses.length === 0 ? (
            <div className="panel flex flex-col items-start gap-3 p-6">
              <p className="font-bold">No address stored yet.</p>
              <p className="text-fg-2">Add one address. Then issue a pass for each party that needs it.</p>
              <button type="button" className="btn" onClick={() => setDialog("address")}>Add an address</button>
            </div>
          ) : (
            <ul className="grid gap-3 [grid-template-columns:repeat(auto-fill,minmax(260px,1fr))]">
              {addresses.map((a) => (
                <li key={a.id} className="panel flex flex-col gap-3 p-4">
                  <div>
                    <p className="font-extrabold">{a.label || "Address"}</p>
                    <p className="text-sm text-fg-2">{[a.line1, a.line2].filter(Boolean).join(", ")}</p>
                    <p className="text-sm text-fg-2">{[a.post_code, a.city, a.country].filter(Boolean).join(" ")}</p>
                  </div>
                  {removing === a.id ? (
                    <div className="flex flex-col gap-2 rounded-xl bg-err-bg p-3">
                      <p className="text-sm font-semibold text-err">Delete this address and its passes?</p>
                      <div className="flex gap-2">
                        <button type="button" className="btn btn-quiet flex-1" onClick={() => setRemoving(null)}>Keep</button>
                        <button type="button" className="btn flex-1 !bg-err" onClick={() => removeAddress(a.id)}>Delete</button>
                      </div>
                    </div>
                  ) : (
                    <div className="mt-auto flex gap-2">
                      <button type="button" className="btn flex-1" onClick={() => setDialog({ pass: a.id })}>New pass</button>
                      <button type="button" className="btn btn-quiet" onClick={() => setRemoving(a.id)} aria-label={`Delete ${a.label || a.line1}`}>Delete</button>
                    </div>
                  )}
                </li>
              ))}
            </ul>
          )}
        </section>

        {addresses.length > 0 && (
          <section aria-labelledby="pass-h" className="flex flex-col gap-3">
            <h2 id="pass-h" className="text-xl font-extrabold">Passes</h2>
            {shares.length === 0 ? (
              <div className="panel p-6 text-fg-2">No pass issued yet. A pass is a link or QR code that reveals only what its scope allows.</div>
            ) : (
              <div className="flex flex-wrap items-start gap-4">
                <div className="panel min-w-0 flex-[2_1_520px] overflow-x-auto">
                  <table className="t min-w-[560px] text-sm">
                    <thead>
                      <tr>
                        <th scope="col" className="w-[30%]">Address</th>
                        <th scope="col" className="w-[16%]">Scope</th>
                        <th scope="col" className="w-[18%]">Status</th>
                        <th scope="col" className="w-[16%]">Accesses</th>
                        <th scope="col" className="w-[20%]">Created</th>
                      </tr>
                    </thead>
                    <tbody>
                      {shares.map((s) => {
                        const st = passStatus(s);
                        const a = byId.get(s.address_id);
                        return (
                          <tr key={s.id} className={selected === s.id ? "bg-surface-2" : ""}>
                            <th scope="row">
                              <button type="button" className="min-h-11 text-left font-extrabold underline decoration-line underline-offset-4 hover:decoration-ink" aria-pressed={selected === s.id} onClick={() => setSelected(s.id)}>
                                {a?.label || a?.line1 || "Address"}
                              </button>
                            </th>
                            <td className="!align-middle">{SCOPE_NAME[s.scope] ?? s.scope}</td>
                            <td className="!align-middle"><span className={`status ${st.cls}`}>{st.text}</span></td>
                            <td className="!align-middle font-mono">{s.max_accesses != null ? `${s.access_count}/${s.max_accesses}` : s.access_count}</td>
                            <td className="!align-middle text-fg-2">{fmt(s.created_at)}</td>
                          </tr>
                        );
                      })}
                    </tbody>
                  </table>
                </div>
                <div className="min-w-0 flex-[1_1_300px]">
                  {current ? (
                    <PassDetail share={current} address={byId.get(current.address_id)} onRevoke={() => revoke(current.id)} />
                  ) : (
                    <div className="panel p-6 text-fg-2">Select a pass to see its link, QR code and access log.</div>
                  )}
                </div>
              </div>
            )}
          </section>
        )}
      </main>

      {dialog === "address" && <AddressDialog onClose={() => setDialog(null)} onSaved={load} />}
      {dialog && typeof dialog === "object" && (
        <PassDialog
          addresses={addresses}
          initial={dialog.pass}
          onClose={() => setDialog(null)}
          onCreated={(s) => {
            setSelected(s.id);
            load();
          }}
        />
      )}
    </div>
  );
}
