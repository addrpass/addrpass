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
    <section aria-label={t.aria} className="glass flex flex-wrap items-stretch gap-5 rounded-[32px] p-4 sm:p-7">
      <div className="flex min-w-0 flex-[1_1_260px] flex-col gap-2 rounded-2xl border border-line bg-white p-5">
        <span className="label text-fg-3">{t.stored}</span>
        <p className="font-semibold leading-relaxed">
          Keizersgracht 221-B
          <br />
          1016 DV Amsterdam
          <br />
          {t.country}
        </p>
        <span className="mt-auto pt-6 text-[13px] font-bold text-live">{t.encrypted}</span>
      </div>
      <span aria-hidden="true" className="hidden h-10 w-10 flex-none items-center justify-center self-center rounded-[10px] bg-ink text-white sm:flex">
        <Arrow />
      </span>
      <div className="flex min-w-0 flex-[2_1_380px] flex-wrap gap-5 rounded-2xl border-2 border-violet bg-white p-5">
        <div className="flex min-w-0 flex-[1_1_240px] flex-col gap-3">
          <div className="flex items-center gap-3">
            <span className="label text-fg-3">{t.pass}</span>
            <span className="status status-live">{t.active}</span>
          </div>
          <span className="font-mono text-[26px] font-semibold tracking-wide">AP-7X3K-9M2P</span>
          <dl className="grid grid-cols-3 gap-3 text-[13.5px]">
            {t.facts.map(([k, v]) => (
              <div key={k}>
                <dt className="text-fg-3">{k}</dt>
                <dd className="font-bold">{v}</dd>
              </div>
            ))}
          </dl>
          <ul className="border-t border-line-2 pt-3 font-mono text-[12.5px] leading-7 text-fg-2">
            {t.log.map((line) => (
              <li key={line}>{line}</li>
            ))}
          </ul>
        </div>
        <svg role="img" aria-label={t.qr} width="132" height="132" viewBox="0 0 11 11" fill="#1B1440" className="flex-none self-center rounded-xl border border-line p-2">
          <path d="M0 0h3v3H0zM8 0h3v3H8zM0 8h3v3H0zM4 0h1v1H4zM6 0h1v2H6zM4 2h2v1H4zM0 4h2v1H0zM3 4h1v2H3zM5 4h2v1H5zM8 4h1v1H8zM10 4h1v2h-1zM1 6h1v1H1zM4 6h1v1H4zM6 6h2v1H6zM4 8h1v1H4zM6 8h1v2H6zM8 8h1v1H8zM10 8h1v1h-1zM4 10h1v1H4zM8 10h3v1H8zM9 6h1v1H9z" />
        </svg>
      </div>
    </section>
  );
}

