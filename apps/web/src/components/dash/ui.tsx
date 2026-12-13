"use client";

import Link from "next/link";
import { useCallback, useEffect, useRef, useState } from "react";
import Landscape from "@/components/Landscape";
import * as api from "@/lib/api";
import { useAuth } from "@/lib/auth";

export const SCOPE_NAME: Record<string, string> = { full: "Full", delivery: "Delivery", zone: "Zone", verify: "Verify" };
export const SCOPE_HELP: Record<string, string> = {
  full: "Address and phone",
  delivery: "Address, no phone",
  zone: "City, postcode, country",
  verify: "Country only",
};
export const SCOPES = ["full", "delivery", "zone", "verify"] as const;

export const fmt = (iso: string) => new Date(iso).toLocaleString(undefined, { day: "numeric", month: "short", hour: "2-digit", minute: "2-digit" });
export const fmtDay = (iso: string) => new Date(iso).toLocaleDateString(undefined, { day: "numeric", month: "short", year: "numeric" });
export const msg = (err: unknown, fallback: string) => (err instanceof Error && err.message ? err.message : fallback);

export function passStatus(s: api.Share): { text: string; cls: string; live: boolean } {
  if (!s.active) return { text: "Revoked", cls: "status-idle", live: false };
  if (s.expires_at && new Date(s.expires_at) < new Date()) return { text: "Expired", cls: "status-idle", live: false };
  if (s.max_accesses != null && s.access_count >= s.max_accesses) return { text: "Used up", cls: "status-warn", live: false };
  return { text: "Active", cls: "status-live", live: true };
}

export function eventText(l: api.AccessLog) {
  return l.event === "scan" ? "Scan at the door" : l.event === "delivered" ? "Marked delivered" : l.event === "export" ? "Exported to a file" : "Read";
}

/** Loads data with the signed-in token. `data` stays null until the first answer. */
export function useLoad<T>(fn: (token: string) => Promise<T>, deps: unknown[] = []) {
  const { token } = useAuth();
  const [data, setData] = useState<T | null>(null);
  const [error, setError] = useState("");
  // eslint-disable-next-line react-hooks/exhaustive-deps
  const run = useCallback(fn, deps);
  const reload = useCallback(async () => {
    if (!token) return;
    try {
      setData(await run(token));
      setError("");
    } catch (err) {
      setError(msg(err, "This could not be loaded."));
    }
  }, [token, run]);
  useEffect(() => {
    setData(null);
    reload();
  }, [reload]);
  return { data, error, reload, setError };
}

export function PageHead({ title, lead, children }: { title: string; lead?: string; children?: React.ReactNode }) {
  return (
    <div className="flex flex-wrap items-end justify-between gap-x-6 gap-y-3">
      <div className="min-w-0">
        <h1 className="h-display text-[32px] !leading-[1.1]">{title}</h1>
        {lead && <p className="mt-1 max-w-[640px] text-fg-2">{lead}</p>}
      </div>
      {children && <div className="flex flex-wrap gap-2">{children}</div>}
    </div>
  );
}

export function Empty({ title, children, action }: { title: string; children?: React.ReactNode; action?: React.ReactNode }) {
  return (
    <div className="panel flex flex-col items-start gap-3 p-6">
      <p className="font-extrabold">{title}</p>
      {children && <div className="max-w-[560px] text-fg-2">{children}</div>}
      {action}
    </div>
  );
}

export function Loading({ label = "Loading…" }: { label?: string }) {
  return (
    <p role="status" className="flex items-center gap-3 py-8 text-fg-2">
      <span aria-hidden="true" className="h-5 w-5 animate-spin rounded-full border-[3px] border-violet border-t-transparent" />
      {label}
    </p>
  );
}

