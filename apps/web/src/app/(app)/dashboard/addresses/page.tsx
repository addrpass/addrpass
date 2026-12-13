"use client";

import { useState } from "react";
import { AddressDialog, PassDialog } from "@/components/dash/forms";
import { Confirm, Empty, Loading, PageHead, passStatus, useLoad } from "@/components/dash/ui";
import * as api from "@/lib/api";
import { useAuth } from "@/lib/auth";
import { useI18n } from "@/lib/i18n";

export default function AddressesPage() {
  const { t, count } = useI18n();
  const { token } = useAuth();
  const { data, error, reload } = useLoad(async (t) => {
    const [addresses, shares] = await Promise.all([api.listAddresses(t), api.listShares(t)]);
    return { addresses: addresses ?? [], shares: shares ?? [] };
  });
  const [dialog, setDialog] = useState<null | "new" | { edit: api.Address } | { pass: string } | { remove: api.Address }>(null);
  const [made, setMade] = useState(false);

  return (
    <>
      <PageHead title={t("Addresses")} lead={t("Stored once, encrypted. Nobody reads one without a pass you issued.")}>
        <button type="button" className="btn" onClick={() => setDialog("new")}>{t("New address")}</button>
      </PageHead>
      {error && <p role="alert" className="notice-err">{error}</p>}
      {made && <p role="status" className="rounded-[10px] bg-live-bg px-3 py-2.5 text-sm font-semibold text-live">{t("Pass created. It is listed under Passes.")}</p>}
      {!data ? (
        <Loading />
      ) : data.addresses.length === 0 ? (
        <Empty title={t("No address stored yet")} action={<button type="button" className="btn" onClick={() => setDialog("new")}>{t("Add an address")}</button>}>
          {t("Add one address. Then issue a pass for each party that needs it.")}
        </Empty>
      ) : (
        <ul className="grid gap-3 [grid-template-columns:repeat(auto-fill,minmax(280px,1fr))]">
          {data.addresses.map((a) => {
            const live = data.shares.filter((s) => s.address_id === a.id && passStatus(s).live).length;
            return (
              <li key={a.id} className="panel flex flex-col gap-3 p-5">
                <div className="flex items-start justify-between gap-3">
                  <p className="text-lg font-extrabold">{a.label || t("Address")}</p>
                  <span className={`status ${live ? "status-live" : "status-idle"}`}>{count(live, "{n} active pass", "{n} active passes")}</span>
                </div>
                <address className="text-sm not-italic text-fg-2">
                  {[a.line1, a.line2].filter(Boolean).join(", ")}<br />
                  {[a.post_code, a.city, a.state].filter(Boolean).join(" ")}<br />
                  {a.country}
                  {a.phone && <><br />{a.phone}</>}
                </address>
                <div className="mt-auto flex flex-wrap gap-2 pt-1">
                  <button type="button" className="btn flex-1" onClick={() => setDialog({ pass: a.id })}>{t("New pass")}</button>
                  <button type="button" className="btn btn-quiet" onClick={() => setDialog({ edit: a })} aria-label={t("Edit {name}", { name: a.label || a.line1 })}>{t("Edit")}</button>
                  <button type="button" className="btn btn-danger" onClick={() => setDialog({ remove: a })} aria-label={t("Delete {name}", { name: a.label || a.line1 })}>{t("Delete")}</button>
                </div>
              </li>
            );
          })}
        </ul>
      )}
      {dialog === "new" && <AddressDialog onClose={() => setDialog(null)} onSaved={reload} />}
      {dialog && typeof dialog === "object" && "edit" in dialog && <AddressDialog address={dialog.edit} onClose={() => setDialog(null)} onSaved={reload} />}
      {dialog && typeof dialog === "object" && "pass" in dialog && data && (
        <PassDialog addresses={data.addresses} initial={dialog.pass} onClose={() => setDialog(null)} onCreated={() => { setMade(true); reload(); }} />
      )}
      {dialog && typeof dialog === "object" && "remove" in dialog && (
        <Confirm
          title={t("Delete this address?")}
          body={t('"{name}" and every pass issued for it are deleted. Anyone holding one of those passes loses access. This cannot be undone.', { name: dialog.remove.label || dialog.remove.line1 })}
          action={t("Delete address")}
          onCancel={() => setDialog(null)}
          onConfirm={async () => {
            if (!token) return;
            await api.deleteAddress(token, dialog.remove.id);
            setDialog(null);
            await reload();
          }}
        />
      )}
    </>
  );
}
