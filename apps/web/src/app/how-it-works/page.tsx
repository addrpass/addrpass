import type { Metadata } from "next";
import Link from "next/link";
import FilmPlayer from "@/components/film/FilmPlayer";
import MarketingPage from "@/components/MarketingPage";
import { SCOPES, STEPS } from "@/lib/content";

export const metadata: Metadata = {
  title: "How it works",
  description: "One token stands in for an address across an order. Five steps, each with a short video.",
};

const CODE: Record<number, { title: string; code: string } | undefined> = {
  2: {
    title: "The order record",
    code: `{
  "order": 4471,
  "ship_to": "ap_tok_7X3K9M2P"
}`,
  },
  3: {
    title: "Hand over to the carrier",
    code: `POST /api/v1/delegations
Authorization: Bearer <retailer token>

{ "share_token": "ap_tok_7X3K9M2P",
  "to_business_id": "<carrier>",
  "scope": "zone",
  "scan_scope": "delivery" }

POST /api/v1/labels
Authorization: Bearer <carrier token>

{ "share_token": "ap_tok_7X3K9M2P",
  "window_start": "2026-12-12T09:00:00Z",
  "window_end": "2026-12-12T13:00:00Z" }`,
  },
  4: {
    title: "Scan at the door",
    code: `POST /api/v1/labels/{reference}/scan
Authorization: Bearer <carrier token>

{ "courier_id": "0417" }`,
  },
  5: {
    title: "Mark as delivered",
    code: `POST /api/v1/labels/{reference}/delivered
Authorization: Bearer <carrier token>`,
  },
};

export default function HowItWorks() {
  return (
    <MarketingPage>
      <div className="flex flex-wrap items-start gap-x-10 gap-y-6 pt-8">
        <nav aria-label="On this page" className="top-24 flex flex-[0_0_190px] flex-col gap-1 text-[14.5px] font-semibold text-fg-2 lg:sticky">
          <span className="label px-2.5 py-1.5 text-fg-3">Start</span>
          <a href="#overview" className="rounded-lg px-2.5 py-2 hover:bg-white/70">Overview</a>
          <span className="label mt-3 px-2.5 py-1.5 text-fg-3">Steps</span>
          {STEPS.map((s) => (
            <a key={s.n} href={`#step-${s.n}`} className="rounded-lg px-2.5 py-2 hover:bg-white/70">
              {s.n} · {s.name}
            </a>
          ))}
          <span className="label mt-3 px-2.5 py-1.5 text-fg-3">Reference</span>
          <a href="#scopes" className="rounded-lg px-2.5 py-2 hover:bg-white/70">Scopes</a>
          <a href="https://github.com/addrpass/addrpass/blob/main/apps/api/openapi.yaml" className="rounded-lg px-2.5 py-2 hover:bg-white/70">API reference</a>
        </nav>

        <main className="flex min-w-0 flex-[1_1_560px] flex-col gap-8 pb-10">
          <header id="overview" className="flex flex-col gap-3">
            <span className="label text-deep">Docs</span>
            <h1 className="h-display text-[clamp(34px,4vw,48px)]">How it works.</h1>
            <p className="max-w-[640px] text-[17px] text-fg-2">
              One token stands in for an address across an order. Each party reads only what its role requires. The token expires on delivery. The film shows the whole flow. Each step below has its own short video.
            </p>
          </header>

          <div className="panel p-3 sm:p-4">
            <FilmPlayer label="AddrPass film" />
          </div>

          {STEPS.map((s) => {
            const code = CODE[s.n];
            return (
              <section key={s.n} id={`step-${s.n}`} aria-labelledby={`step-${s.n}-h`} className="flex flex-col gap-4 border-t border-line pt-8">
                <div className="flex items-center gap-3">
                  <span className="num">{s.n}</span>
                  <h2 id={`step-${s.n}-h`} className="text-2xl font-extrabold tracking-tight">{s.name}</h2>
                </div>
                <p className="max-w-[680px] text-[16px] text-fg-2">{s.body}</p>
                <div className="flex flex-wrap items-start gap-6">
                  <div className="panel min-w-0 flex-[1_1_380px] p-3">
                    <FilmPlayer track={s.track} transcript={false} label={`Step ${s.n} video: ${s.name}`} />
                  </div>
                  <div className="flex min-w-0 flex-[1_1_300px] flex-col gap-4">
                    <div className="panel overflow-x-auto">
                      <table className="t text-sm">
                        <thead>
                          <tr>
                            <th scope="col" className="w-[30%]">Party</th>
                            <th scope="col" className="w-[35%]">Holds</th>
                            <th scope="col" className="w-[35%]">Can read</th>
                          </tr>
                        </thead>
                        <tbody>
                          {s.parties.map((p) => (
                            <tr key={p.party}>
                              <th scope="row" className="font-extrabold">{p.party}</th>
                              <td>{p.holds}</td>
                              <td>{p.reads}</td>
                            </tr>
                          ))}
                        </tbody>
                      </table>
                    </div>
                    {code && (
                      <figure className="flex flex-col gap-2">
                        <figcaption className="label text-fg-3">{code.title}</figcaption>
                        <pre className="code" tabIndex={0}>
                          <code>{code.code}</code>
                        </pre>
                      </figure>
                    )}
                  </div>
                </div>
              </section>
            );
          })}

          <section id="scopes" aria-labelledby="scopes-h" className="flex flex-col gap-4 border-t border-line pt-8">
            <h2 id="scopes-h" className="text-2xl font-extrabold tracking-tight">Scopes</h2>
            <p className="max-w-[680px] text-[16px] text-fg-2">A pass returns only the fields its scope allows. A carrier reads a zone. The full delivery address is returned to a courier scan inside the delivery window.</p>
            <div className="panel overflow-x-auto">
              <table className="t min-w-[520px] text-[15px]">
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
            <Link href="/register" className="btn self-start">Create a pass</Link>
          </section>
        </main>
      </div>
    </MarketingPage>
  );
}