/** The landing page in one language. The pages it links to are in English, and the links say so. */
export default function LandingPage({ locale }: { locale: Locale }) {
  const t = LANDING[locale];
  const film = films(locale);
  const inEnglish = locale === "en" ? "" : " (EN)";
  return (
    <div className="mk">
      <Landscape />
      <div className="mk-wrap">
        <MarketingNav t={t.nav} locale={locale} />

        <header className="flex flex-col items-center gap-5 pb-2 pt-12 text-center sm:pt-14">
          <span className="label rounded-full bg-white/70 px-3 py-1.5 text-deep">{t.hero.kicker}</span>
          <h1 className="h-display text-[clamp(40px,5.4vw,76px)]">
            {t.hero.title[0]}
            <br />
            {t.hero.title[1]}
          </h1>
          <p className="max-w-[600px] text-lg text-ink-2 [text-wrap:pretty]">
            {t.hero.lead}
          </p>
          <div className="flex flex-wrap items-center justify-center gap-3">
            <Link href="/register" className="cta">
              {t.nav.create}
              <span>
                <Arrow />
              </span>
            </Link>
            <a href="#film" className="flex min-h-[52px] items-center rounded-xl border border-white/80 bg-white/70 px-5 font-bold hover:bg-white">
              {t.hero.watch} · {film.length.film}
            </a>
          </div>
          <span className="text-sm font-semibold text-ink-2">{t.hero.free}</span>
        </header>

        <PassPreview t={t.preview} />

        <main className="flex flex-col gap-7">
          <FilmSection film={film.flow} t={t.film} steps={t.steps} length={film.length.film} stepLengths={film.length.steps} narrated={film.narrated.film} />

          <section id="audiences" className="pane" aria-labelledby="aud-h">
            <h2 id="aud-h" className="h2">{t.audiences.title}</h2>
            <div className="grid gap-4 [grid-template-columns:repeat(auto-fit,minmax(270px,1fr))]">
              {t.audiences.items.map((a, i) => (
                <article key={AUDIENCES[i].id} id={AUDIENCES[i].id} className="tile flex flex-col gap-3.5 p-7">
                  <span className="label text-deep">{a.kicker}</span>
                  <h3 className="h-display text-[25px] !leading-[1.12] !tracking-[-0.02em]">{a.title}</h3>
                  <ul className="flex flex-1 flex-col gap-2 text-ink-2">
                    {a.points.map((p) => (
                      <li key={p} className="flex gap-2.5">
                        <span aria-hidden="true" className="mt-[9px] h-1.5 w-1.5 flex-none rounded-full bg-violet" />
                        {p}
                      </li>
                    ))}
                  </ul>
                  <Link href={AUDIENCES[i].cta.href} hrefLang="en" className="btn self-start">
                    {a.cta}
                    {i > 0 && inEnglish}
                  </Link>
                </article>
              ))}
            </div>
          </section>

          <section id="chain" className="pane" aria-labelledby="chain-h">
            <div className="flex flex-wrap items-baseline justify-between gap-x-6 gap-y-2">
              <h2 id="chain-h" className="h2">{t.chain.title}</h2>
              <span className="label text-deep">{t.film.film} · {film.length.chain} · {film.narrated.chain ? t.film.narrated : t.film.captioned}</span>
            </div>
            <p className="max-w-[660px] text-ink-2">
              {t.chain.lead}
            </p>
            <FilmPlayer film={film.chain} label={t.chain.aria} />
            <Link href="/how-it-works#chain" hrefLang="en" className="btn self-start">
              {t.chain.guide}
              {inEnglish}
            </Link>
          </section>

          <section id="who" className="pane" aria-labelledby="who-h">
            <h2 id="who-h" className="h2">{t.who.title}</h2>
            <div className="overflow-x-auto">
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

          <section id="scopes" className="pane" aria-labelledby="scopes-h">
            <h2 id="scopes-h" className="h2">{t.scopes.title}</h2>
            <p className="max-w-[640px] text-ink-2">{t.scopes.lead}</p>
            <div className="overflow-x-auto">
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

          <section id="spec" className="pane" aria-labelledby="spec-h">
            <h2 id="spec-h" className="h2">{t.spec.title}</h2>
            <dl>
              {t.spec.rows.map(([k, v]) => (
                <div key={k} className="flex flex-wrap gap-x-6 gap-y-1 border-b border-ink/10 py-3.5 last:border-b-0">
                  <dt className="label w-40 flex-none pt-1 text-fg-2">{k}</dt>
                  <dd className="min-w-0 flex-[1_1_300px]">{v}</dd>
                </div>
              ))}
            </dl>
          </section>

          <section id="pricing" className="pane" aria-labelledby="pricing-h">
            <h2 id="pricing-h" className="h2">{t.pricing.title}</h2>
            <Plans t={t.pricing} />
          </section>

          <section className="relative flex flex-col items-center gap-5 overflow-hidden rounded-[36px] border border-white/15 bg-[linear-gradient(#0F0E24,#241A4E_35%,#5A2A66_72%,#A8506C)] px-6 py-[clamp(40px,7vw,96px)] text-center text-white">
            <h2 className="h-display text-[clamp(32px,4.2vw,56px)]">{t.closing.title}</h2>
            <Link href="/register" className="cta cta-light">
              {t.nav.create}
              <span>
                <Arrow />
              </span>
            </Link>
            <span className="text-sm font-semibold text-white/85">{t.closing.free}</span>
          </section>
        </main>

        <Footer locale={locale} t={t} />
      </div>
    </div>
  );
}
