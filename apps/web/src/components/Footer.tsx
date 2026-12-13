import Link from "next/link";
import type { Landing } from "@/lib/landing";
import { choose, home, LANGUAGE, LOCALES, type Locale } from "@/lib/locales";
import { Mark } from "./Logo";

const hover = "inline-flex min-h-11 items-center hover:text-white md:min-h-8";

/** The mark, the credit and the languages on one side; the directory in columns on the other. */
export default function Footer({ locale, t }: { locale: Locale; t: Landing }) {
  const inEnglish = locale === "en" ? "" : " (EN)";
  // `page`: a page of this site, which exists in English only. Without it, an address elsewhere.
  const columns: { head: string; links: { label: string; href: string; page?: boolean }[] }[] = [
    {
      head: t.footer.product,
      links: [
        { label: t.nav.docs + inEnglish, href: "/how-it-works", page: true },
        { label: t.nav.pricing, href: locale === "en" ? "/pricing" : "#pricing" },
        { label: "Blog" + inEnglish, href: "/blog", page: true },
      ],
    },
    {
      head: t.footer.developers,
      links: [
        { label: "API", href: "https://github.com/addrpass/addrpass/blob/main/apps/api/openapi.yaml" },
        { label: "SDK", href: "https://www.npmjs.com/package/@addrpass/sdk" },
        { label: "GitHub", href: "https://github.com/addrpass/addrpass" },
      ],
    },
    {
      head: t.footer.company,
      links: [
        { label: t.footer.privacy + inEnglish, href: "/privacy", page: true },
        { label: "privacy@addrpass.com", href: "mailto:privacy@addrpass.com" },
      ],
    },
  ];
  return (
    <footer className="bg-[#100e1c] text-sm text-[#c9c4d8]">
      <div className="mk-wrap flex flex-col gap-8 !py-12 sm:flex-row sm:justify-between">
        <div>
          <a href={home(locale)} className="flex items-center gap-2.5 font-extrabold text-white">
            <Mark size={22} />
            AddrPass
          </a>
          <p className="mt-3">
            {t.footer.credit[0]}
            <a href="https://omelas.tech" className="font-semibold text-white underline underline-offset-2">Omelas</a>
            {t.footer.credit[1]}
          </p>
          <p className="mt-2 text-[13px] text-[#8f8aa3]">© {new Date().getFullYear()} AddrPass</p>
          <nav aria-label={t.nav.language} className="mt-3 flex flex-wrap gap-x-5 font-semibold">
            {LOCALES.map((l) => (
              <a key={l} href={choose(l)} lang={l} hrefLang={l} aria-current={l === locale ? "true" : undefined} className={`${hover} ${l === locale ? "text-white" : ""}`}>
                {LANGUAGE[l]}
              </a>
            ))}
          </nav>
        </div>
        <nav aria-label={t.footer.aria} className="flex flex-wrap gap-x-10 gap-y-6 text-[14.5px]">
          {columns.map((col) => (
            <div key={col.head} className="flex flex-col">
              <span className="mb-1 text-[12.5px] uppercase tracking-[0.08em] text-[#8f8aa3]">{col.head}</span>
              {col.links.map((l) =>
                l.page ? (
                  <Link key={l.href} href={l.href} hrefLang="en" className={hover}>{l.label}</Link>
                ) : (
                  <a key={l.href} href={l.href} className={hover}>{l.label}</a>
                ),
              )}
            </div>
          ))}
        </nav>
      </div>
    </footer>
  );
}
