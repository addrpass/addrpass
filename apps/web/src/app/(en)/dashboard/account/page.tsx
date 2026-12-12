"use client";

import Link from "next/link";
import { useState } from "react";
import { Dialog, Loading, Meter, PageHead, fmtDay, msg, useLoad } from "@/components/dash/ui";
import * as api from "@/lib/api";
import { useAuth } from "@/lib/auth";

function Profile() {
  const { user, token, setAuth } = useAuth();
  const [name, setName] = useState(user?.name ?? "");
  const [state, setState] = useState<{ busy?: boolean; ok?: boolean; error?: string }>({});
  if (!user) return null;
  const save = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!token) return;
    setState({ busy: true });
    try {
      setAuth(token, await api.updateName(token, name.trim()));
      setState({ ok: true });
    } catch (err) {
      setState({ error: msg(err, "The name could not be saved.") });
    }
  };
  return (
    <section aria-labelledby="prof-h" className="panel flex flex-col gap-4 p-5">
      <h2 id="prof-h" className="text-lg font-extrabold">Profile</h2>
      <form onSubmit={save} className="flex max-w-[460px] flex-col gap-3">
        {state.error && <p role="alert" className="notice-err">{state.error}</p>}
        <label className="field">Name<input className="input" maxLength={100} autoComplete="name" value={name} onChange={(e) => { setName(e.target.value); setState({}); }} /></label>
        <div className="field">
          <span>Email</span>
          <p className="flex flex-wrap items-center gap-2 font-medium">{user.email}<span className="status status-live">Confirmed</span></p>
        </div>
        <p className="text-[13px] text-fg-3">Member since {fmtDay(user.created_at)}.</p>
        <div className="flex items-center gap-3">
          <button type="submit" className="btn" disabled={state.busy || name.trim() === user.name}>{state.busy ? "Saving…" : "Save name"}</button>
          {state.ok && <span role="status" className="text-sm font-semibold text-live">Saved</span>}
        </div>
      </form>
    </section>
  );
}

function Password() {
  const { token } = useAuth();
  const [cur, setCur] = useState("");
  const [next, setNext] = useState("");
  const [state, setState] = useState<{ busy?: boolean; ok?: boolean; error?: string }>({});
  const save = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!token) return;
    setState({ busy: true });
    try {
      await api.changePassword(token, cur, next);
      setCur("");
      setNext("");
      setState({ ok: true });
    } catch (err) {
      setState({ error: msg(err, "The password could not be changed.") });
    }
  };
  return (
    <section aria-labelledby="pw-h" className="panel flex flex-col gap-4 p-5">
      <h2 id="pw-h" className="text-lg font-extrabold">Password</h2>
      <form onSubmit={save} className="flex max-w-[460px] flex-col gap-3">
        {state.error && <p role="alert" className="notice-err">{state.error}</p>}
        <label className="field">Current password<input className="input" type="password" required autoComplete="current-password" value={cur} onChange={(e) => setCur(e.target.value)} /></label>
        <label className="field">New password<input className="input" type="password" required minLength={8} maxLength={72} autoComplete="new-password" value={next} onChange={(e) => setNext(e.target.value)} /><span className="text-[13px] font-medium text-fg-3">At least 8 characters.</span></label>
        <div className="flex items-center gap-3">
          <button type="submit" className="btn" disabled={state.busy}>{state.busy ? "Changing…" : "Change password"}</button>
          {state.ok && <span role="status" className="text-sm font-semibold text-live">Password changed</span>}
        </div>
      </form>
    </section>
  );
}

