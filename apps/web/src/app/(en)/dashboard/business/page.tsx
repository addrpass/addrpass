"use client";

import Link from "next/link";
import { useState } from "react";
import { BusinessPicker, useBusiness } from "@/components/dash/Shell";
import { CopyField, Loading, PageHead, SCOPE_NAME, fmt, fmtDay, msg, useLoad } from "@/components/dash/ui";
import * as api from "@/lib/api";
import { useAuth } from "@/lib/auth";

function CreateForm({ first }: { first: boolean }) {
  const { token } = useAuth();
  const { reload, select } = useBusiness();
  const [name, setName] = useState("");
  const [state, setState] = useState<{ busy?: boolean; error?: string }>({});
  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!token) return;
    setState({ busy: true });
    try {
      const b = await api.createBusiness(token, name.trim());
      await reload();
      select(b.id);
      setName("");
      setState({});
    } catch (err) {
      setState({ error: msg(err, "The business could not be registered.") });
    }
  };
  return (
    <form onSubmit={submit} className="flex max-w-[460px] flex-col gap-3">
      {state.error && <p role="alert" className="notice-err">{state.error}</p>}
      <label className="field">Business name<input className="input" required maxLength={120} placeholder="Tulip Outdoor B.V." autoComplete="organization" value={name} onChange={(e) => setName(e.target.value)} /><span className="text-[13px] font-medium text-fg-3">Customers see this name when they grant access.</span></label>
      <button type="submit" className="btn self-start" disabled={state.busy || !name.trim()}>{state.busy ? "Registering…" : first ? "Register business" : "Add business"}</button>
    </form>
  );
}

function Summary({ b }: { b: api.Business }) {
  const { data, error } = useLoad(async (t) => {
    const [keys, apps, grants, labels] = await Promise.all([api.listAPIKeys(t, b.id), api.listOAuthApps(t, b.id), api.listGrants(t, b.id), api.listBusinessLabels(t, b.id)]);
    return { keys: keys ?? [], apps: apps ?? [], grants: grants ?? [], labels: labels ?? [] };
  }, [b.id]);

  const tiles = data
    ? [
        { href: "/dashboard/business/keys", label: "API keys", n: data.keys.filter((k) => k.active).length, hint: "Server-to-server access" },
        { href: "/dashboard/business/apps", label: "Sign-in apps", n: data.apps.filter((a) => a.active).length, hint: "The consent button on your checkout" },
        { href: "/dashboard/business/deliveries", label: "Labels", n: data.labels.length, hint: "Carrier labels without an address" },
      ]
    : [];
  const liveGrants = data?.grants.filter((g) => g.active) ?? [];

  return (
    <>
      <section aria-labelledby="biz-h" className="panel flex flex-col gap-4 p-5">
        <div className="flex flex-wrap items-baseline justify-between gap-2">
          <h2 id="biz-h" className="text-lg font-extrabold">{b.name}</h2>
          <p className="text-[13px] text-fg-3">Registered {fmtDay(b.created_at)}</p>
        </div>
        <div className="max-w-[560px]">
          <CopyField label="Business ID" value={b.id} />
          <p className="mt-1.5 text-[13px] text-fg-3">Give this ID to a customer or partner who grants you access to a pass. It is not a secret.</p>
        </div>
      </section>
      {error && <p role="alert" className="notice-err">{error}</p>}
      {!data ? (
        <Loading />
      ) : (
        <>
          <section aria-label="Integration" className="grid gap-3 [grid-template-columns:repeat(auto-fit,minmax(210px,1fr))]">
            {tiles.map((t) => (
              <Link key={t.href} href={t.href} className="panel block p-4 hover:border-violet">
                <p className="label text-fg-3">{t.label}</p>
                <p className="mt-1.5 font-mono text-[22px] font-bold leading-none">{t.n}</p>
                <p className="mt-3 text-[13px] text-fg-3">{t.hint}</p>
              </Link>
            ))}
          </section>
          <section aria-labelledby="gr-h" className="panel p-5">
            <h2 id="gr-h" className="font-extrabold">Access granted to {b.name}</h2>
            {data.grants.length === 0 ? (
              <p className="mt-2 max-w-[600px] text-fg-2">Nobody has granted this business access yet. A grant appears when a customer consents on your checkout, or a partner passes a delivery on to you.</p>
            ) : (
              <div className="mt-3 overflow-x-auto">
                <table className="t min-w-[560px] text-sm">
                  <thead>
                    <tr><th scope="col">Granted</th><th scope="col">From</th><th scope="col">Scope</th><th scope="col">Reads</th><th scope="col">Status</th></tr>
                  </thead>
                  <tbody>
                    {data.grants.slice(0, 20).map((g) => (
                      <tr key={g.id}>
                        <td className="whitespace-nowrap font-mono text-[12.5px] text-fg-2">{fmt(g.created_at)}</td>
                        <th scope="row" className="font-semibold">{g.from_business_name || "The address owner"}</th>
                        <td>{SCOPE_NAME[g.scope] ?? g.scope}</td>
                        <td className="font-mono">{g.max_accesses != null ? `${g.access_count}/${g.max_accesses}` : g.access_count}</td>
                        <td>{g.active && !(g.expires_at && new Date(g.expires_at) < new Date()) ? <span className="status status-live">Active</span> : <span className="status status-idle">{g.active ? "Expired" : "Revoked"}</span>}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
                {data.grants.length > 20 && <p className="mt-2 text-[13px] text-fg-3">The latest 20 of {data.grants.length} are shown; {liveGrants.length} are active.</p>}
              </div>
            )}
          </section>
        </>
      )}
    </>
  );
}

export default function BusinessPage() {
  const { businesses, current } = useBusiness();
  const [adding, setAdding] = useState(false);

  return (
    <>
      <PageHead title="Business" lead="For shops that receive addresses and carriers that deliver to them. Free to register; nothing here changes your personal passes.">
        <BusinessPicker />
      </PageHead>
      {businesses === null ? (
        <Loading />
      ) : !current ? (
        <section className="panel flex flex-col gap-4 p-5">
          <h2 className="text-lg font-extrabold">Register a business</h2>
          <ul className="flex max-w-[620px] list-disc flex-col gap-1.5 pl-5 text-fg-2">
            <li><strong className="text-ink">Shops</strong> add a consent button to checkout and receive a pass, not an address to store.</li>
            <li><strong className="text-ink">Carriers</strong> print labels with a reference and a zone; the courier sees the address at the door, inside the delivery window.</li>
          </ul>
          <CreateForm first />
        </section>
      ) : (
        <>
          <Summary b={current} />
          <section className="panel flex flex-col items-start gap-3 p-5">
            <h2 className="font-extrabold">Another business</h2>
            {adding ? <CreateForm first={false} /> : <button type="button" className="btn btn-quiet" onClick={() => setAdding(true)}>Add a business</button>}
          </section>
        </>
      )}
    </>
  );
}
