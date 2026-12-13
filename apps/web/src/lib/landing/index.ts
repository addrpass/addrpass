import type { Metadata } from "next";
import { siteMetadata } from "@/components/Document";
import { home, LOCALES, type Locale } from "@/lib/locales";
import de from "./de";
import en, { type Landing } from "./en";
import es from "./es";
import fr from "./fr";
import nl from "./nl";

export type { Landing };
/** The words of the landing page. Import from server components, so that a page carries one language. */
export const LANDING: Record<Locale, Landing> = { en, nl, de, fr, es };

/** The pages that have one address for every language: the English ones and the app. */
export const englishMetadata: Metadata = {
  ...siteMetadata,
  title: { default: LANDING.en.meta.title, template: "%s · AddrPass" },
  description: LANDING.en.meta.description,
  keywords: ["address privacy", "tokenized address", "address sharing", "delivery privacy", "label without address", "open source"],
  openGraph: {
    title: LANDING.en.meta.title,
    description: LANDING.en.meta.description,
    type: "website",
    url: "https://addrpass.com",
    images: [{ url: "/film/poster.jpg", width: 720, height: 405 }],
  },
};

/** Title, description and the links that tell search engines about the other languages. */
export function landingMetadata(locale: Locale): Metadata {
  const { title, description, og } = LANDING[locale].meta;
  return {
    title: { absolute: title },
    description,
    alternates: {
      canonical: home(locale),
      languages: { ...Object.fromEntries(LOCALES.map((l) => [l, home(l)])), "x-default": "/" },
    },
    openGraph: {
      title,
      description,
      type: "website",
      url: home(locale),
      locale: og,
      images: [{ url: locale === "en" ? "/film/poster.jpg" : `/film/${locale}/poster.jpg`, width: 720, height: 405 }],
    },
  };
}
