import type { Metadata } from "next";
import MarketingPage from "@/components/MarketingPage";
import Plans from "@/components/Plans";
import { LANDING } from "@/lib/landing";

export const metadata: Metadata = {
  title: "Pricing",
  description: "Free for individuals. Paid plans are priced by resolution.",
};

const ROWS = [
  ["Addresses", "3", "Unlimited", "Unlimited"],
  ["Active passes", "10", "Unlimited", "Unlimited"],
  ["Resolutions a month", "250", "1,000", "10,000"],
  ["Address requests", "3 open, 100 answers each", "Unlimited", "Unlimited"],
  ["At the limit", "Requests are refused", "Billed as overage", "Billed as overage"],
  ["Scopes, expiry, PIN, access log", "Included", "Included", "Included"],
  ["Webhooks and API keys", "Not included", "Included", "Included"],
  ["Checkout consent, carriers, labels, scans", "Not included", "Not included", "Included"],
];

export default function PricingPage() {
  return (
    <MarketingPage>
      <main className="flex flex-col gap-8 pb-10 pt-10">
        <header className="flex flex-col gap-3">
          <span className="label text-deep">Pricing</span>
          <h1 className="h-display text-[clamp(34px,4vw,52px)]">Free for individuals. From $9 a month.</h1>
          <p className="max-w-[620px] text-[17px] text-fg-2">A resolution is one read of an address through a pass or a courier scan. Self-hosting is free under AGPL-3.0.</p>
        </header>
        <Plans t={LANDING.en.pricing} />
        <div className="panel overflow-x-auto">
          <table className="t min-w-[640px] text-[15px]">
            <thead>
              <tr>
                <th scope="col" className="w-[34%]">Included</th>
                <th scope="col" className="w-[22%]">Free</th>
                <th scope="col" className="w-[22%]">Pro</th>
                <th scope="col" className="w-[22%]">Business</th>
              </tr>
            </thead>
            <tbody>
              {ROWS.map((r) => (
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
      </main>
    </MarketingPage>
  );
}
