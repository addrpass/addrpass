import Link from "next/link";
import FilmSection from "@/components/FilmSection";
import FilmPlayer from "@/components/film/FilmPlayer";
import Footer from "@/components/Footer";
import Landscape from "@/components/Landscape";
import { Arrow } from "@/components/Logo";
import MarketingNav from "@/components/MarketingNav";
import Plans from "@/components/Plans";
import { AUDIENCES, CHAIN_FILM, SCOPES, SPEC, WHO } from "@/lib/content";

function PassPreview() {
  return (
    <section aria-label="Product preview" className="glass flex flex-wrap items-stretch gap-5 rounded-[32px] p-4 sm:p-7">
      <div className="flex min-w-0 flex-[1_1_260px] flex-col gap-2 rounded-2xl border border-line bg-white p-5">
        <span className="label text-fg-3">Stored · Home</span>
        <p className="font-semibold leading-relaxed">
          Keizersgracht 221-B
          <br />
          1016 DV Amsterdam
          <br />
          Netherlands
        </p>
        <span className="mt-auto pt-6 text-[13px] font-bold text-live">Encrypted at rest</span>
      </div>
      <span aria-hidden="true" className="hidden h-10 w-10 flex-none items-center justify-center self-center rounded-[10px] bg-ink text-white sm:flex">
        <Arrow />
      </span>
      <div className="flex min-w-0 flex-[2_1_380px] flex-wrap gap-5 rounded-2xl border-2 border-violet bg-white p-5">
        <div className="flex min-w-0 flex-[1_1_240px] flex-col gap-3">
          <div className="flex items-center gap-3">
            <span className="label text-fg-3">Pass</span>
            <span className="status status-live">Active</span>
          </div>
          <span className="font-mono text-[26px] font-semibold tracking-wide">AP-7X3K-9M2P</span>
          <dl className="grid grid-cols-3 gap-3 text-[13.5px]">
            {[
              ["Scope", "Delivery"],
              ["Expires", "On delivery"],
              ["Accesses", "2 of 5"],
            ].map(([k, v]) => (
              <div key={k}>
                <dt className="text-fg-3">{k}</dt>
                <dd className="font-bold">{v}</dd>
              </div>
            ))}
          </dl>
          <ul className="border-t border-line-2 pt-3 font-mono text-[12.5px] leading-7 text-fg-2">
            <li>12 Dec 10:42 · Courier 0417 · scan</li>
            <li>11 Dec 16:02 · Retailer · token</li>
          </ul>
        </div>
        <svg role="img" aria-label="QR code of the pass" width="132" height="132" viewBox="0 0 11 11" fill="#1B1440" className="flex-none self-center rounded-xl border border-line p-2">
          <path d="M0 0h3v3H0zM8 0h3v3H8zM0 8h3v3H0zM4 0h1v1H4zM6 0h1v2H6zM4 2h2v1H4zM0 4h2v1H0zM3 4h1v2H3zM5 4h2v1H5zM8 4h1v1H8zM10 4h1v2h-1zM1 6h1v1H1zM4 6h1v1H4zM6 6h2v1H6zM4 8h1v1H4zM6 8h1v2H6zM8 8h1v1H8zM10 8h1v1h-1zM4 10h1v1H4zM8 10h3v1H8zM9 6h1v1H9z" />
        </svg>
      </div>
    </section>
  );
}

