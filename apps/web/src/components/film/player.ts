/*
 * The film player: the frame, the controls, the captions and the transcript.
 * A film supplies its stage and one function that draws the frame at time t.
 * Every frame is a pure function of time, so playing and seeking share one path.
 */
import type { PlayerCopy } from "./copy";

export type Caption = [start: number, text: string];

export type Track = {
  id: string;
  /** Label of its tab. */
  name: string;
  /** Length in seconds. */
  length: number;
  /** The narration. Without it, or if it cannot be fetched, the track runs on the clock with captions only. */
  audio?: string;
  captions: Caption[];
};

export type Stage = {
  /** Draws the frame at time t. Returns true to hide the caption, for an end card that carries its own words. */
  render(t: number, track: Track): boolean | void;
  /** Called when a track is chosen, before its first frame. */
  enter?(track: Track): void;
  /** Time of the opening still: a complete frame, so the page never starts on an empty stage. */
  still(track: Track): number;
};

export type Film = {
  /** Markup inside the 1920 by 1080 stage. */
  markup: string;
  tracks: Track[];
  /**
   * Builds the scene once. `find` looks up a data-f name inside this player;
   * `uid` keeps SVG ids apart on a page that holds several players.
   */
  build(find: (name: string) => HTMLElement, uid: string): Stage;
};

export type FilmHandle = { setTrack(id: string, play?: boolean): void; destroy(): void };
export type FilmOptions = { track?: string; tabs?: boolean; transcript?: boolean };

let count = 0;

/*
 * A narration is fetched whole and played from memory. A browser can jump inside a sound only when the host
 * serves parts of the file on request or when it holds all of it, and the site's host serves whole files only.
 * One fetch serves every player on the page.
 */
const fetched = new Map<string, Promise<string>>();
function sound(src: string) {
  let held = fetched.get(src);
  if (!held) {
    held = fetch(src)
      .then((res) => {
        if (!res.ok) throw new Error(`${src}: ${res.status}`);
        return res.blob();
      })
      .then((blob) => URL.createObjectURL(blob));
    // A failed fetch is tried again on the next play.
    held.catch(() => fetched.delete(src));
    fetched.set(src, held);
  }
  return held;
}

/** A moment of silence. Some browsers start a sound only inside the tap itself; playing this keeps the way open. */
const SILENCE = "data:audio/wav;base64,UklGRnQAAABXQVZFZm10IBAAAAABAAEAQB8AAEAfAAABAAgAZGF0YVAAAACAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgA==";

const chrome = (stage: string, say: PlayerCopy) => `
<div class="tabs" data-f="tabs" role="group" aria-label="${say.video}"></div>
<div class="frame" data-f="frame"><div data-f="stage">
${stage}
<div class="abs" data-f="sub" aria-live="off"><span data-f="subt"></span></div>
</div><button type="button" class="big" data-f="big" aria-label="${say.play}"><svg aria-hidden="true" width="26" height="26" viewBox="0 0 16 16" fill="#fff"><path d="M5 3l8 5-8 5z"></path></svg></button></div>
<div class="bar"><button type="button" data-f="play" aria-label="${say.play}">${say.play}</button><input type="range" data-f="scrub" min="0" max="0" step="0.01" value="0" aria-label="${say.position}"><output data-f="time">0:00 / 0:00</output></div>
<p class="note" data-f="note"></p>
<details data-f="tr"><summary>${say.transcript}</summary><ol class="script" data-f="script"></ol></details>
<audio data-f="audio"></audio>
`;

const escape = (s: string) => s.replace(/[&<>]/g, (c) => (c === "&" ? "&amp;" : c === "<" ? "&lt;" : "&gt;"));

export function fmt(s: number) {
  return Math.floor(s / 60) + ":" + String(Math.floor(s % 60)).padStart(2, "0");
}

