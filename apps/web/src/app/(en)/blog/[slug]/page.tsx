import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import MarketingPage from "@/components/MarketingPage";
import { cover, inline, longDate, post, POSTS, type Block } from "@/lib/blog";

type Props = { params: Promise<{ slug: string }> };

export const dynamicParams = false;
export const generateStaticParams = () => POSTS.map((p) => ({ slug: p.slug }));

export async function generateMetadata({ params }: Props): Promise<Metadata> {
  const p = post((await params).slug);
  if (!p) return {};
  const url = `/blog/${p.slug}/`;
  const { src, width, height } = cover(p);
  const image = { url: src, width, height, alt: p.cover };
  return {
    title: p.title.replace(/\.$/, ""),
    description: p.summary,
    alternates: { canonical: url },
    openGraph: { type: "article", title: p.title, description: p.summary, url, publishedTime: p.date, images: [image] },
    twitter: { card: "summary_large_image", images: [image] },
  };
}

/** Text with its links and references. A link to this site stays in the tab. */
function Inline({ text }: { text: string }) {
  return inline(text).map((part, i) => {
    if (typeof part === "string") return part;
    if ("ref" in part)
      return (
        <sup key={i} className="ml-px text-[0.72em]">
          <a href={`#ref-${part.ref}`} aria-label={`Source ${part.ref}`} className="!no-underline hover:!underline">[{part.ref}]</a>
        </sup>
      );
    // The way home is a full page load, so that the worker can pick the language: see home() in lib/locales.
    return part.href.startsWith("/") && part.href !== "/" ? <Link key={i} href={part.href}>{part.label}</Link> : <a key={i} href={part.href}>{part.label}</a>;
  });
}

function Part({ block }: { block: Block }) {
  if ("h" in block) return <h2 className="!mb-0 mt-4 text-ink">{block.h}</h2>;
  if ("p" in block) return <p><Inline text={block.p} /></p>;
  if ("ul" in block)
    return (
      <ul>
        {block.ul.map((item) => (
          <li key={item}><Inline text={item} /></li>
        ))}
      </ul>
    );
  if ("code" in block)
    return (
      <figure className="flex flex-col gap-2">
        <figcaption className="label text-fg-3">{block.title}</figcaption>
        <pre className="code" tabIndex={0}>
          <code className="!bg-transparent !p-0">{block.code}</code>
        </pre>
      </figure>
    );
  const columns = block.head?.length ?? block.table[0].length;
  return (
    <div className="overflow-x-auto rounded-xl border border-line">
      <table className="t text-[15px]" style={{ minWidth: columns > 2 ? 560 : undefined }}>
        {block.head && (
          <thead>
            <tr>
              {block.head.map((title, i) => (title ? <th key={i} scope="col">{title}</th> : <td key={i} />))}
            </tr>
          </thead>
        )}
        <tbody>
          {block.table.map(([name, ...cells]) => (
            <tr key={name}>
              <th scope="row" className={`font-extrabold text-ink ${columns > 2 ? "w-[24%]" : "w-[36%]"}`}><Inline text={name} /></th>
              {cells.map((cell, i) => (
                <td key={i}><Inline text={cell} /></td>
              ))}
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

export default async function Article({ params }: Props) {
  const p = post((await params).slug);
  if (!p) notFound();
  const others = POSTS.filter((o) => o.slug !== p.slug);
  const data = {
    "@context": "https://schema.org",
    "@type": "Article",
    headline: p.title,
    description: p.summary,
    image: `https://addrpass.com${cover(p).src}`,
    datePublished: p.date,
    author: { "@type": "Organization", name: "AddrPass", url: "https://addrpass.com" },
    publisher: { "@type": "Organization", name: "Omelas", url: "https://omelas.tech" },
    mainEntityOfPage: `https://addrpass.com/blog/${p.slug}/`,
  };
  return (
    <MarketingPage>
      <script type="application/ld+json" dangerouslySetInnerHTML={{ __html: JSON.stringify(data).replace(/</g, "\\u003c") }} />
      <main className="mx-auto flex w-full max-w-3xl flex-col gap-6 pb-6 pt-4">
        <article className="panel overflow-hidden px-6 pb-10 sm:px-10">
          <img {...cover(p)} alt={p.cover} fetchPriority="high" className="-mx-6 mb-8 h-auto w-[calc(100%+3rem)] max-w-none sm:-mx-10 sm:w-[calc(100%+5rem)]" />
          <p className="label mb-3 text-deep">
            <Link href="/blog/" className="hover:underline">Blog</Link> · {p.kind}{p.place ? ` · ${p.place}` : ""}
          </p>
          <h1 className="h-display mb-4 text-[clamp(30px,4.4vw,44px)]">{p.title}</h1>
          <p className="mb-3 text-[18px] leading-snug text-ink-2">{p.summary}</p>
          <p className="mb-8 text-sm text-fg-3">
            <time dateTime={p.date}>{longDate(p.date)}</time> · {p.minutes} min read
          </p>

          <div className="prose-ap flex flex-col gap-5 text-[16.5px] leading-relaxed text-fg-2">
            {p.body.map((block, i) => (
              <Part key={i} block={block} />
            ))}
          </div>

          <section aria-labelledby="sources-h" className="prose-ap mt-10 border-t border-line pt-6 text-[14.5px] text-fg-2">
            <h2 id="sources-h" className="label !mb-3 !text-[11.5px] !font-semibold text-fg-3">References</h2>
            <ol className="flex list-decimal flex-col gap-1.5 pl-5">
              {p.sources.map((s, i) => (
                <li key={s.href} id={`ref-${i + 1}`} className="scroll-mt-24 target:bg-wash"><a href={s.href} className="!font-semibold">{s.label}</a></li>
              ))}
            </ol>
          </section>
        </article>

        <aside className="panel flex flex-wrap items-center justify-between gap-4 px-6 py-6 sm:px-10">
          <div className="flex min-w-0 flex-[1_1_300px] flex-col gap-1">
            <p className="text-lg font-extrabold tracking-tight">Share a token, not an address.</p>
            <p className="text-[15px] text-fg-2">Free for individuals. Open source. Servers in Germany.</p>
          </div>
          <div className="flex flex-wrap gap-3">
            <Link href="/register" className="btn">Create a pass</Link>
            <Link href="/how-it-works" className="btn btn-quiet">How it works</Link>
          </div>
        </aside>

        <nav aria-label="More articles" className="flex flex-col gap-2">
          <span className="label px-1 text-fg-3">More articles</span>
          <ul className="panel divide-y divide-line-2">
            {others.map((o) => (
              <li key={o.slug}>
                <Link href={`/blog/${o.slug}/`} className="flex flex-wrap items-baseline justify-between gap-x-6 gap-y-1 px-6 py-4 hover:bg-surface-2">
                  <span className="font-bold">{o.title}</span>
                  <span className="label text-fg-3">{o.place ?? o.kind}</span>
                </Link>
              </li>
            ))}
          </ul>
        </nav>
      </main>
    </MarketingPage>
  );
}
