"use client";

import Link from "next/link";
import { usePathname, useRouter } from "next/navigation";
import { createContext, useCallback, useContext, useEffect, useState } from "react";
import { Spinner } from "@/components/AuthCard";
import Landscape from "@/components/Landscape";
import { Mark } from "@/components/Logo";
import * as api from "@/lib/api";
import { useAuth } from "@/lib/auth";
import { LanguageSelect, type Text, useI18n } from "@/lib/i18n";

const NAV: { group: Text; items: { href: string; label: Text }[] }[] = [
  {
    group: "Your addresses",
    items: [
      { href: "/dashboard", label: "Overview" },
      { href: "/dashboard/addresses", label: "Addresses" },
      { href: "/dashboard/passes", label: "Passes" },
      { href: "/dashboard/requests", label: "Requests" },
      { href: "/dashboard/activity", label: "Activity" },
    ],
  },
  {
    group: "For business",
    items: [
      { href: "/dashboard/business", label: "Business" },
      { href: "/dashboard/business/keys", label: "API keys" },
      { href: "/dashboard/business/apps", label: "Sign-in apps" },
      { href: "/dashboard/business/webhooks", label: "Webhooks" },
      { href: "/dashboard/business/deliveries", label: "Deliveries" },
    ],
  },
  { group: "Account", items: [{ href: "/dashboard/account", label: "Account and plan" }] },
];

type BusinessCtx = {
  businesses: api.Business[] | null;
  current: api.Business | null;
  select: (id: string) => void;
  reload: () => Promise<void>;
};
const BusinessContext = createContext<BusinessCtx>({ businesses: null, current: null, select: () => {}, reload: async () => {} });
export const useBusiness = () => useContext(BusinessContext);

const KEY = "addrpass_business";
const clean = (p: string) => (p.length > 1 ? p.replace(/\/$/, "") : p);

export default function Shell({ children }: { children: React.ReactNode }) {
  const { t } = useI18n();
  const { user, token, loading } = useAuth();
  const router = useRouter();
  const path = clean(usePathname() || "/dashboard");
  const [open, setOpen] = useState(false);
  const [businesses, setBusinesses] = useState<api.Business[] | null>(null);
  const [selected, setSelected] = useState<string | null>(null);

  useEffect(() => {
    if (loading) return;
    // The way back is kept: a visitor who chose a plan on the pricing page
    // lands on it again after signing in.
    const here = window.location.pathname + window.location.search;
    const back = here.replace(/\/$/, "") === "/dashboard" ? "" : `?return=${encodeURIComponent(here)}`;
    if (!user) router.replace(`/login${back}`);
    else if (!user.email_verified) router.replace(`/verify${back}`);
  }, [loading, user, router]);

  const reload = useCallback(async () => {
    if (!token) return;
    try {
      setBusinesses((await api.listBusinesses(token)) ?? []);
    } catch {
      setBusinesses([]);
    }
  }, [token]);

  useEffect(() => {
    if (user?.email_verified) reload();
  }, [user, reload]);
  useEffect(() => setSelected(localStorage.getItem(KEY)), []);
  useEffect(() => setOpen(false), [path]);

  const select = useCallback((id: string) => {
    localStorage.setItem(KEY, id);
    setSelected(id);
  }, []);

  if (loading || !user || !user.email_verified) return <div className="min-h-screen bg-bg"><Spinner label={t("Loading…")} /></div>;

  const current = businesses?.find((b) => b.id === selected) ?? businesses?.[0] ?? null;

  const nav = (
    <nav aria-label={t("Dashboard")} className="flex flex-col gap-5">
      {NAV.map((g) => (
        <div key={g.group}>
          <p className="label px-3 pb-1.5 text-fg-3">{t(g.group)}</p>
          <ul className="flex flex-col gap-0.5">
            {g.items.map((i) => {
              const on = path === i.href;
              return (
                <li key={i.href}>
                  <Link
                    href={i.href}
                    aria-current={on ? "page" : undefined}
                    className={`flex min-h-10 items-center rounded-lg px-3 text-[14.5px] font-semibold ${on ? "bg-wash text-ink" : "text-fg-2 hover:bg-bg-2 hover:text-ink"}`}
                  >
                    {t(i.label)}
                  </Link>
                </li>
              );
            })}
          </ul>
        </div>
      ))}
    </nav>
  );

  const foot = (
    <div className="flex flex-col gap-2 border-t border-line pt-4">
      <p className="truncate px-3 text-[13px] text-fg-3" title={user.email}>{user.email}</p>
      <div className="flex flex-wrap items-center justify-between gap-x-1">
        <div className="px-1"><LanguageSelect /></div>
        <button
          type="button"
          className="flex min-h-11 items-center rounded-lg px-3 text-left text-[14.5px] font-semibold text-fg-2 hover:bg-bg-2 hover:text-ink"
          onClick={() => {
            localStorage.removeItem("addrpass_token");
            window.location.assign("/");
          }}
        >
          {t("Sign out")}
        </button>
      </div>
    </div>
  );

  return (
    <BusinessContext.Provider value={{ businesses, current, select, reload }}>
      <div className="min-h-screen bg-bg text-[15px] lg:grid lg:grid-cols-[248px_minmax(0,1fr)]">
        <header className="sticky top-0 z-30 flex items-center gap-3 border-b border-line bg-white px-4 py-2.5 lg:hidden">
          <a href="/" className="flex items-center gap-2.5 font-extrabold"><Mark size={24} />AddrPass</a>
          <span className="flex-1" />
          <button type="button" className="btn btn-quiet !min-h-11 !text-sm" aria-expanded={open} aria-controls="dash-menu" onClick={() => setOpen(!open)}>
            {open ? t("Close") : t("Menu")}
          </button>
        </header>
        {open && (
          <div id="dash-menu" className="flex flex-col gap-5 border-b border-line bg-white px-2 py-4 lg:hidden">
            {nav}
            {foot}
          </div>
        )}
        <aside className="sticky top-0 hidden h-screen border-r border-line bg-[#f6f3fe] lg:block">
          {/* The menu scrolls above the hills. A short window has no room for them. Language and sign out stay in view. */}
          <div className="hidden [@media(min-height:800px)]:block"><Landscape height={120} /></div>
          <div className="relative flex h-full flex-col [@media(min-height:800px)]:h-[calc(100%-120px)] gap-5 px-3 pt-5 pb-3">
            <a href="/" className="flex items-center gap-2.5 px-3 text-[17px] font-extrabold"><Mark size={26} />AddrPass</a>
            <div className="-mx-3 min-h-0 flex-1 overflow-y-auto px-3">{nav}</div>
            {foot}
          </div>
        </aside>
        <main className="mx-auto flex w-full max-w-[1080px] flex-col gap-6 px-4 py-8 sm:px-8">{children}</main>
      </div>
    </BusinessContext.Provider>
  );
}

/** Header control for the business pages: which business the page is about. */
export function BusinessPicker() {
  const { t } = useI18n();
  const { businesses, current, select } = useBusiness();
  if (!businesses || businesses.length < 2 || !current) return null;
  return (
    <label className="flex items-center gap-2 text-sm font-bold">
      {t("Business")}
      <select className="input !min-h-11 !w-auto" value={current.id} onChange={(e) => select(e.target.value)}>
        {businesses.map((b) => <option key={b.id} value={b.id}>{b.name}</option>)}
      </select>
    </label>
  );
}
