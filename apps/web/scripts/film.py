"""Builds the timings and the sound of the films, one language at a time.

  python3 scripts/film.py cost     <language ...>   characters still to record (free)
  python3 scripts/film.py estimate <language ...>   timings guessed from sentence length, no sound (free)
  python3 scripts/film.py record   <language ...>   records what is missing (PAID: one ElevenLabs credit per character)
  python3 scripts/film.py mix      <language ...>   timings from the recordings, and the mixed mp3 files (free)

The words come from src/components/film/copy/<language>.json. The result is src/components/film/timing/<language>.json
and, for mix, public/film/<language>/*.mp3 (English: public/film/*.mp3). Recordings are kept in .film-audio/<language>/
and made once: a text is recorded again only when it changes. The music is .film-audio/music.mp3.
--only a,b limits record to some parts, for a trial. The key is read from ELEVENLABS_API_KEY. Needs ffmpeg; mix needs numpy.
"""
import base64, json, os, re, subprocess, sys, urllib.error, urllib.request
from pathlib import Path

WEB = Path(__file__).resolve().parent.parent
FILM = WEB / "src/components/film"
AUDIO = WEB / ".film-audio"
VOICE = "21m00Tcm4TlvDq8ikWAM"  # Rachel: an American woman, the voice of the English films
LEAD, GAP, TAIL = 0.35, 0.5, 2.6  # silence before a scene, after it, and after the last one
STEP_LEAD, STEP_TAIL = 0.3, 0.9

split = lambda text: [s.strip() for s in re.findall(r"[^.!?]+[.!?]+", text)]


def parts(copy):
    """Every text to record, by name: film0-6, s1-5 and chain0-7."""
    flow, chain = copy["flow"]["scenes"], copy["chain"]["scenes"]
    out = {f"film{i}": s["vo"] for i, s in enumerate(flow)}
    out |= {f"s{i}": s["step"] for i, s in enumerate(flow) if "step" in s}
    return out | {f"chain{i}": s["vo"] for i, s in enumerate(chain)}


def length(f):
    return float(subprocess.check_output(["ffprobe", "-v", "error", "-show_entries", "format=duration", "-of", "csv=p=0", str(f)]))


def guess(text):
    """When each character is said, and the length of the speech, guessed from sentence lengths."""
    starts, t, pos = [0.0] * len(text), 0.0, 0
    for s in split(text):
        i = text.index(s, pos)
        pos = i + len(s)
        for j in range(len(s)):
            starts[i + j] = t + 0.1 + 0.062 * j
        t += 0.45 + 0.062 * len(s)
    return starts, t


def recorded(lang, name, text):
    f = AUDIO / lang / name
    d = json.loads(f.with_suffix(".json").read_text()) if f.with_suffix(".json").exists() else {}
    if d.get("text") != text:
        sys.exit(f"{lang} {name}: not recorded, or recorded with another text. Run cost, then record.")
    return d["alignment"]["character_start_times_seconds"], length(f.with_suffix(".mp3"))


def captions(text, starts, offset):
    out, pos = [], 0
    for s in split(text):
        i = text.index(s, pos)
        pos = i + len(s)
        out.append([round(offset + starts[i], 2), s])
    return out


def scenes(names, said):
    """Lays scenes end to end: the start of each and the end, the captions, and when each recording begins."""
    cues, caps, delays = [0.0], [], []
    for k, name in enumerate(names):
        text, starts, d = said[name]
        delays.append(cues[-1] + LEAD)
        caps += captions(text, starts, delays[-1])
        cues.append(round(delays[-1] + d + (TAIL if k == len(names) - 1 else GAP), 2))
    return cues, caps, delays


def timings(copy, said):
    flow_cues, flow_caps, flow_delays = scenes([f"film{i}" for i in range(7)], said)
    chain_cues, chain_caps, chain_delays = scenes([f"chain{i}" for i in range(8)], said)
    flow = {"cues": {"film": flow_cues}, "audio": {}, "captions": {"film": flow_caps}}
    for k in range(1, 6):
        text, starts, d = said[f"s{k}"]
        flow["cues"][f"s{k}"] = round(STEP_LEAD + d + STEP_TAIL, 2)
        flow["captions"][f"s{k}"] = captions(text, starts, STEP_LEAD)
    marks = {}
    for k, s in enumerate(copy["chain"]["scenes"]):
        text, starts, _ = said[f"chain{k}"]
        for name, words in s.get("words", {}).items():
            marks[name] = round(chain_delays[k] + starts[text.index(words)], 2)
    return {"flow": flow, "chain": {"cues": chain_cues, "marks": marks, "audio": "", "captions": chain_caps}}, flow_delays, chain_delays


def save(lang, t):
    d = lambda x: json.dumps(x, ensure_ascii=False)
    flow, chain = t["flow"], t["chain"]
    caps = ",\n".join(f'   "{k}": {d(v)}' for k, v in flow["captions"].items())
    (FILM / f"timing/{lang}.json").write_text(
        f'{{\n "flow": {{\n  "cues": {d(flow["cues"])},\n  "audio": {d(flow["audio"])},\n  "captions": {{\n{caps}\n  }}\n }},\n'
        f' "chain": {{\n  "cues": {d(chain["cues"])},\n  "marks": {d(chain["marks"])},\n  "audio": {d(chain["audio"])},\n  "captions": {d(chain["captions"])}\n }}\n}}\n'
    )
    print(lang, "· film", flow["cues"]["film"][-1], "s · chain", chain["cues"][-1], "s")


