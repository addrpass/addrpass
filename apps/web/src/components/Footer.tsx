import Link from "next/link";
import type { Landing } from "@/lib/landing";
import { choose, home, LANGUAGE, LOCALES, type Locale } from "@/lib/locales";
import { Mark } from "./Logo";

export default function Footer({ locale, t }: { locale: Locale; t: Landing }) {
  const inEnglish = locale === "en" ? "" : " (EN)";
  return (
    <footer className="flex flex-wrap items-center justify-between gap-x-10 gap-y-4 rounded-[28px] border border-white/10 bg-[#100e1c] px-6 py-7 text-sm text-[#c9c4d8] sm:px-10">
      <a href={home(locale)} className="flex items-center gap-2.5 font-extrabold text-white">
        <Mark size={22} />
        AddrPass
      </a>
      <nav aria-label={t.footer.aria} className="flex flex-wrap gap-x-6 gap-y-1 font-semibold">
        <Link href="/how-it-works" hrefLang="en" className="py-2 hover:text-white">{t.nav.docs}{inEnglish}</Link>
        <Link href={locale === "en" ? "/pricing" : "#pricing"} className="py-2 hover:text-white">{t.nav.pricing}</Link>
        <Link href="/blog" hrefLang="en" className="py-2 hover:text-white">Blog{inEnglish}</Link>
        <a href="https://github.com/addrpass/addrpass/blob/main/apps/api/openapi.yaml" className="py-2 hover:text-white">API</a>
        <a href="https://github.com/addrpass/addrpass" className="py-2 hover:text-white">GitHub</a>
        <Link href="/privacy" hrefLang="en" className="py-2 hover:text-white">{t.footer.privacy}{inEnglish}</Link>
      </nav>
      <span>
        {t.footer.credit[0]}
        <a href="https://omelas.tech" className="font-semibold text-white hover:underline">Omelas</a>
        {t.footer.credit[1]}
      </span>
      <nav aria-label={t.nav.language} className="flex w-full flex-wrap gap-x-6 gap-y-1 border-t border-white/10 pt-3 font-semibold">
        {LOCALES.map((l) => (
          <a key={l} href={choose(l)} lang={l} hrefLang={l} aria-current={l === locale ? "true" : undefined} className={`py-2 hover:text-white ${l === locale ? "text-white" : ""}`}>
            {LANGUAGE[l]}
          </a>
        ))}
      </nav>
    </footer>
  );
}
