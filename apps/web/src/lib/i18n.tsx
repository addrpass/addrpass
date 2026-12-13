"use client";

// The languages of the app: the dashboard, and the pages around signing in,
// approving a request and reading a pass. The English text stands in the code
// and is the key of its translations in lib/words/<language>.ts. A text
// without a translation does not compile. Where one English word needs two
// translations, a note after a bar tells them apart: "Active|f" reads "Active".
import { createContext, Fragment, useCallback, useContext, useEffect, useMemo, useState } from "react";
import { choose, isLocale, LANGUAGE, LOCALES, type Locale } from "./locales";
import type nl from "./words/nl";

export type Text = keyof typeof nl;
export type Words = Record<Text, string>;
type Values = Record<string, string | number>;

const WORDS: Record<Exclude<Locale, "en">, () => Promise<{ default: Words }>> = {
  nl: () => import("./words/nl"),
  de: () => import("./words/de"),
  fr: () => import("./words/fr"),
  es: () => import("./words/es"),
};

/**
 * Runs before the page is drawn. It finds the language: the one chosen before
 * (the cookie the worker keeps), else the first the browser asks for that we
 * have. The pages are built in English, so in another language they stay
 * hidden until the words are in place; see [data-wait] in globals.css.
 */
const FIND_LANGUAGE = `(function(){
var known=/^(${LOCALES.join("|")})$/,d=document.documentElement;
var m=document.cookie.match(/(?:^|; )lang=([a-z]+)/),l=m&&known.test(m[1])&&m[1];
if(!l)l=(navigator.languages||[]).map(function(x){return x.toLowerCase().split("-")[0]}).filter(function(x){return known.test(x)})[0]||"en";
d.lang=l;if(l!=="en")d.setAttribute("data-wait","")})()`;

export const LanguageScript = () => <script dangerouslySetInnerHTML={{ __html: FIND_LANGUAGE }} />;

function translator(locale: Locale, words: Words | null) {
  const find = (text: string) => (words as Record<string, string> | null)?.[text];
  const say = (text: string) => find(text) ?? text.replace(/\|\w+$/, "");
  const t = (text: Text, values?: Values) => say(text).replace(/\{(\w+)\}/g, (hole, name) => String(values?.[name] ?? hole));
  const rules = new Intl.PluralRules(locale);
  // Dates follow the language, in the form of the visitor's own region if the browser names one.
  const region = () => navigator.languages.find((l) => l.toLowerCase().split("-")[0] === locale) ?? (locale === "en" ? "en-GB" : locale);
  const date = (iso: string, form: Intl.DateTimeFormatOptions) => new Date(iso).toLocaleString(region(), form);
  return {
    locale,
    t,
    /** A text with elements in it: each {name} is replaced by the element of that name. */
    rich: (text: Text, parts: Record<string, React.ReactNode>) =>
      say(text).split(/\{(\w+)\}/).map((part, i) => <Fragment key={i}>{i % 2 ? parts[part] : part}</Fragment>),
    /** The text for one or for several, with the number as {n}. */
    count: (n: number, one: Text, several: Text, values?: Values) => t(rules.select(n) === "one" ? one : several, { n, ...values }),
    /** A text that came from the API, if we have words for it. */
    known: say,
    /** A text for use inside a sentence. German nouns keep their capital. */
    inline: (text: Text) => (locale === "de" ? say(text) : say(text).replace(/^./, (c) => c.toLowerCase())),
    /** What went wrong: the API's own message where it can be said in this language, else the given text. */
    failure: (err: unknown, otherwise: Text) => {
      const message = err instanceof Error ? err.message : "";
      return find(message) ?? (locale === "en" && message ? message : t(otherwise));
    },
    fmt: (iso: string) => date(iso, { day: "numeric", month: "short", hour: "2-digit", minute: "2-digit" }),
    fmtDay: (iso: string) => date(iso, { day: "numeric", month: "short", year: "numeric" }),
    fmtDate: (iso: string) => date(iso, { day: "numeric", month: "short" }),
    fmtTime: (iso: string) => date(iso, { hour: "2-digit", minute: "2-digit" }),
  };
}

export type I18n = ReturnType<typeof translator>;
const Context = createContext<I18n & { setLocale: (locale: Locale) => void }>({ ...translator("en", null), setLocale: () => {} });
export const useI18n = () => useContext(Context);

export function AppLanguage({ children }: { children: React.ReactNode }) {
  const [state, setState] = useState<{ locale: Locale; words: Words | null }>({ locale: "en", words: null });

  const speak = useCallback(async (locale: Locale) => {
    try {
      setState({ locale, words: locale === "en" ? null : (await WORDS[locale]()).default });
    } catch {
      // The words did not arrive: the page stays in the language it has.
      const root = document.documentElement;
      if (root.hasAttribute("data-wait")) root.lang = "en";
      root.removeAttribute("data-wait");
    }
  }, []);

  useEffect(() => {
    const { lang } = document.documentElement;
    if (isLocale(lang) && lang !== "en") speak(lang);
  }, [speak]);

  useEffect(() => {
    const root = document.documentElement;
    if (root.hasAttribute("data-wait") && state.locale === "en") return;
    root.lang = state.locale;
    root.removeAttribute("data-wait");
  }, [state]);

  const value = useMemo(
    () => ({
      ...translator(state.locale, state.words),
      setLocale: (locale: Locale) => {
        speak(locale);
        // The worker keeps the choice, so that it also holds on the landing page.
        fetch(choose(locale), { redirect: "manual", keepalive: true }).catch(() => {});
      },
    }),
    [state, speak],
  );
  return <Context.Provider value={value}>{children}</Context.Provider>;
}

/** Changes the language in place: what was typed on the page stays. */
export function LanguageSelect() {
  const { t, locale, setLocale } = useI18n();
  return (
    <select aria-label={t("Language")} className="min-h-11 cursor-pointer rounded-lg bg-transparent px-2 text-[14.5px] font-semibold text-fg-2 hover:text-ink" value={locale} onChange={(e) => setLocale(e.target.value as Locale)}>
      {LOCALES.map((l) => <option key={l} value={l} lang={l}>{LANGUAGE[l]}</option>)}
    </select>
  );
}
