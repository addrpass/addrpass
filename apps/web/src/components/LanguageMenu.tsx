"use client";

import { useEffect, useRef } from "react";
import { choose, LANGUAGE, LOCALES, type Locale } from "@/lib/locales";

/** The languages of the landing page, each a link to its page. */
export default function LanguageMenu({ locale, label }: { locale: Locale; label: string }) {
  const el = useRef<HTMLDetailsElement>(null);

  // A click elsewhere or Escape closes the menu.
  useEffect(() => {
    const away = (e: Event) => {
      const menu = el.current;
      if (!menu?.open) return;
      if (e instanceof KeyboardEvent) {
        if (e.key !== "Escape") return;
        if (menu.contains(document.activeElement)) menu.querySelector("summary")?.focus();
      } else if (menu.contains(e.target as Node)) return;
      menu.open = false;
    };
    document.addEventListener("pointerdown", away);
    document.addEventListener("keydown", away);
    return () => {
      document.removeEventListener("pointerdown", away);
      document.removeEventListener("keydown", away);
    };
  }, []);

  return (
    <details ref={el} className="relative">
      <summary aria-label={`${label}: ${LANGUAGE[locale]}`} className="flex min-h-11 cursor-pointer list-none items-center gap-1 rounded-lg px-2 text-[14.5px] font-semibold uppercase text-ink-2 hover:text-deep [&::-webkit-details-marker]:hidden">
        {locale}
        <svg aria-hidden="true" width="12" height="12" viewBox="0 0 12 12" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
          <path d="M2.5 4.5L6 8l3.5-3.5" />
        </svg>
      </summary>
      <ul className="absolute right-0 top-full mt-2 min-w-40 rounded-xl border border-line bg-white p-1.5 text-[15px] font-semibold shadow-[0_24px_60px_-16px_rgba(27,20,64,0.35)]">
        {LOCALES.map((l) => (
          <li key={l}>
            <a href={choose(l)} lang={l} hrefLang={l} aria-current={l === locale ? "true" : undefined} className={`flex min-h-11 items-center rounded-lg px-3 hover:bg-wash ${l === locale ? "text-deep" : "text-ink-2"}`}>
              {LANGUAGE[l]}
            </a>
          </li>
        ))}
      </ul>
    </details>
  );
}
