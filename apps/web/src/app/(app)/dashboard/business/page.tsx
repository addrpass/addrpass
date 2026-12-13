"use client";

import Link from "next/link";
import { useState } from "react";
import { BusinessPicker, useBusiness } from "@/components/dash/Shell";
import { CopyField, Loading, PageHead, SCOPE_NAME, useLoad } from "@/components/dash/ui";
import * as api from "@/lib/api";
import { useAuth } from "@/lib/auth";
import { useI18n } from "@/lib/i18n";

function CreateForm({ first }: { first: boolean }) {
  const { t, failure } = useI18n();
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
      setState({ error: failure(err, "The business could not be registered.") });
    }
  };
  return (
    <form onSubmit={submit} className="flex max-w-[460px] flex-col gap-3">
      {state.error && <p role="alert" className="notice-err">{state.error}</p>}
      <label className="field">{t("Business name")}<input className="input" required maxLength={120} placeholder="Tulip Outdoor B.V." autoComplete="organization" value={name} onChange={(e) => setName(e.target.value)} /><span className="text-[13px] font-medium text-fg-3">{t("Customers see this name when they grant access.")}</span></label>
      <button type="submit" className="btn self-start" disabled={state.busy || !name.trim()}>{state.busy ? t("Registering…") : first ? t("Register business") : t("Add business")}</button>
    </form>
  );
}

function Summary({ b }: { b: api.Business }) {
  const { t, known, fmt, fmtDay } = useI18n();
  const { data, error } = useLoad(async (t) => {
    const [keys, apps, grants, labels] = await Promise.all([api.listAPIKeys(t, b.id), api.listOAuthApps(t, b.id), api.listGrants(t, b.id), api.listBusinessLabels(t, b.id)]);
    return { keys: keys ?? [], apps: apps ?? [], grants: grants ?? [], labels: labels ?? [] };
  }, [b.id]);

  const tiles = data
    ? [
        { href: "/dashboard/business/keys", label: t("API keys"), n: data.keys.filter((k) => k.active).length, hint: t("Server-to-server access") },
        { href: "/dashboard/business/apps", label: t("Sign-in apps"), n: data.apps.filter((a) => a.active).length, hint: t("The consent button on your checkout") },
        { href: "/dashboard/business/deliveries", label: t("Labels"), n: data.labels.length, hint: t("Carrier labels without an address") },
      ]
    : [];
  const liveGrants = data?.grants.filter((g) => g.active) ?? [];

  return (
    <>
      <section aria-labelledby="biz-h" className="panel flex flex-col gap-4 p-5">
        <div className="flex flex-wrap items-baseline justify-between gap-2">
          <h2 id="biz-h" className="text-lg font-extrabold">{b.name}</h2>
          <p className="text-[13px] text-fg-3">{t("Registered {date}", { date: fmtDay(b.created_at) })}</p>
        </div>
        <div className="max-w-[560px]">
          <CopyField label={t("Business ID")} value={b.id} />
          <p className="mt-1.5 text-[13px] text-fg-3">{t("Give this ID to a customer or partner who grants you access to a pass. It is not a secret.")}</p>
        </div>
      </section>
      {error && <p role="alert" className="notice-err">{error}</p>}
      {!data ? (
        <Loading />
      ) : (
        <>
          <section aria-label={t("Integration")} className="grid gap-3 [grid-template-columns:repeat(auto-fit,minmax(210px,1fr))]">
            {tiles.map((t) => (
              <Link key={t.href} href={t.href} className="panel block p-4 hover:border-violet">
                <p className="label text-fg-3">{t.label}</p>
                <p className="mt-1.5 font-mono text-[22px] font-bold leading-none">{t.n}</p>
                <p className="mt-3 text-[13px] text-fg-3">{t.hint}</p>
              </Link>
            ))}
          </section>
          <section aria-labelledby="gr-h" className="panel p-5">
            <h2 id="gr-h" className="font-extrabold">{t("Access granted to {name}", { name: b.name })}</h2>
            {data.grants.length === 0 ? (
              <p className="mt-2 max-w-[600px] text-fg-2">{t("Nobody has granted this business access yet. A grant appears when a customer consents on your checkout, or a partner passes a delivery on to you.")}</p>
            ) : (
              <div className="mt-3 overflow-x-auto">
                <table className="t min-w-[560px] text-sm">
                  <thead>
                    <tr><th scope="col">{t("Granted")}</th><th scope="col">{t("From")}</th><th scope="col">{t("Scope")}</th><th scope="col">{t("Reads")}</th><th scope="col">{t("Status")}</th></tr>
                  </thead>
                  <tbody>
                    {data.grants.slice(0, 20).map((g) => (
                      <tr key={g.id}>
                        <td className="whitespace-nowrap font-mono text-[12.5px] text-fg-2">{fmt(g.created_at)}</td>
                        <th scope="row" className="font-semibold">{g.from_business_name || t("The address owner")}</th>
                        <td>{known(SCOPE_NAME[g.scope] ?? g.scope)}</td>
                        <td className="font-mono">{g.max_accesses != null ? `${g.access_count}/${g.max_accesses}` : g.access_count}</td>
                        <td>{g.active && !(g.expires_at && new Date(g.expires_at) < new Date()) ? <span className="status status-live">{t("Active")}</span> : <span className="status status-idle">{g.active ? t("Expired") : t("Revoked")}</span>}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
                {data.grants.length > 20 && <p className="mt-2 text-[13px] text-fg-3">{t("The latest 20 of {total} are shown; {active} are active.", { total: data.grants.length, active: liveGrants.length })}</p>}
              </div>
            )}
          </section>
        </>
      )}
    </>
  );
}

export default function BusinessPage() {
  const { t, rich } = useI18n();
  const { businesses, current } = useBusiness();
  const [adding, setAdding] = useState(false);

  return (
    <>
      <PageHead title={t("Business")} lead={t("For shops that receive addresses and carriers that deliver to them. Free to register; nothing here changes your personal passes.")}>
        <BusinessPicker />
      </PageHead>
      {businesses === null ? (
        <Loading />
      ) : !current ? (
        <section className="panel flex flex-col gap-4 p-5">
          <h2 className="text-lg font-extrabold">{t("Register a business")}</h2>
          <ul className="flex max-w-[620px] list-disc flex-col gap-1.5 pl-5 text-fg-2">
            <li>{rich("{shops} add a consent button to checkout and receive a pass, not an address to store.", { shops: <strong className="text-ink">{t("Shops")}</strong> })}</li>
            <li>{rich("{carriers} print labels with a reference and a zone; the courier sees the address at the door, inside the delivery window.", { carriers: <strong className="text-ink">{t("Carriers")}</strong> })}</li>
          </ul>
          <CreateForm first />
        </section>
      ) : (
        <>
          <Summary b={current} />
          <section className="panel flex flex-col items-start gap-3 p-5">
            <h2 className="font-extrabold">{t("Another business")}</h2>
            {adding ? <CreateForm first={false} /> : <button type="button" className="btn btn-quiet" onClick={() => setAdding(true)}>{t("Add a business")}</button>}
          </section>
        </>
      )}
    </>
  );
}
