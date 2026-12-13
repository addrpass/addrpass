/** The languages of the landing page. The rest of the site is in English. */
export const LOCALES = ["en", "nl", "de", "fr", "es"] as const;
export type Locale = (typeof LOCALES)[number];

/** Each language by its own name. */
export const LANGUAGE: Record<Locale, string> = { en: "English", nl: "Nederlands", de: "Deutsch", fr: "Français", es: "Español" };

/**
 * Where the landing page of a language lives. From a page outside the landing
 * page, link to "/" with a plain <a>: the worker then picks the language, which
 * it cannot do when next/link swaps the page in the browser.
 */
export const home = (locale: Locale) => (locale === "en" ? "/" : `/${locale}/`);

/** The link of a language in the menu. The worker remembers the choice and drops it from the address. */
export const choose = (locale: Locale) => `${home(locale)}?lang=${locale}`;

export const isLocale = (value: unknown): value is Locale => LOCALES.includes(value as Locale);
