import Link from "next/link";
import FilmSection from "@/components/FilmSection";
import { films } from "@/components/film/copy";
import FilmPlayer from "@/components/film/FilmPlayer";
import Footer from "@/components/Footer";
import Landscape from "@/components/Landscape";
import { Arrow } from "@/components/Logo";
import MarketingNav from "@/components/MarketingNav";
import Plans from "@/components/Plans";
import { AUDIENCES } from "@/lib/content";
import { LANDING, type Landing } from "@/lib/landing";
import type { Locale } from "@/lib/locales";

function PassPreview({ t }: { t: Landing["preview"] }) {
  return (
    <section aria-label={t.aria} className="scene mt-11 px-4 pb-24 pt-5 sm:px-10 sm:pt-12 lg:px-[88px] lg:pb-40 lg:pt-[72px]">
      <Landscape height={330} />
      <div className="relative flex flex-col gap-4 md:flex-row">
        <div className="scene-card flex min-w-0 flex-[1_1_0] flex-col gap-2 px-7 py-6">
          <span className="label text-fg-3">{t.stored}</span>
          <p className="text-[17px] font-semibold leading-relaxed">
            Keizersgracht 221-B
            <br />
            1016 DV Amsterdam
            <br />
            {t.country}
          </p>
          <span className="mt-auto pt-4 text-[15px] font-extrabold text-live">{t.encrypted}</span>
        </div>
        <span aria-hidden="true" className="flex h-11 w-11 flex-none rotate-90 items-center justify-center self-center rounded-[10px] bg-ink text-white md:rotate-0">
          <Arrow />
        </span>
        <div className="scene-card min-w-0 flex-[2_1_0] px-5 py-6 sm:px-7">
          <div className="flex items-start justify-between gap-4">
            <div className="min-w-0">
              <div className="flex items-center gap-2.5">
                <span className="label text-fg-3">{t.pass}</span>
                <span className="status status-live">{t.active}</span>
              </div>
              <span className="mt-2.5 block whitespace-nowrap font-mono text-[clamp(17px,2vw,27px)] font-semibold">AP-7X3K-9M2P</span>
            </div>
            <svg role="img" aria-label={t.qr} viewBox="0 0 11 11" fill="#1B1440" className="h-[76px] w-[76px] flex-none sm:h-[92px] sm:w-[92px]">
              <path d="M0 0h3v3H0zM8 0h3v3H8zM0 8h3v3H0zM4 0h1v1H4zM6 0h1v2H6zM4 2h2v1H4zM0 4h2v1H0zM3 4h1v2H3zM5 4h2v1H5zM8 4h1v1H8zM10 4h1v2h-1zM1 6h1v1H1zM4 6h1v1H4zM6 6h2v1H6zM4 8h1v1H4zM6 8h1v2H6zM8 8h1v1H8zM10 8h1v1h-1zM4 10h1v1H4zM8 10h3v1H8zM9 6h1v1H9z" />
            </svg>
          </div>
          <dl className="mt-5 flex flex-wrap gap-x-8 gap-y-3 border-b border-line pb-4">
            {t.facts.map(([k, v]) => (
              <div key={k}>
                <dt className="text-sm text-fg-3">{k}</dt>
                <dd className="font-extrabold">{v}</dd>
              </div>
            ))}
          </dl>
          <ul className="pt-3 font-mono text-[13px] leading-7 text-fg-2">
            {t.log.map((line) => (
              <li key={line}>{line}</li>
            ))}
          </ul>
        </div>
      </div>
    </section>
  );
}

