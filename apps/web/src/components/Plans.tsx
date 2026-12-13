import Link from "next/link";
import { PLANS } from "@/lib/content";
import type { Landing } from "@/lib/landing";

export default function Plans({ t }: { t: Landing["pricing"] }) {
  return (
    <div className="grid gap-4 [grid-template-columns:repeat(auto-fit,minmax(240px,1fr))]">
      {t.plans.map((p, i) => (
        <div key={p.name} className={`tile flex flex-col gap-4 p-6 ${PLANS[i].featured ? "!border-2 !border-ink" : ""}`}>
          <div className="flex items-center justify-between">
            <span className="label text-deep">{p.name}</span>
            {PLANS[i].featured && <span className="status bg-wash text-deep">{t.mostUsed}</span>}
          </div>
          <p>
            <span className="h-display text-[40px]">{p.price}</span> <span className="text-fg-2">{p.per}</span>
          </p>
          <ul className="flex flex-1 flex-col gap-2 text-[15px] text-ink-2">
            {p.points.map((x) => (
              <li key={x}>{x}</li>
            ))}
          </ul>
          <Link href={PLANS[i].href} className={PLANS[i].featured ? "btn" : "btn btn-quiet"}>
            {p.cta}
          </Link>
        </div>
      ))}
    </div>
  );
}
