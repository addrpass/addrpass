import type { Metadata } from "next";
import Document, { siteMetadata } from "@/components/Document";
import { LANDING } from "@/lib/landing";

const { title, description } = LANDING.en.meta;

export const metadata: Metadata = {
  ...siteMetadata,
  title: { default: title, template: "%s · AddrPass" },
  description,
  keywords: ["address privacy", "tokenized address", "address sharing", "delivery privacy", "label without address", "open source"],
  openGraph: {
    title,
    description,
    type: "website",
    url: "https://addrpass.com",
    images: [{ url: "/film/poster.jpg", width: 720, height: 405 }],
  },
};

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return <Document lang="en">{children}</Document>;
}
