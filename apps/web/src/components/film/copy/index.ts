/*
 * The films in every language. copy/<language>.json holds the words, spoken and
 * on screen; timing/<language>.json is written by scripts/film.py and holds the
 * sound files and when each sentence starts. Import this from server components
 * only, and hand the result to FilmPlayer: a page then carries one language.
 */
import type { Locale } from "@/lib/locales";
import { fmt, type Caption } from "../player";
import en from "./en.json";
import nl from "./nl.json";
import de from "./de.json";
import fr from "./fr.json";
import es from "./es.json";
import enTiming from "../timing/en.json";
import nlTiming from "../timing/nl.json";
import deTiming from "../timing/de.json";
import frTiming from "../timing/fr.json";
import esTiming from "../timing/es.json";

type Words = typeof en;
export type PlayerCopy = Words["player"];

type FlowTiming = { cues: { film: number[] } & Record<"s1" | "s2" | "s3" | "s4" | "s5", number>; audio: Record<string, string>; captions: Record<string, Caption[]> };
type Moment = "approve" | "token" | "passes" | "zone" | "courierScans" | "passAgain" | "partner" | "label" | "window" | "scans" | "recorded" | "chain" | "revoke" | "expires";
type ChainTiming = { cues: number[]; marks: Record<Moment, number>; audio: string; captions: Caption[] };

export type FlowCopy = Omit<Words["flow"], "scenes"> & { scenes: { lab: string; hl: string; vo: string; step?: string; facts?: string[] }[]; timing: FlowTiming };
export type ChainCopy = Omit<Words["chain"], "scenes"> & { scenes: { lab: string; hl: string; vo: string }[]; timing: ChainTiming };
export type FilmCopy = { player: PlayerCopy } & ({ film: "flow"; copy: FlowCopy } | { film: "chain"; copy: ChainCopy });

const WORDS: Record<Locale, Words> = { en, nl: nl as Words, de: de as Words, fr: fr as Words, es: es as Words };
const TIMING = { en: enTiming, nl: nlTiming, de: deTiming, fr: frTiming, es: esTiming } as unknown as Record<Locale, { flow: FlowTiming; chain: ChainTiming }>;

export function films(locale: Locale) {
  const { player, flow, chain } = WORDS[locale];
  const timing = TIMING[locale];
  const { cues } = timing.flow;
  return {
    flow: { film: "flow", player, copy: { ...flow, timing: timing.flow } } as FilmCopy,
    chain: { film: "chain", player, copy: { ...chain, timing: timing.chain } } as FilmCopy,
    /** Lengths for the page around the player, and whether the film has a voice yet. */
    length: {
      film: fmt(cues.film[cues.film.length - 1]),
      steps: [cues.s1, cues.s2, cues.s3, cues.s4, cues.s5].map(fmt),
      chain: fmt(timing.chain.cues[timing.chain.cues.length - 1]),
    },
    narrated: { film: Boolean(timing.flow.audio.film), chain: Boolean(timing.chain.audio) },
  };
}
