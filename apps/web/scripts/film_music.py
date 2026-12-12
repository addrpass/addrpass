"""Makes the film music as long as a narration needs, from the one track there is.

The track is 64 s at 90 bpm and its harmony repeats every four bars. To lengthen it, a multiple of four bars is
played twice: the join is put where the two passes are most alike, lined up on the beat, and crossfaded.
"""
import subprocess, wave
import numpy as np

SR = 44100
BAR = 8 / 3  # four beats at 90 bpm


def load(f):
    raw = subprocess.check_output(["ffmpeg", "-loglevel", "error", "-i", str(f), "-ac", "2", "-ar", str(SR), "-f", "f32le", "-"])
    return np.frombuffer(raw, dtype=np.float32).reshape(-1, 2)


def spectra(sig, n, hop):
    return np.abs(np.fft.rfft(np.lib.stride_tricks.sliding_window_view(sig, n)[::hop] * np.hanning(n), axis=1))


def flux(sig, n, hop):
    """How much sound begins at each moment."""
    return np.maximum(0, np.diff(np.log1p(10 * spectra(sig, n, hop)), axis=0)).sum(axis=1)


def last_chord(mono):
    """The last strong onset before the track dies away."""
    f = flux(mono, 2048, 256)
    t = (np.arange(len(f)) + 1) * 256 / SR
    late = (t > 56) & (t < 60.5)
    return float(t[late & (f > 0.5 * f[late].max())][-1])


def lengthen(pcm, mono, bars):
    """The track with that many bars played twice, and the seconds it gained."""
    want = bars * BAR
    # Where is the track most like itself that many bars earlier? Compared by pitch class.
    n, hop = 8192, 1024
    s = spectra(mono, n, hop) ** 2
    freqs = np.fft.rfftfreq(n, 1 / SR)
    keep = (freqs > 60) & (freqs < 4000)
    pitch = np.round(12 * np.log2(freqs[keep] / 440)).astype(int) % 12
    c = np.stack([s[:, keep][:, pitch == p].sum(axis=1) for p in range(12)], axis=1)
    c = np.log1p(c / c.max() * 1e4)
    fps = SR / hop
    k = int(0.667 * fps)
    c = np.apply_along_axis(lambda v: np.convolve(v, np.ones(k) / k, "same"), 0, c)
    c -= c.mean(axis=1, keepdims=True)
    d = round(want * fps)
    alike = (c[d:] * c[:-d]).sum(axis=1) / (np.linalg.norm(c[d:], axis=1) * np.linalg.norm(c[:-d], axis=1) + 1e-9)
    w = int(2 * 0.667 * fps)
    _, join = max((float(alike[int(x * fps) - d - w:int(x * fps) - d + w // 2].mean()), float(x)) for x in np.arange(want + 4, 58.5, BAR / 8))

    # The exact shift: the one that makes the onsets of the two passes coincide over the six seconds before the join.
    step = 64
    onsets = lambda sig: np.convolve(flux(sig, 1024, step), np.hanning(15) / np.hanning(15).sum(), "same")
    a, b = int((join - 6) * SR), int(join * SR)
    lo, hi = int((want - 0.06) * SR) // step * step, int((want + 0.06) * SR) // step * step
    later, earlier = onsets(mono[a:b]), onsets(mono[max(0, a - hi):b - lo])
    score = lambda sh: np.corrcoef(later, earlier[(hi - sh) // step:][:len(later)])[0, 1]
    shift = max(range(lo, hi + 1, step), key=score)

    # A crossfade of one beat, ending at the join.
    f = int(0.667 * SR)
    out, back = pcm[b - f:b], pcm[b - f - shift:b - shift]
    t = np.linspace(0, 1, f, dtype=np.float32)[:, None]
    p = 0.5 if np.corrcoef(out.mean(axis=1), back.mean(axis=1))[0, 1] < 0.5 else 1.0
    return np.concatenate([pcm[:b - f], out * (1 - t) ** p + back * t ** p, pcm[b - shift:]]), shift / SR


def bed(folder, end):
    """The music whose last chord can fall at `end` seconds with the least change of speed, and that speed."""
    track = folder / "music.mp3"
    pcm = load(track)
    mono = pcm.mean(axis=1)
    chord = last_chord(mono)
    bars = min(range(0, 17, 4), key=lambda n: abs((chord + n * BAR) / end - 1))
    if not bars:
        return track, chord / end
    longer, gained = lengthen(pcm, mono, bars)
    f = folder / f"music-{bars}.wav"
    with wave.open(str(f), "wb") as w:
        w.setnchannels(2), w.setsampwidth(2), w.setframerate(SR)
        w.writeframes((np.clip(longer, -1, 1) * 32767).astype("<i2").tobytes())
    return f, (chord + gained) / end
