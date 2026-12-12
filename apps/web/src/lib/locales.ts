/** The languages of the landing page. The rest of the site is in English. */
export const LOCALES = ["en", "nl", "de", "fr", "es"] as const;
export type Locale = (typeof LOCALES)[number];

/** Each language by its own name. */
export const LANGUAGE: Record<Locale, string> = { en: "English", nl: "Nederlands", de: "Deutsch", fr: "Français", es: "Español" };

/** Where the landing page of a language lives. */
export const home = (locale: Locale) => (locale === "en" ? "/" : `/${locale}/`);