def missing(lang, texts):
    def has(name, text):
        f = AUDIO / lang / f"{name}.json"
        return f.exists() and json.loads(f.read_text())["text"] == text
    return {n: t for n, t in texts.items() if not has(n, t)}


def record(lang, texts):
    key = os.environ.get("ELEVENLABS_API_KEY") or sys.exit("ELEVENLABS_API_KEY is not set")
    (AUDIO / lang).mkdir(parents=True, exist_ok=True)
    for name, text in missing(lang, texts).items():
        body = {"text": text, "model_id": "eleven_multilingual_v2", "voice_settings": {"stability": 0.5, "similarity_boost": 0.75}}
        req = urllib.request.Request(
            f"https://api.elevenlabs.io/v1/text-to-speech/{VOICE}/with-timestamps?output_format=mp3_44100_128",
            data=json.dumps(body).encode(), headers={"xi-api-key": key, "Content-Type": "application/json"})
        try:
            d = json.load(urllib.request.urlopen(req, timeout=180))
        except urllib.error.HTTPError as e:
            sys.exit(f"{lang} {name}: {e.code} {e.read()[:300].decode(errors='replace')}")
        (AUDIO / lang / f"{name}.mp3").write_bytes(base64.b64decode(d["audio_base64"]))
        (AUDIO / lang / f"{name}.json").write_text(json.dumps({"text": text, "alignment": d["alignment"]}))
        print("recorded", lang, name, len(text))


def ffmpeg(inputs, graph, out):
    args = [a for f in inputs for a in ("-i", str(f))]
    subprocess.check_call(["ffmpeg", "-loglevel", "error", "-y", *args, "-filter_complex", ";".join(graph), "-map", "[o]", "-ar", "44100", "-b:a", "128k", str(out)])


LOUD = "amix=inputs=2:normalize=0:duration=longest,loudnorm=I=-16:TP=-1.5:LRA=11"


def mix_film(lang, names, delays, total, out):
    """The scenes over the music. Bars of the music are repeated, and its speed set, so that its last chord follows the last word."""
    from film_music import bed
    files = [AUDIO / lang / f"{n}.mp3" for n in names]
    voice_end = delays[-1] + length(files[-1])
    music, tempo = bed(AUDIO, voice_end + 0.1)
    n = len(files)
    graph = [f"[{k}:a]adelay={int(delays[k] * 1000)}:all=1[v{k}]" for k in range(n)]
    graph.append("".join(f"[v{k}]" for k in range(n)) + f"amix=inputs={n}:normalize=0[vo]")
    graph.append(f"[{n}:a]atempo={tempo:.4f},volume=0.17,afade=t=in:d=1.2,afade=t=out:st={total - 0.5:.2f}:d=0.5[m]")
    graph.append(f"[vo][m]{LOUD},atrim=0:{total}[o]")
    ffmpeg([*files, music], graph, out)
    print(f"  {out.name}: {music.name} at speed {tempo:.3f}")


def mix(lang, t, flow_delays, chain_delays):
    folder = "" if lang == "en" else f"{lang}/"
    out = WEB / "public/film" / folder
    out.mkdir(parents=True, exist_ok=True)
    cues = t["flow"]["cues"]
    mix_film(lang, [f"film{i}" for i in range(7)], flow_delays, cues["film"][-1], out / "film.mp3")
    mix_film(lang, [f"chain{i}" for i in range(8)], chain_delays, t["chain"]["cues"][-1], out / "chain.mp3")
    for k in range(1, 6):
        total = cues[f"s{k}"]
        at = 6 + k * 7  # each step takes another stretch of the music
        ffmpeg([AUDIO / lang / f"s{k}.mp3", AUDIO / "music.mp3"], [
            f"[0:a]adelay={int(STEP_LEAD * 1000)}:all=1[v]",
            f"[1:a]atrim={at}:{at + total + 0.5},asetpts=PTS-STARTPTS,volume=0.13,afade=t=in:d=0.8,afade=t=out:st={total - 1.5:.2f}:d=1.5[m]",
            f"[v][m]{LOUD},atrim=0:{total}[o]"], out / f"s{k}.mp3")
    t["flow"]["audio"] = {k: f"/film/{folder}{k}.mp3" for k in cues}
    t["chain"]["audio"] = f"/film/{folder}chain.mp3"


def main():
    mode, *langs = [a for a in sys.argv[1:] if not a.startswith("--")] or [""]
    only = next((a.split("=", 1)[1].split(",") for a in sys.argv if a.startswith("--only=")), None)
    if mode not in ("cost", "estimate", "record", "mix") or not langs:
        sys.exit(__doc__)
    total = 0
    for lang in langs:
        copy = json.loads((FILM / f"copy/{lang}.json").read_text())
        texts = parts(copy)
        if mode in ("cost", "record"):
            if only:
                texts = {n: texts[n] for n in only}
            todo = missing(lang, texts)
            total += sum(map(len, todo.values()))
            print(lang, "· to record:", " ".join(todo) or "nothing", "·", sum(map(len, todo.values())), "characters")
            if mode == "record":
                record(lang, texts)
            continue
        said = {n: (x, *(guess(x) if mode == "estimate" else recorded(lang, n, x))) for n, x in texts.items()}
        t, flow_delays, chain_delays = timings(copy, said)
        if mode == "mix":
            mix(lang, t, flow_delays, chain_delays)
        save(lang, t)
    if mode in ("cost", "record"):
        print("total", total)


main()