/** The landing page in one language. The pages it links to are in English, and the links say so. */
export default function LandingPage({ locale }: { locale: Locale }) {
  const t = LANDING[locale];
  const film = films(locale);
  // A longer headline is set smaller, so that each sentence keeps its line.
  const long = Math.max(...t.hero.title.map((line) => line.length)) > 17;
  const inEnglish = locale === "en" ? "" : " (EN)";
  return (
    <div className="mk">
      <MarketingNav t={t.nav} locale={locale} />
      <div className="mk-wrap pb-16 pt-12 sm:pt-[72px]">
        <header className="flex flex-wrap items-end gap-x-14 gap-y-7">
          <h1 className={`h-display min-w-0 flex-[1_1_560px] !leading-none !tracking-[-0.04em] ${long ? "text-[clamp(36px,4.8vw,66px)]" : "text-[clamp(44px,6.2vw,88px)]"}`}>
            {t.hero.title[0]}
            <br />
            {t.hero.title[1]}
          </h1>
          <div className="flex min-w-0 flex-[1_1_340px] flex-col gap-5">
            <p className="text-lg text-fg-2 [text-wrap:pretty]">{t.hero.lead}</p>
            <div className="flex flex-wrap gap-3">
              <Link href="/register" className="btn btn-lg">{t.nav.create}</Link>
              <a href="#film" className="btn btn-quiet btn-lg">{t.hero.watch} · {film.length.film}</a>
            </div>
          </div>
        </header>

        <PassPreview t={t.preview} />
        <p className="mt-4 text-[15px] font-semibold text-fg-3">{t.hero.free}</p>

        <main className="mt-20 flex flex-col gap-20 sm:mt-24 sm:gap-24">
          <section id="audiences" className="sec" aria-labelledby="aud-h">
            <h2 id="aud-h" className="h2">{t.audiences.title}</h2>
            <div className="grid gap-x-11 gap-y-10 [grid-template-columns:repeat(auto-fit,minmax(270px,1fr))]">
              {t.audiences.items.map((a, i) => (
                <article key={AUDIENCES[i].id} id={AUDIENCES[i].id} className="flex flex-col gap-3 border-t-2 border-ink pt-5">
                  <span className="label text-deep">{a.kicker}</span>
                  <h3 className="h-display text-[25px] !leading-[1.12] !tracking-[-0.02em]">{a.title}</h3>
                  <ul className="mb-2 flex flex-1 flex-col text-fg-2">
                    {a.points.map((p) => (
                      <li key={p} className="border-t border-line py-2.5">{p}</li>
                    ))}
                  </ul>
                  <Link href={AUDIENCES[i].cta.href} hrefLang="en" className="btn btn-quiet self-start">
                    {a.cta}
                    {i > 0 && inEnglish}
                  </Link>
                </article>
              ))}
            </div>
          </section>

          <FilmSection film={film.flow} t={t.film} steps={t.steps} length={film.length.film} stepLengths={film.length.steps} narrated={film.narrated.film} />

          <section id="chain" className="sec" aria-labelledby="chain-h">
            <div className="flex flex-wrap items-baseline justify-between gap-x-6 gap-y-2">
              <h2 id="chain-h" className="h2">{t.chain.title}</h2>
              <span className="label text-deep">{t.film.film} · {film.length.chain} · {film.narrated.chain ? t.film.narrated : t.film.captioned}</span>
            </div>
            <p className="max-w-[660px] text-ink-2">
              {t.chain.lead}
            </p>
            <FilmPlayer film={film.chain} label={t.chain.aria} />
            <Link href="/how-it-works#chain" hrefLang="en" className="btn btn-quiet self-start">
              {t.chain.guide}
              {inEnglish}
            </Link>
          </section>

          <section id="who" className="sec" aria-labelledby="who-h">
            <h2 id="who-h" className="h2">{t.who.title}</h2>
            <div className="panel overflow-x-auto">
              <table className="t min-w-[620px] text-[15px]">
                <thead>
                  <tr>
                    <th scope="col" className="w-[16%]">{t.who.head[0]}</th>
                    <th scope="col" className="w-[27%]">{t.who.head[1]}</th>
                    <th scope="col" className="w-[36%]">{t.who.head[2]}</th>
                    <th scope="col" className="w-[21%]">{t.who.head[3]}</th>
                  </tr>
                </thead>
                <tbody>
                  {t.who.rows.map((r) => (
                    <tr key={r[0]}>
                      <th scope="row" className="font-extrabold">{r[0]}</th>
                      <td>{r[1]}</td>
                      <td>{r[2]}</td>
                      <td>{r[3]}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </section>

          <section id="scopes" className="sec" aria-labelledby="scopes-h">
            <h2 id="scopes-h" className="h2">{t.scopes.title}</h2>
            <p className="max-w-[640px] text-ink-2">{t.scopes.lead}</p>
            <div className="panel overflow-x-auto">
              <table className="t min-w-[560px] text-[15px]">
                <thead>
                  <tr>
                    <th scope="col" className="w-[18%]">{t.scopes.head[0]}</th>
                    <th scope="col" className="w-[44%]">{t.scopes.head[1]}</th>
                    <th scope="col" className="w-[38%]">{t.scopes.head[2]}</th>
                  </tr>
                </thead>
                <tbody>
                  {t.scopes.rows.map((r) => (
                    <tr key={r[0]}>
                      <th scope="row" className="font-extrabold">{r[0]}</th>
                      <td>{r[1]}</td>
                      <td>{r[2]}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </section>

          <section id="spec" className="sec" aria-labelledby="spec-h">
            <h2 id="spec-h" className="h2">{t.spec.title}</h2>
            <dl className="border-t-2 border-ink">
              {t.spec.rows.map(([k, v]) => (
                <div key={k} className="flex flex-wrap gap-x-6 gap-y-1 border-b border-line py-3.5">
                  <dt className="label w-40 flex-none pt-1 text-fg-2">{k}</dt>
                  <dd className="min-w-0 flex-[1_1_300px]">{v}</dd>
                </div>
              ))}
            </dl>
          </section>

          <section id="pricing" className="sec" aria-labelledby="pricing-h">
            <h2 id="pricing-h" className="h2">{t.pricing.title}</h2>
            <Plans t={t.pricing} />
          </section>

          <section className="scene px-6 pb-[210px] pt-16 text-center sm:pt-20">
            <Landscape height={190} />
            <div className="relative flex flex-col items-center gap-5">
              <h2 className="h-display text-[clamp(34px,4.6vw,64px)]">{t.closing.title}</h2>
              <Link href="/register" className="btn btn-lg">{t.nav.create}</Link>
              <span className="text-sm font-semibold text-ink-2">{t.closing.free}</span>
            </div>
          </section>
        </main>
      </div>
      <Footer locale={locale} t={t} />
    </div>
  );
}
