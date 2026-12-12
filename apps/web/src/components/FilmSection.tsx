"use client";

import { useRef } from "react";
import FilmPlayer, { type FilmPlayerHandle } from "./film/FilmPlayer";
import type { FilmCopy } from "./film/copy";
import { STEPS } from "@/lib/content";
import type { Landing } from "@/lib/landing";

type Props = {
  film: FilmCopy;
  t: Landing["film"];
  steps: Landing["steps"];
  /** Length of the film, and of each step video. */
  length: string;
  stepLengths: string[];
  narrated: boolean;
};

/** The film with its five step videos. A step card plays that step in the player above. */
export default function FilmSection({ film, t, steps, length, stepLengths, narrated }: Props) {
  const player = useRef<FilmPlayerHandle>(null);
  const anchor = useRef<HTMLDivElement>(null);

  const play = (track: (typeof STEPS)[number]["track"]) => {
    anchor.current?.scrollIntoView({ block: "center" });
    player.current?.play(track);
  };

  return (
    <>
      <section id="film" className="pane mt-24" aria-labelledby="film-h">
        <div className="flex flex-wrap items-baseline justify-between gap-x-6 gap-y-2">
          <h2 id="film-h" className="h2">{t.title}</h2>
          <span className="label text-deep">{t.film} · {length} · {narrated ? t.narrated : t.captioned}</span>
        </div>
        <div ref={anchor}>
          <FilmPlayer ref={player} film={film} tabs label={t.aria} />
        </div>
      </section>

      <section id="steps" className="pane" aria-labelledby="steps-h">
        <h2 id="steps-h" className="h2">{steps.title}</h2>
        <ol className="grid gap-3.5 [grid-template-columns:repeat(auto-fit,minmax(190px,1fr))]">
          {STEPS.map((s, i) => (
            <li key={s.n} className="tile flex flex-col gap-3 p-5">
              <div className="flex items-center gap-2.5">
                <span className="num">{s.n}</span>
                <h3 className="text-lg font-extrabold">{steps.items[i].name}</h3>
              </div>
              <p className="flex-1 text-[14.5px] text-ink-2">{steps.items[i].line}</p>
              <button type="button" className="btn btn-quiet self-start !text-sm" onClick={() => play(s.track)}>
                <svg aria-hidden="true" width="12" height="12" viewBox="0 0 16 16" fill="currentColor">
                  <path d="M4 2l10 6-10 6z" />
                </svg>
                {steps.play} · {stepLengths[i]}
                <span className="sr-only">, {steps.step} {s.n}: {steps.items[i].name}</span>
              </button>
            </li>
          ))}
        </ol>
      </section>
    </>
  );
}