/** Native dialog: focus trap, Escape and backdrop come from the browser. */
export function Dialog({ title, onClose, children, wide = false }: { title: string; onClose: () => void; children: React.ReactNode; wide?: boolean }) {
  const ref = useRef<HTMLDialogElement>(null);
  useEffect(() => {
    const d = ref.current;
    if (d && !d.open) d.showModal();
  }, []);
  return (
    <dialog
      ref={ref}
      onClose={onClose}
      onClick={(e) => e.target === ref.current && onClose()}
      aria-labelledby="dlg-h"
      className={`m-auto rounded-2xl border border-line p-0 text-ink backdrop:bg-ink/40 ${wide ? "w-[min(560px,calc(100vw-24px))]" : "w-[min(480px,calc(100vw-24px))]"}`}
    >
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

/** Confirmation for an action that cannot be undone. The button names the action. */
export function Confirm({ title, body, action, onCancel, onConfirm }: { title: string; body: string; action: string; onCancel: () => void; onConfirm: () => Promise<void> | void }) {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const go = async () => {
    setBusy(true);
    setError("");
    try {
      await onConfirm();
    } catch (err) {
      setError(msg(err, "That did not work. Try again."));
      setBusy(false);
    }
  };
  return (
    <Dialog title={title} onClose={onCancel}>
      {error && <p role="alert" className="notice-err">{error}</p>}
      <p className="text-fg-2">{body}</p>
      <div className="flex flex-wrap justify-end gap-2">
        <button type="button" className="btn btn-quiet" onClick={onCancel}>Cancel</button>
        <button type="button" className="btn !bg-err" disabled={busy} onClick={go}>{busy ? "Working…" : action}</button>
      </div>
    </Dialog>
  );
}

export function CopyField({ label, value, mono = true }: { label: string; value: string; mono?: boolean }) {
  const [copied, setCopied] = useState(false);
  const copy = async () => {
    try {
      await navigator.clipboard.writeText(value);
      setCopied(true);
      setTimeout(() => setCopied(false), 2000);
    } catch {
      /* the value stays selectable */
    }
  };
  return (
    <div className="flex flex-col gap-1.5">
      <span className="text-sm font-bold">{label}</span>
      <div className="flex gap-2">
        <input readOnly aria-label={label} value={value} onFocus={(e) => e.target.select()} className={`input min-w-0 flex-1 !text-[13px] ${mono ? "font-mono" : ""}`} />
        <button type="button" className="btn btn-quiet" onClick={copy} aria-live="polite">{copied ? "Copied" : "Copy"}</button>
      </div>
    </div>
  );
}

/** Shown once after a credential is created. The secret cannot be read again. */
export function SecretDialog({ title, fields, onClose }: { title: string; fields: { label: string; value: string }[]; onClose: () => void }) {
  return (
    <Dialog title={title} onClose={onClose} wide>
      <p className="rounded-[10px] bg-warn-bg px-3 py-2.5 text-sm font-semibold text-warn">Copy the secret now. It is shown once and cannot be read again.</p>
      {fields.map((f) => <CopyField key={f.label} label={f.label} value={f.value} />)}
      <button type="button" className="btn self-end" onClick={onClose}>Done</button>
    </Dialog>
  );
}

/** Usage against a plan limit, as one cell of a .meters row. A limit of -1 is unlimited. */
export function Meter({ label, used, limit, href }: { label: string; used: number; limit: number; href?: string }) {
  const unlimited = limit < 0;
  const pct = unlimited || limit === 0 ? 0 : Math.min(100, Math.round((used / limit) * 100));
  const full = !unlimited && used >= limit;
  const body = (
    <>
      <p className="label text-fg-3">{label}</p>
      <p className="mt-1 font-display text-[30px] font-extrabold leading-[1.1] tracking-tight">
        {used}
        <span className="font-sans text-[15px] font-semibold tracking-normal text-fg-3"> {unlimited ? "no limit" : `of ${limit}`}</span>
      </p>
      {!unlimited && (
        <div className="mt-3 h-1.5 overflow-hidden rounded-full bg-bg-2" role="img" aria-label={`${used} of ${limit} used`}>
          <div className={`h-full rounded-full ${full ? "bg-warn" : "bg-violet"}`} style={{ width: `${pct}%` }} />
        </div>
      )}
    </>
  );
  return href ? <Link href={href} className="meter hover:bg-surface-2">{body}</Link> : <div className="meter">{body}</div>;
}

/** How often a pass was read, against its limit if it has one. */
export const readsText = (s: api.Share) => (s.max_accesses != null ? `${s.access_count} of ${s.max_accesses}` : String(s.access_count));

/** The newest pass that still works, in a framed dawn: its scope, its limits and its code. */
export function LatestPass({ share, name }: { share: api.Share; name: string }) {
  const reads = share.max_accesses != null ? `${readsText(share)} reads` : `${share.access_count} ${share.access_count === 1 ? "read" : "reads"}`;
  return (
    <section aria-labelledby="latest-h" className="scene flex flex-wrap items-center gap-5 !rounded-2xl px-5 pb-8 pt-6 sm:px-7">
      <Landscape height={58} />
      <div className="relative min-w-0 flex-[1_1_220px] pb-8">
        <p className="label">Latest pass</p>
        <h2 id="latest-h" className="h-display mt-0.5 break-words text-[28px] !leading-[1.15]">{name}</h2>
      </div>
      <div className="scene-card relative flex min-w-0 flex-[0_1_480px] items-center justify-between gap-5 px-5 py-4">
        <div className="min-w-0">
          <p className="font-extrabold">{SCOPE_NAME[share.scope] ?? share.scope} scope</p>
          <p className="text-fg-2">{reads}, {share.expires_at ? `expires ${fmt(share.expires_at)}` : "no expiry"}</p>
          <Link href={`/dashboard/passes/?pass=${share.id}`} className="inline-flex min-h-11 items-center text-sm font-bold text-deep underline">Open this pass</Link>
        </div>
        {/* eslint-disable-next-line @next/next/no-img-element */}
        <img src={api.getQRCodeURL(share.token)} alt="QR code of the latest pass" width={84} height={84} className="flex-none" />
      </div>
    </section>
  );
}

export function ActivityRow({ l, where }: { l: api.AccessLog; where?: string }) {
  return (
    <li className="flex items-center justify-between gap-3 border-b border-line-2 py-2.5 last:border-b-0">
      <span className="min-w-0">
        <span className="block truncate font-semibold">
          {l.reader_name || l.business_name || l.ip || "Unknown"}
          {l.courier_id ? ` · courier ${l.courier_id}` : ""}
        </span>
        <span className="block truncate text-[12.5px] text-fg-3">
          {eventText(l)}
          {where ? ` · ${where}` : ""}
          {l.outcome === "refused" ? ` · refused${l.reason ? `: ${l.reason}` : ""}` : ""}
        </span>
      </span>
      {l.outcome === "refused" && <span className="status status-warn">Refused</span>}
      <time dateTime={l.access_at} className="flex-none font-mono text-[12.5px] text-fg-3">{fmt(l.access_at)}</time>
    </li>
  );
}