export default function Home() {
  return (
    <div className="mk">
      <Landscape />
      <div className="mk-wrap">
        <MarketingNav />

        <header className="flex flex-col items-center gap-5 pb-2 pt-12 text-center sm:pt-14">
          <span className="label rounded-full bg-white/70 px-3 py-1.5 text-deep">For people, retailers and carriers</span>
          <h1 className="h-display text-[clamp(40px,5.4vw,76px)]">
            Share a token.
            <br />
            Not an address.
          </h1>
          <p className="max-w-[600px] text-lg text-ink-2 [text-wrap:pretty]">
            One token replaces your address at the shop, at the carrier and on the label. The courier reads it at the door. Then it expires.
          </p>
          <div className="flex flex-wrap items-center justify-center gap-3">
            <Link href="/register" className="cta">
              Create a pass
              <span>
                <Arrow />
              </span>
            </Link>
            <a href="#film" className="flex min-h-[52px] items-center rounded-xl border border-white/80 bg-white/70 px-5 font-bold hover:bg-white">
              Watch the film · 1:09
            </a>
          </div>
          <span className="text-sm font-semibold text-ink-2">Free. 3 addresses. No card required.</span>
        </header>

        <PassPreview />

        <main className="flex flex-col gap-7">
          <FilmSection />

          <section id="audiences" className="pane" aria-labelledby="aud-h">
            <h2 id="aud-h" className="h2">One token. Three parties.</h2>
            <div className="grid gap-4 [grid-template-columns:repeat(auto-fit,minmax(270px,1fr))]">
              {AUDIENCES.map((a) => (
                <article key={a.id} id={a.id} className="tile flex flex-col gap-3.5 p-7">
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
                  <Link href={a.cta.href} className="btn self-start">
                    {a.cta.label}
                  </Link>
                </article>
              ))}
            </div>
          </section>

          <section id="chain" className="pane" aria-labelledby="chain-h">
            <div className="flex flex-wrap items-baseline justify-between gap-x-6 gap-y-2">
              <h2 id="chain-h" className="h2">Passing a delivery on.</h2>
              <span className="label text-deep">Film · {CHAIN_FILM.duration} · {CHAIN_FILM.sound}</span>
            </div>
            <p className="max-w-[660px] text-ink-2">
              Retailer to carrier, carrier to partner, courier at the door. Each hand-over is one request, and never for more than the sender holds.
            </p>
            <FilmPlayer film="chain" label="AddrPass film: the delivery chain" />
            <Link href="/how-it-works#chain" className="btn self-start">
              Read the guide
            </Link>
          </section>

          <section id="who" className="pane" aria-labelledby="who-h">
            <h2 id="who-h" className="h2">Who sees what.</h2>
            <div className="overflow-x-auto">
              <table className="t min-w-[620px] text-[15px]">
                <thead>
                  <tr>
                    <th scope="col" className="w-[16%]">Party</th>
                    <th scope="col" className="w-[27%]">Holds</th>
                    <th scope="col" className="w-[36%]">Can read</th>
                    <th scope="col" className="w-[21%]">For how long</th>
                  </tr>
                </thead>
                <tbody>
                  {WHO.map((r) => (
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
            <h2 id="scopes-h" className="h2">Four scopes.</h2>
            <p className="max-w-[640px] text-ink-2">Each pass returns only the fields its scope allows. The recipient receives nothing else.</p>
            <div className="overflow-x-auto">
              <table className="t min-w-[560px] text-[15px]">
                <thead>
                  <tr>
                    <th scope="col" className="w-[18%]">Scope</th>
                    <th scope="col" className="w-[44%]">Fields returned</th>
                    <th scope="col" className="w-[38%]">Typical recipient</th>
                  </tr>
                </thead>
                <tbody>
                  {SCOPES.map((r) => (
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
            <h2 id="spec-h" className="h2">Specification.</h2>
            <dl>
              {SPEC.map(([k, v]) => (
                <div key={k} className="flex flex-wrap gap-x-6 gap-y-1 border-b border-ink/10 py-3.5 last:border-b-0">
                  <dt className="label w-40 flex-none pt-1 text-fg-2">{k}</dt>
                  <dd className="min-w-0 flex-[1_1_300px]">{v}</dd>
                </div>
              ))}
            </dl>
          </section>

          <section id="pricing" className="pane" aria-labelledby="pricing-h">
            <h2 id="pricing-h" className="h2">Free for individuals. From $9 a month.</h2>
            <Plans />
          </section>

          <section className="relative flex flex-col items-center gap-5 overflow-hidden rounded-[36px] border border-white/15 bg-[linear-gradient(#0F0E24,#241A4E_35%,#5A2A66_72%,#A8506C)] px-6 py-[clamp(40px,7vw,96px)] text-center text-white">
            <h2 className="h-display text-[clamp(32px,4.2vw,56px)]">One address. Many passes.</h2>
            <Link href="/register" className="cta cta-light">
              Create a pass
              <span>
                <Arrow />
              </span>
            </Link>
            <span className="text-sm font-semibold text-white/85">Free. No card required.</span>
          </section>
        </main>

        <Footer />
      </div>
    </div>
  );
}
