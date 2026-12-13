import type { Metadata } from "next";
import Link from "next/link";
import MarketingPage from "@/components/MarketingPage";
import { longDate, POSTS } from "@/lib/blog";

export const metadata: Metadata = {
  title: "Blog",
  description: "Case studies from China, Japan, India and elsewhere on sharing a reference instead of an address, and what each of them leaves open.",
  alternates: { canonical: "/blog/" },
};

export default function Blog() {
  const [lead, ...rest] = POSTS;
  return (
    <MarketingPage>
      <main className="flex flex-col gap-8 pb-10 pt-8">
        <header className="flex flex-col gap-3">
          <span className="label text-deep">Blog</span>
          <h1 className="h-display text-[clamp(34px,4vw,48px)]">The case for a private address.</h1>
          <p className="max-w-[640px] text-[17px] text-fg-2">
            Where the idea already works, who built it, and what each of them left open. Every figure links to its source.
          </p>
        </header>

        <Link href={`/blog/${lead.slug}/`} className="panel flex flex-col gap-3 p-6 transition-shadow hover:shadow-[0_18px_40px_-20px_rgba(27,20,64,0.35)] sm:p-9">
          <span className="label text-fg-3">{lead.kind} · {lead.minutes} min</span>
          <h2 className="h2 max-w-[760px]">{lead.title}</h2>
          <p className="max-w-[720px] text-[16.5px] text-fg-2">{lead.summary}</p>
          <span className="text-sm font-bold text-deep">Read the essay</span>
        </Link>

        <ul className="grid gap-5 md:grid-cols-2">
          {rest.map((p) => (
            <li key={p.slug} className="flex">
              <Link href={`/blog/${p.slug}/`} className="panel flex flex-1 flex-col gap-3 p-6 transition-shadow hover:shadow-[0_18px_40px_-20px_rgba(27,20,64,0.35)]">
                <span className="label text-fg-3">{p.kind} · {p.place} · {p.minutes} min</span>
                <h2 className="text-[22px] font-extrabold leading-tight tracking-tight">{p.title}</h2>
                <p className="text-[15.5px] text-fg-2">{p.summary}</p>
                <span className="mt-auto pt-1 text-sm text-fg-3">{longDate(p.date)}</span>
              </Link>
            </li>
          ))}
        </ul>
      </main>
    </MarketingPage>
  );
}