export function mountPlayer(root: HTMLElement, film: Film, say: PlayerCopy, opts: FilmOptions = {}): FilmHandle {
  const uid = "-f" + ++count;
  let dead = false;
  root.innerHTML = chrome(film.markup, say);

  const find = (name: string) => root.querySelector<HTMLElement>(`[data-f="${name}"]`)!;
  const stage = film.build(find, uid);
  const audio = find("audio") as HTMLAudioElement;
  const scrub = find("scrub") as HTMLInputElement;
  const lines = () => root.querySelectorAll<HTMLElement>(".script button");
  const tabs = () => root.querySelectorAll<HTMLElement>('[data-f="tabs"] button');

  let track = film.tracks[0];
  /** The position while the film is not playing. */
  let pos = 0;
  let playing = false;
  /** Play was pressed and the narration is on its way. */
  let waiting = false;
  /** The narration that is on the audio element, by its address. */
  let attached = "";
  // While it plays, time comes from the narration once that has started, and from the clock until then or without it.
  let voiced = false;
  let t0 = 0;
  let clock0 = 0;
  const now = () => (!playing ? pos : voiced ? audio.currentTime : t0 + (performance.now() - clock0) / 1000);

  /** Draws the frame and its caption, and returns the index of the caption on screen. */
  function frame(t: number) {
    const hide = stage.render(t, track);
    let cur = -1;
    track.captions.forEach(([start], i) => {
      if (t >= start - 0.05) cur = i;
    });
    find("subt").textContent = cur < 0 ? "" : track.captions[cur][1];
    find("sub").style.opacity = cur < 0 || hide ? "0" : "1";
    return cur;
  }

  function controls(t: number, cur: number) {
    scrub.value = t.toFixed(2);
    find("time").textContent = fmt(t) + " / " + fmt(track.length);
    lines().forEach((b, i) => b.classList.toggle("on", i === cur));
  }

  function label(text: string) {
    find("play").textContent = text;
    find("play").setAttribute("aria-label", text);
  }

  const note = (text: string) => (find("note").textContent = text);

  /** Sets the narration to a position. Before it is attached there is nothing to set. */
  function cue(t: number) {
    if (!attached) return;
    try {
      audio.currentTime = t;
    } catch {
      // Not ready to be positioned; play() starts it from the beginning and the clock carries the film.
    }
  }

  /** Fetches the track's narration and puts it on the audio element. Resolves to whether it is there. */
  function fetchSound(tr: Track): Promise<boolean> {
    if (!tr.audio) return Promise.resolve(false);
    if (attached === tr.audio) return Promise.resolve(true);
    return sound(tr.audio).then(
      (url) => {
        if (dead || track !== tr) return false;
        if (attached !== tr.audio) {
          audio.src = url;
          attached = tr.audio!;
          note("");
        }
        return true;
      },
      () => false,
    );
  }

  function loop() {
    if (!playing || dead) return;
    const t = Math.min(now(), track.length);
    controls(t, frame(t));
    // The narration can end a few hundredths of a second before the film does.
    if (t >= track.length - 0.02 || (voiced && audio.ended)) {
      stop();
      pos = track.length;
      return;
    }
    requestAnimationFrame(loop);
  }

  function begin() {
    playing = true;
    voiced = false;
    t0 = pos;
    clock0 = performance.now();
    label(say.pause);
    if (attached) {
      cue(pos);
      audio.play().then(
        () => {
          if (playing) voiced = true;
        },
        () => {
          // The browser refused the sound. The clock and the captions carry the film.
        },
      );
    }
    requestAnimationFrame(loop);
  }

  function start() {
    if (playing || waiting) return;
    if (pos >= track.length - 0.05) seek(0);
    find("big").hidden = true;
    const tr = track;
    if (!tr.audio || attached === tr.audio) {
      begin();
      return;
    }
    // First play of this track: picture and voice start together, when the narration has arrived.
    waiting = true;
    label(say.loading);
    audio.src = SILENCE;
    audio.play().catch(() => {});
    fetchSound(tr).then((there) => {
      if (dead || track !== tr || !waiting) return;
      waiting = false;
      if (!there) note(say.failed);
      begin();
    });
  }

  function stop() {
    if (playing) pos = Math.min(now(), track.length);
    playing = false;
    waiting = false;
    voiced = false;
    audio.pause();
    find("big").hidden = false;
    label(say.play);
  }

  function seek(t: number) {
    pos = t;
    t0 = t;
    clock0 = performance.now();
    cue(t);
    controls(t, frame(t));
  }

  function choose(next: Track) {
    stop();
    track = next;
    scrub.max = String(next.length);
    tabs().forEach((b) => b.setAttribute("aria-pressed", String(b.dataset.id === next.id)));
    find("script").innerHTML = next.captions
      .map(([start, text]) => `<li><button type="button" data-t="${start}"><span>${fmt(start)}</span>${escape(text)}</button></li>`)
      .join("");
    lines().forEach((b) => b.addEventListener("click", () => seek(Math.max(0, Number(b.dataset.t)))));
    attached = "";
    audio.removeAttribute("src");
    note(next.audio ? "" : say.silent);
    stage.enter?.(next);
    seek(0);
    frame(stage.still(next));
  }

  find("tabs").innerHTML = film.tracks.map((tr) => `<button type="button" data-id="${tr.id}" aria-pressed="false">${escape(tr.name)}</button>`).join("");
  tabs().forEach((b) => b.addEventListener("click", () => choose(film.tracks.find((tr) => tr.id === b.dataset.id)!)));
  const toggle = () => (playing || waiting ? stop() : start());
  find("play").addEventListener("click", toggle);
  scrub.addEventListener("input", () => seek(Number(scrub.value)));

  const fit = () => {
    const w = find("frame").clientWidth;
    if (w) find("stage").style.transform = `scale(${w / 1920})`;
  };
  const resize = new ResizeObserver(fit);
  resize.observe(find("frame"));
  fit();

  find("big").addEventListener("click", (e) => {
    e.stopPropagation();
    start();
  });
  find("frame").addEventListener("click", toggle);
  // A mouse that rests on the player is a sign that Play may follow: the narration is fetched ahead.
  // A pointer that only passes over it while the page scrolls fetches nothing.
  let rest = 0;
  const enter = (e: PointerEvent) => {
    // Not on a connection whose owner asked the browser to save data.
    const saving = (navigator as Navigator & { connection?: { saveData?: boolean } }).connection?.saveData;
    if (e.pointerType !== "mouse" || saving) return;
    window.clearTimeout(rest);
    rest = window.setTimeout(() => void fetchSound(track), 250);
  };
  const leave = () => window.clearTimeout(rest);
  root.addEventListener("pointerenter", enter);
  root.addEventListener("pointerleave", leave);
  if (!opts.tabs || film.tracks.length < 2) find("tabs").hidden = true;
  if (!opts.transcript) find("tr").hidden = true;

  choose(film.tracks.find((tr) => tr.id === opts.track) || film.tracks[0]);
  // Text is measured again once the web fonts are in.
  document.fonts.ready.then(() => {
    if (!dead && !playing) frame(stage.still(track));
  });

  return {
    setTrack(id, play) {
      const next = film.tracks.find((tr) => tr.id === id);
      if (!next) return;
      choose(next);
      if (play) start();
    },
    destroy() {
      dead = true;
      stop();
      leave();
      root.removeEventListener("pointerenter", enter);
      root.removeEventListener("pointerleave", leave);
      resize.disconnect();
      root.innerHTML = "";
    },
  };
}
