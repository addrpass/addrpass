"use client";

import { useState } from "react";
import NeedBusiness from "@/components/dash/NeedBusiness";
import { BusinessPicker } from "@/components/dash/Shell";
import { Confirm, Dialog, Empty, Loading, PageHead, SCOPES, SCOPE_HELP, SCOPE_NAME, SecretDialog, useLoad } from "@/components/dash/ui";
import * as api from "@/lib/api";
import { useAuth } from "@/lib/auth";
import { useI18n } from "@/lib/i18n";

function CreateKey({ b, onClose, onCreated }: { b: api.Business; onClose: () => void; onCreated: (r: { api_key: api.APIKey; client_secret: string }) => void }) {
  const { t, failure } = useI18n();
  const { token } = useAuth();
  const [name, setName] = useState("");
  const [scopes, setScopes] = useState<string[]>(["delivery"]);
  const [state, setState] = useState<{ busy?: boolean; error?: string }>({});
  const toggle = (s: string) => setScopes(scopes.includes(s) ? scopes.filter((x) => x !== s) : [...scopes, s]);
  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!token) return;
    setState({ busy: true });
    try {
      onCreated(await api.createAPIKey(token, b.id, { name: name.trim(), scopes }));
    } catch (err) {
      setState({ error: failure(err, "The key could not be created.") });
    }
  };
  return (
    <Dialog title={t("New API key")} onClose={onClose}>
      <form onSubmit={submit} className="flex flex-col gap-3">
        {state.error && <p role="alert" className="notice-err">{state.error}</p>}
        <label className="field">{t("Name")}<input className="input" required maxLength={80} placeholder={t("Production server")} value={name} onChange={(e) => setName(e.target.value)} /></label>
        <fieldset className="flex flex-col gap-1">
          <legend className="mb-1 text-sm font-bold">{t("Scopes this key may read")}</legend>
          {SCOPES.map((s) => (
            <label key={s} className="flex min-h-11 items-center gap-3 rounded-lg px-2 hover:bg-bg-2">
              <input type="checkbox" className="h-4 w-4 accent-[var(--color-ink)]" checked={scopes.includes(s)} onChange={() => toggle(s)} />
              <span className="font-semibold">{t(SCOPE_NAME[s])}</span>
              <span className="text-sm text-fg-3">{t(SCOPE_HELP[s])}</span>
            </label>
          ))}
        </fieldset>
        <button type="submit" className="btn" disabled={state.busy || !name.trim() || scopes.length === 0}>{state.busy ? t("Creating…") : t("Create key")}</button>
      </form>
    </Dialog>
  );
}

function Keys({ b }: { b: api.Business }) {
  const { t, known, fmt, fmtDay } = useI18n();
  const { token } = useAuth();
  const { data, error, reload } = useLoad((t) => api.listAPIKeys(t, b.id).then((k) => k ?? []), [b.id]);
  const [dialog, setDialog] = useState<null | "new" | { secret: { api_key: api.APIKey; client_secret: string } } | { revoke: api.APIKey }>(null);

  return (
    <>
      <div className="flex justify-end"><button type="button" className="btn" onClick={() => setDialog("new")}>{t("New API key")}</button></div>
      {error && <p role="alert" className="notice-err">{error}</p>}
      {!data ? (
        <Loading />
      ) : data.length === 0 ? (
        <Empty title={t("No API key yet")} action={<button type="button" className="btn" onClick={() => setDialog("new")}>{t("Create a key")}</button>}>
          {t("A key is a client ID and a secret. Your server exchanges them for a short-lived token, then reads passes granted to {name}.", { name: b.name })}
        </Empty>
      ) : (
        <div className="panel relative overflow-x-auto">
          <table className="t min-w-[720px] text-sm">
            <thead>
              <tr><th scope="col">{t("Name")}</th><th scope="col">{t("Client ID")}</th><th scope="col">{t("Scopes")}</th><th scope="col">{t("Last used")}</th><th scope="col">{t("Status")}</th><th scope="col"><span className="sr-only">{t("Actions")}</span></th></tr>
            </thead>
            <tbody>
              {data.map((k) => (
                <tr key={k.id}>
                  <th scope="row" className="font-extrabold">{k.name}<span className="block text-[12.5px] font-normal text-fg-3">{t("Created {date}", { date: fmtDay(k.created_at) })}</span></th>
                  <td className="font-mono text-[12.5px]">{k.client_id}</td>
                  <td>{k.scopes.map((s) => known(SCOPE_NAME[s] ?? s)).join(", ")}</td>
                  <td className="whitespace-nowrap text-fg-2">{k.last_used_at ? fmt(k.last_used_at) : t("Never")}</td>
                  <td>{k.active ? <span className="status status-live">{t("Active|f")}</span> : <span className="status status-idle">{t("Revoked|f")}</span>}</td>
                  <td className="text-right">{k.active && <button type="button" className="btn btn-danger !min-h-11 !px-3 !text-sm" onClick={() => setDialog({ revoke: k })} aria-label={t("Revoke {name}", { name: k.name })}>{t("Revoke")}</button>}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
      <p className="max-w-[640px] text-sm text-fg-3">{t("Each key may make {n} requests per hour. Keep the secret on your server; never ship it in a web page or an app.", { n: data?.[0]?.rate_limit_per_hour ?? 1000 })}</p>
      {dialog === "new" && <CreateKey b={b} onClose={() => setDialog(null)} onCreated={(r) => { setDialog({ secret: r }); reload(); }} />}
      {dialog && typeof dialog === "object" && "secret" in dialog && (
        <SecretDialog title={t("API key created")} fields={[{ label: t("Client ID"), value: dialog.secret.api_key.client_id }, { label: t("Client secret"), value: dialog.secret.client_secret }]} onClose={() => setDialog(null)} />
      )}
      {dialog && typeof dialog === "object" && "revoke" in dialog && (
        <Confirm
          title={t("Revoke this key?")}
          body={t('"{name}" stops working at once. Any server still using it will be refused. This cannot be undone.', { name: dialog.revoke.name })}
          action={t("Revoke key")}
          onCancel={() => setDialog(null)}
          onConfirm={async () => {
            if (!token) return;
            await api.revokeAPIKey(token, dialog.revoke.id);
            setDialog(null);
            await reload();
          }}
        />
      )}
    </>
  );
}

export default function KeysPage() {
  const { t } = useI18n();
  return (
    <>
      <PageHead title={t("API keys")} lead={t("Credentials for your server. Used to read passes customers granted you, pass deliveries on to a carrier, and print labels.")}>
        <BusinessPicker />
      </PageHead>
      <NeedBusiness>{(b) => <Keys b={b} />}</NeedBusiness>
    </>
  );
}
