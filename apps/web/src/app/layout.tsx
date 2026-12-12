import type { Metadata } from "next";
import { Bricolage_Grotesque, JetBrains_Mono, Nunito } from "next/font/google";
import "./globals.css";
import { Providers } from "./providers";

const body = Nunito({ subsets: ["latin"], variable: "--font-body", display: "swap" });
const display = Bricolage_Grotesque({ subsets: ["latin"], weight: ["700", "800"], variable: "--font-display", display: "swap" });
const mono = JetBrains_Mono({ subsets: ["latin"], weight: ["500", "600"], variable: "--font-mono", display: "swap" });

const description =
  "Share a token, not an address. One token replaces your address at the shop, at the carrier and on the label. The courier reads it at the door. Then it expires.";

export const metadata: Metadata = {
  metadataBase: new URL("https://addrpass.com"),
  title: { default: "AddrPass. Share a token, not an address.", template: "%s · AddrPass" },
  description,
  keywords: ["address privacy", "tokenized address", "address sharing", "delivery privacy", "label without address", "open source"],
  authors: [{ name: "AddrPass" }],
  openGraph: {
    title: "AddrPass. Share a token, not an address.",
    description,
    type: "website",
    url: "https://addrpass.com",
    images: [{ url: "/film/poster.jpg", width: 720, height: 405 }],
  },
};

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="en" className={`${body.variable} ${display.variable} ${mono.variable}`}>
      <body className="antialiased">
        <Providers>{children}</Providers>
      </body>
    </html>
  );
}
