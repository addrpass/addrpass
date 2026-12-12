import type { Metadata } from "next";
import Document, { siteMetadata } from "@/components/Document";
import { LOCALES, type Locale } from "@/lib/locales";

export const metadata: Metadata = siteMetadata;

export const dynamicParams = false;
export const generateStaticParams = () => LOCALES.filter((l) => l !== "en").map((lang) => ({ lang }));

export default async function LanguageLayout({ children, params }: { children: React.ReactNode; params: Promise<{ lang: string }> }) {
  return <Document lang={(await params).lang as Locale}>{children}</Document>;
}
