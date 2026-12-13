import type { Metadata } from "next";
import Document, { siteMetadata } from "@/components/Document";
import MarketingPage from "@/components/MarketingPage";

export const metadata: Metadata = { ...siteMetadata, title: "Page not found · AddrPass" };

/** Shown for an address that leads nowhere. */
export default function NotFound() {
  return (
    <Document lang="en">
      <MarketingPage>
        <main className="flex flex-col items-start gap-5 py-16">
          <h1 className="h-display text-[clamp(34px,4vw,52px)]">This page could not be found.</h1>
          <a href="/" className="btn">Go to the home page</a>
        </main>
      </MarketingPage>
    </Document>
  );
}
