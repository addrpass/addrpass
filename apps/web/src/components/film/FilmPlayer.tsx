"use client";

import { forwardRef, useEffect, useImperativeHandle, useRef } from "react";
import "./film.css";
import { chainFilm } from "./chain";
import type { FilmCopy } from "./copy";
import { flowFilm, type FilmTrack } from "./flow";
import { mountPlayer, type FilmHandle } from "./player";

export type FilmPlayerHandle = { play(track: FilmTrack): void };

type Props = {
  /** Which film, in which language, from films(): "flow" is the one-minute film with its five step videos, "chain" the delivery chain. */
  film: FilmCopy;
  /** Track shown first. For "flow", "film" is the full film and s1 to s5 are the step videos. */
  track?: FilmTrack;
  /** Show a tab for each track. */
  tabs?: boolean;
  /** Show the collapsible transcript. */
  transcript?: boolean;
  label: string;
};

const FilmPlayer = forwardRef<FilmPlayerHandle, Props>(function FilmPlayer({ film, track, tabs = false, transcript = true, label }, ref) {
  const el = useRef<HTMLDivElement>(null);
  const player = useRef<FilmHandle | null>(null);

  useEffect(() => {
    if (!el.current) return;
    player.current = mountPlayer(el.current, film.film === "flow" ? flowFilm(film.copy) : chainFilm(film.copy), film.player, { track, tabs, transcript });
    return () => {
      player.current?.destroy();
      player.current = null;
    };
  }, [film, track, tabs, transcript]);

  useImperativeHandle(ref, () => ({ play: (t) => player.current?.setTrack(t, true) }), []);

  return <div ref={el} className="apf" role="group" aria-label={label} />;
});

export default FilmPlayer;