function Plan() {
  const { data, error } = useLoad((t) => api.getUsage(t));
  const history = data?.history ?? [];
  const peak = Math.max(1, ...history.map((h) => h.resolutions));
  return (
    <section aria-labelledby="plan-h" className="panel flex flex-col gap-4 p-5">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <h2 id="plan-h" className="text-lg font-extrabold">Plan and usage</h2>
        <Link href="/pricing" className="inline-flex min-h-11 items-center text-sm font-bold text-deep underline">Compare plans</Link>
      </div>
      {error && <p role="alert" className="notice-err">{error}</p>}
      {!data ? (
        <Loading />
      ) : (
        <>
          <p className="text-fg-2">
            You are on the <strong className="capitalize text-ink">{data.plan}</strong> plan.{" "}
            {data.hard_limit ? "When a limit is reached, new reads are refused until next month." : "Reads above the included amount are billed as overage."}
          </p>
          <div className="grid gap-3 [grid-template-columns:repeat(auto-fit,minmax(190px,1fr))]">
            <Meter label="Addresses" used={data.addresses_used ?? 0} limit={data.addresses_limit ?? -1} />
            <Meter label="Passes" used={data.shares_used ?? 0} limit={data.shares_limit ?? -1} />
            <Meter label={`Reads in ${data.month}`} used={data.resolutions_used} limit={data.resolutions_limit} />
          </div>
          {history.length > 0 && (
            <table className="t max-w-[460px] text-sm">
              <caption className="label pb-2 text-left text-fg-3">Reads per month</caption>
              <tbody>
                {history.map((h) => (
                  <tr key={h.month}>
                    <th scope="row" className="w-24 whitespace-nowrap font-mono text-[12.5px] font-medium">{h.month}</th>
                    <td><div aria-hidden="true" className="h-2 rounded-full bg-violet" style={{ width: `${Math.max(2, (h.resolutions / peak) * 100)}%` }} /></td>
                    <td className="w-14 text-right font-mono font-bold">{h.resolutions}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          )}
        </>
      )}
    </section>
  );
}

function Danger() {
  const { token } = useAuth();
  const [open, setOpen] = useState(false);
  const [password, setPassword] = useState("");
  const [state, setState] = useState<{ busy?: boolean; error?: string }>({});
  const remove = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!token) return;
    setState({ busy: true });
    try {
      await api.deleteAccount(token, password);
      // A full navigation: clearing the session in place would let the
      // dashboard guard redirect to the sign-in page first.
      localStorage.removeItem("addrpass_token");
      window.location.assign("/");
    } catch (err) {
      setState({ error: msg(err, "The account could not be deleted.") });
    }
  };
  return (
    <section aria-labelledby="del-h" className="panel flex flex-col items-start gap-3 border-[#f3c9c5] p-5">
      <h2 id="del-h" className="text-lg font-extrabold">Delete account</h2>
      <p className="max-w-[600px] text-fg-2">Deletes your addresses, passes, access logs, businesses, keys and webhooks. Every pass stops working at once. This cannot be undone.</p>
      <button type="button" className="btn btn-danger" onClick={() => setOpen(true)}>Delete my account</button>
      {open && (
        <Dialog title="Delete your account?" onClose={() => { setOpen(false); setPassword(""); setState({}); }}>
          <form onSubmit={remove} className="flex flex-col gap-3">
            {state.error && <p role="alert" className="notice-err">{state.error}</p>}
            <p className="text-fg-2">Everything you stored is removed for good. Enter your password to confirm.</p>
            <label className="field">Password<input className="input" type="password" required autoComplete="current-password" value={password} onChange={(e) => setPassword(e.target.value)} /></label>
            <div className="flex flex-wrap justify-end gap-2">
              <button type="button" className="btn btn-quiet" onClick={() => setOpen(false)}>Cancel</button>
              <button type="submit" className="btn !bg-err" disabled={state.busy || !password}>{state.busy ? "Deleting…" : "Delete account"}</button>
            </div>
          </form>
        </Dialog>
      )}
    </section>
  );
}

export default function AccountPage() {
  return (
    <>
      <PageHead title="Account and plan" />
      <Profile />
      <Plan />
      <Password />
      <Danger />
    </>
  );
}
