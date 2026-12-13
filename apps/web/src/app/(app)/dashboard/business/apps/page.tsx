"use client";

import { useState } from "react";
import NeedBusiness from "@/components/dash/NeedBusiness";
import { BusinessPicker } from "@/components/dash/Shell";
import { Confirm, Dialog, Empty, Loading, PageHead, SecretDialog, useLoad } from "@/components/dash/ui";
import * as api from "@/lib/api";
import { useAuth } from "@/lib/auth";
import { useI18n } from "@/lib/i18n";

type Created = { app: api.OAuthApp; client_secret: string };

function CreateApp({ b, onClose, onCreated }: { b: api.Business; onClose: () => void; onCreated: (r: Created) => void }) {
  const { t, failure } = useI18n();
  const { token } = useAuth();
  const [name, setName] = useState(b.name);
  const [logo, setLogo] = useState("");
  const [uris, setUris] = useState("");
  const [state, setState] = useState<{ busy?: boolean; error?: string }>({});
  const list = uris.split(/\s+/).map((u) => u.trim()).filter(Boolean);
  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!token) return;
    setState({ busy: true });
    try {
      onCreated(await api.createOAuthApp(token, b.id, { name: name.trim(), logo_url: logo.trim() || undefined, redirect_uris: list }));
    } catch (err) {
      setState({ error: failure(err, "The app could not be created.") });
    }
  };
  return (
    <Dialog title={t("New sign-in app")} onClose={onClose}>
      <form onSubmit={submit} className="flex flex-col gap-3">
        {state.error && <p role="alert" className="notice-err">{state.error}</p>}
        <label className="field">{t("Name shown to customers")}<input className="input" required maxLength={80} value={name} onChange={(e) => setName(e.target.value)} /></label>
        <label className="field">
          {t("Redirect addresses")}
          <textarea className="input min-h-[92px] font-mono !text-[13px]" required placeholder={"https://shop.example/addrpass/callback"} value={uris} onChange={(e) => setUris(e.target.value)} />
          <span className="text-[13px] font-medium text-fg-3">{t("One per line. After consent, the customer is sent back to one of these, exactly as written.")}</span>
        </label>
        <label className="field">{t("Logo address (optional)")}<input className="input" type="url" placeholder="https://shop.example/logo.png" value={logo} onChange={(e) => setLogo(e.target.value)} /></label>
        <button type="submit" className="btn" disabled={state.busy || !name.trim() || list.length === 0}>{state.busy ? t("Creating…") : t("Create app")}</button>
      </form>
    </Dialog>
  );
}

function Apps({ b }: { b: api.Business }) {
  const { t, fmtDay } = useI18n();
  const { token } = useAuth();
  const { data, error, reload } = useLoad((t) => api.listOAuthApps(t, b.id).then((a) => a ?? []), [b.id]);
  const [dialog, setDialog] = useState<null | "new" | { secret: Created } | { revoke: api.OAuthApp }>(null);
  const sample = data?.find((a) => a.active);
  const origin = typeof window === "undefined" ? "https://addrpass.com" : window.location.origin;

  return (
    <>
      <div className="flex justify-end"><button type="button" className="btn" onClick={() => setDialog("new")}>{t("New sign-in app")}</button></div>
      {error && <p role="alert" className="notice-err">{error}</p>}
      {!data ? (
        <Loading />
      ) : data.length === 0 ? (
        <Empty title={t("No sign-in app yet")} action={<button type="button" className="btn" onClick={() => setDialog("new")}>{t("Create an app")}</button>}>
          {t("An app puts a “Share address with AddrPass” button on your checkout. The customer picks an address and a scope; you receive a pass, not an address to store.")}
        </Empty>
      ) : (
        <div className="panel relative overflow-x-auto">
          <table className="t min-w-[680px] text-sm">
            <thead>
              <tr><th scope="col">{t("App")}</th><th scope="col">{t("Client ID")}</th><th scope="col">{t("Redirect addresses")}</th><th scope="col">{t("Status")}</th><th scope="col"><span className="sr-only">{t("Actions")}</span></th></tr>
            </thead>
            <tbody>
              {data.map((a) => (
                <tr key={a.id}>
                  <th scope="row" className="font-extrabold">{a.name}<span className="block text-[12.5px] font-normal text-fg-3">{t("Created {date}", { date: fmtDay(a.created_at) })}</span></th>
                  <td className="font-mono text-[12.5px]">{a.client_id}</td>
                  <td className="font-mono text-[12.5px] [overflow-wrap:anywhere]">{a.redirect_uris.map((u) => <span key={u} className="block">{u}</span>)}</td>
                  <td>{a.active ? <span className="status status-live">{t("Active|f")}</span> : <span className="status status-idle">{t("Revoked|f")}</span>}</td>
                  <td className="text-right">{a.active && <button type="button" className="btn btn-danger !min-h-11 !px-3 !text-sm" onClick={() => setDialog({ revoke: a })} aria-label={t("Revoke {name}", { name: a.name })}>{t("Revoke")}</button>}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
      {sample && (
        <section aria-labelledby="how-h" className="panel flex flex-col gap-2 p-5">
          <h2 id="how-h" className="font-extrabold">{t("Send a customer to consent")}</h2>
          <p className="max-w-[640px] text-sm text-fg-2">{t("Link your button to this address. After consent the customer returns to your redirect address with a one-time code; your server exchanges it, with the client secret, for a pass.")}</p>
          <pre className="overflow-x-auto rounded-xl bg-ink p-4 font-mono text-[12.5px] leading-relaxed text-white"><code>{`${origin}/authorize/?client_id=${sample.client_id}\n  &redirect_uri=${encodeURIComponent(sample.redirect_uris[0] ?? "")}\n  &scope=delivery\n  &state=<${t("your random value")}>`}</code></pre>
        </section>
      )}
      {dialog === "new" && <CreateApp b={b} onClose={() => setDialog(null)} onCreated={(r) => { setDialog({ secret: r }); reload(); }} />}
      {dialog && typeof dialog === "object" && "secret" in dialog && (
        <SecretDialog title={t("Sign-in app created")} fields={[{ label: t("Client ID"), value: dialog.secret.app.client_id }, { label: t("Client secret"), value: dialog.secret.client_secret }]} onClose={() => setDialog(null)} />
      )}
      {dialog && typeof dialog === "object" && "revoke" in dialog && (
        <Confirm
          title={t("Revoke this app?")}
          body={t('The consent button of "{name}" stops working at once. Passes customers already granted stay valid. This cannot be undone.', { name: dialog.revoke.name })}
          action={t("Revoke app")}
          onCancel={() => setDialog(null)}
          onConfirm={async () => {
            if (!token) return;
            await api.revokeOAuthApp(token, dialog.revoke.id);
            setDialog(null);
            await reload();
          }}
        />
      )}
    </>
  );
}

export default function AppsPage() {
  const { t } = useI18n();
  return (
    <>
      <PageHead title={t("Sign-in apps")} lead={t("The consent screen customers see when they share an address with you at checkout.")}>
        <BusinessPicker />
      </PageHead>
      <NeedBusiness>{(b) => <Apps b={b} />}</NeedBusiness>
    </>
  );
}
