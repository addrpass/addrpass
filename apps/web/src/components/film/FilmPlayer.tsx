"use client";

import { forwardRef, useEffect, useImperativeHandle, useRef } from "react";
import "./film.css";
import { mountFilm, type FilmHandle, type FilmTrack } from "./engine";

export type FilmPlayerHandle = { play(track: FilmTrack): void };

type Props = {
  /** Track shown first. "film" is the full film; s1 to s5 are the step videos. */
  track?: FilmTrack;
  /** Show the Film / step tabs. */
  tabs?: boolean;
  /** Show the collapsible transcript. */
  transcript?: boolean;
  label: string;
};

const FilmPlayer = forwardRef<FilmPlayerHandle, Props>(function FilmPlayer({ track = "film", tabs = false, transcript = true, label }, ref) {
  const el = useRef<HTMLDivElement>(null);
  const film = useRef<FilmHandle | null>(null);

  useEffect(() => {
    if (!el.current) return;
    film.current = mountFilm(el.current, { track, tabs, transcript });
    return () => {
      film.current?.destroy();
      film.current = null;
    };
  }, [track, tabs, transcript]);

  useImperativeHandle(ref, () => ({ play: (t) => film.current?.setTrack(t, true) }), []);

  return <div ref={el} className="apf" role="group" aria-label={label} />;
});

export default FilmPlayer;
