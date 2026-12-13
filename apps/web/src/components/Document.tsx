import type { Metadata } from "next";
import { Bricolage_Grotesque, JetBrains_Mono, Nunito } from "next/font/google";
import "@/app/globals.css";
import { Providers } from "@/app/providers";
import type { Locale } from "@/lib/locales";

const body = Nunito({ subsets: ["latin"], variable: "--font-body", display: "swap" });
const display = Bricolage_Grotesque({ subsets: ["latin"], weight: ["700", "800"], variable: "--font-display", display: "swap" });
const mono = JetBrains_Mono({ subsets: ["latin"], weight: ["500", "600"], variable: "--font-mono", display: "swap" });

/** What every page shares, in any language. */
export const siteMetadata: Metadata = {
  metadataBase: new URL("https://addrpass.com"),
  authors: [{ name: "AddrPass" }],
};

/** The html document. Each language has a root layout of its own, so that the page states its language. */
export default function Document({ lang, head, children }: { lang: Locale; head?: React.ReactNode; children: React.ReactNode }) {
  return (
    // The script of the app pages sets the language before React starts.
    <html lang={lang} suppressHydrationWarning={Boolean(head)} className={`${body.variable} ${display.variable} ${mono.variable}`}>
      {head && <head>{head}</head>}
      <body className="antialiased">
        <Providers>{children}</Providers>
      </body>
    </html>
  );
}
