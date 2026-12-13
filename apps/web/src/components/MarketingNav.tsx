"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { useState } from "react";
import { useAuth } from "@/lib/auth";
import type { Landing } from "@/lib/landing";
import { choose, home, LANGUAGE, LOCALES, type Locale } from "@/lib/locales";
import LanguageMenu from "./LanguageMenu";
import { Mark } from "./Logo";

type Props = {
  t: Landing["nav"];
  /** Set on the landing page, which exists in every language: the bar then holds the language menu. */
  locale?: Locale;
};

export default function MarketingNav({ t, locale }: Props) {
  const top = home(locale ?? "en");
  const english = top === "/";
  // Where the links no longer fit on one line, the menu button takes over. English is the shortest.
  const wide = english
    ? { links: "lg:flex", menu: "lg:hidden" }
    : { links: "xl:flex", menu: "xl:hidden" };
  // On the other pages, the way home is a full page load: see home().
  const Home = locale ? Link : "a";
  const links: { as?: typeof Home; href: string; label: string; lang?: string }[] = [
    { as: Home, href: `${top}#film`, label: t.how },
    { as: Home, href: `${top}#audiences`, label: t.solutions },
    { href: english ? "/pricing" : `${top}#pricing`, label: t.pricing },
    { href: "/how-it-works", label: english ? t.docs : `${t.docs} (EN)`, lang: "en" },
    { href: "/blog", label: english ? "Blog" : "Blog (EN)", lang: "en" },
  ];
  const path = usePathname();
  const here = (href: string) => (!href.includes("#") && path.startsWith(href) ? "page" : undefined);
  const [open, setOpen] = useState(false);
  const { user, loading } = useAuth();
  // Not until the session is known, so a signed-in visitor never sees "Sign in"
  // flash by. Signed in, the button is the way to the dashboard.
  const account: (typeof links)[number] | null = loading || user ? null : { href: "/login", label: t.signIn };
  return (
    <nav aria-label={t.main} className="mk-bar">
      <div className="mk-wrap flex min-h-[68px] items-center gap-x-2 gap-y-2 sm:gap-x-6">
        <Home href={top} className="flex items-center gap-2.5 text-[17px] font-extrabold tracking-tight">
          <Mark />
          AddrPass
        </Home>
        <div className={`hidden flex-1 items-center gap-x-5 text-[14.5px] font-semibold text-ink-2 ${wide.links}`}>
          {links.map(({ as: Item = Link, ...l }) => (
            <Item key={l.href} href={l.href} hrefLang={l.lang} aria-current={here(l.href)} className="rounded-md py-2 hover:text-deep aria-[current]:text-deep">
              {l.label}
            </Item>
          ))}
        </div>
        <span className={`flex-1 ${wide.menu}`} />
        {locale && (
          <div className="hidden sm:block">
            <LanguageMenu locale={locale} label={t.language} />
          </div>
        )}
        {account && (
          <Link href={account.href} className="hidden px-2 py-2.5 text-[14.5px] font-semibold text-ink-2 hover:text-deep sm:block">
            {account.label}
          </Link>
        )}
        <Link href={user ? "/dashboard" : "/register"} className="btn !min-h-11 whitespace-nowrap !rounded-lg !text-sm">
          {user ? t.dashboard : t.start}
        </Link>
        <button
          type="button"
          className={`flex h-11 w-11 items-center justify-center rounded-lg ${wide.menu}`}
          aria-expanded={open}
          aria-controls="mk-menu"
          aria-label={open ? t.close : t.open}
          onClick={() => setOpen(!open)}
        >
          <svg aria-hidden="true" width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round">
            {open ? <path d="M6 6l12 12M18 6L6 18" /> : <path d="M4 7h16M4 12h16M4 17h16" />}
          </svg>
        </button>
      </div>
      {open && (
        <div id="mk-menu" className={`mk-wrap flex max-h-[calc(100vh-69px)] flex-col overflow-y-auto border-t border-line !py-2 text-[15px] font-semibold ${wide.menu}`}>
          {[...links, ...(account ? [account] : [])].map(({ as: Item = Link, ...l }) => (
            <Item key={l.href} href={l.href} hrefLang={l.lang} aria-current={here(l.href)} className="rounded-lg px-2 py-3 aria-[current]:text-deep" onClick={() => setOpen(false)}>
              {l.label}
            </Item>
          ))}
          {locale && (
            <div role="group" aria-label={t.language} className="flex flex-wrap border-t border-line pt-2 sm:hidden">
              {LOCALES.map((l) => (
                <a key={l} href={choose(l)} lang={l} hrefLang={l} aria-current={l === locale ? "true" : undefined} className={`rounded-lg px-2 py-3 ${l === locale ? "text-deep" : "text-ink-2"}`}>
                  {LANGUAGE[l]}
                </a>
              ))}
            </div>
          )}
        </div>
      )}
    </nav>
  );
}
