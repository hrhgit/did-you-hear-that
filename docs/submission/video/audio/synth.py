"""Instruments, sound effects and the mix, all synthesised: no samples and no recordings, so there is nothing to license.

The score of a film is score.py; this file has no tune in it. It reads build/cues.json (written by tools/cues.mjs).
"""
import json, re, subprocess
from functools import lru_cache
from pathlib import Path
import numpy as np
from scipy.io import wavfile
from scipy.ndimage import maximum_filter1d, uniform_filter1d
from scipy.signal import butter, sosfilt, fftconvolve

BUILD = Path(__file__).resolve().parent.parent / "build"
film = json.load(open(BUILD / "cues.json"))
SR, DUR, BEATS = 48000, film["dur"], film["beats"]
BEAT = 60 / film["bpm"]; BAR = BEAT * BEATS
N = int(DUR * SR) + SR * 4
rng = np.random.default_rng(5)
hz = lambda m: 440 * 2 ** ((m - 69) / 12)
T = lambda d: np.arange(int(d * SR)) / SR
noise = lambda d: rng.standard_normal(int(d * SR))

def filt(x, kind, f, order=2):
    return sosfilt(butter(order, f, kind, fs=SR, output="sos"), x)

def fade(x, a=0.002, r=0.01):
    n = x.shape[-1]; na, nr = min(n, int(a * SR)), min(n, int(r * SR))
    x = x.copy(); x[..., :na] *= np.linspace(0, 1, na); x[..., n - nr:] *= np.linspace(1, 0, nr)
    return x

class Bus:
    def __init__(self): self.x = np.zeros((2, N))
    def add(self, t, s, gain=1.0, pan=0.0):
        i = int(round(t * SR))
        if i < 0: s, i = s[..., -i:], 0
        n = min(s.shape[-1], N - i)
        if n <= 0: return
        if s.ndim == 1:
            a = (pan + 1) * np.pi / 4
            s = np.stack([s * np.cos(a), s * np.sin(a)]) * 1.414
        self.x[:, i:i + n] += s[:, :n] * gain

B = {k: Bus() for k in ("drone", "pad", "pluck", "piano", "bass", "drum", "fx", "fxwet")}
KICKS = []                            # when the pad gives way to a kick

# ---------------------------------------------------------------- instruments (m is a MIDI note)
@lru_cache(None)
def piano(m, d=3.0, soft=1.0):
    t, f0, y = T(d), hz(m), 0
    for n in range(1, 9):
        f = n * f0 * np.sqrt(1 + 0.0004 * n * n)
        if f > 9000: break
        y = y + np.exp(-0.42 * soft * (n - 1)) / n ** 0.35 * np.exp(-t * (0.75 + 0.35 * n + f0 / 900)) * np.sin(2 * np.pi * f * t + n)
    thump = filt(rng.standard_normal(len(t)) * np.exp(-t * 70), "lowpass", 700) * 0.5
    return fade((y + thump) * (1 - np.exp(-t * 260)), 0.001, 0.2) * 0.33

@lru_cache(None)
def pluck(m, d=0.9, bright=1.0):
    t, f0, y = T(d), hz(m), 0
    for n in range(1, 10):
        if n * f0 > 10000: break
        y = y + np.exp(-0.55 * (n - 1) / bright) / n * np.exp(-t * (4.2 + 2.6 * n / bright)) * np.sin(2 * np.pi * n * f0 * t)
    y = y + 0.18 * np.exp(-t * 28) * np.sin(2 * np.pi * f0 * 4.02 * t)
    return fade(y * (1 - np.exp(-t * 600)), 0.0008, 0.08) * 0.5

@lru_cache(None)
def bell(m, d=2.6):
    t, f = T(d), hz(m)
    y = np.exp(-t * 2.0) * np.sin(2 * np.pi * f * t) + 0.32 * np.exp(-t * 3.2) * np.sin(2 * np.pi * 2.005 * f * t)
    y += 0.2 * np.exp(-t * 6) * np.sin(2 * np.pi * 3.01 * f * t) + 0.16 * np.exp(-t * 9) * np.sin(2 * np.pi * 5.43 * f * t)
    return fade(y * (1 - np.exp(-t * 500)), 0.0008, 0.3) * 0.42

@lru_cache(None)
def marimba(m, d=0.8):
    t, f = T(d), hz(m)
    y = np.exp(-t * 7) * np.sin(2 * np.pi * f * t) + 0.35 * np.exp(-t * 22) * np.sin(2 * np.pi * 3.93 * f * t) + 0.12 * np.exp(-t * 50) * np.sin(2 * np.pi * 9.2 * f * t)
    return fade(y * (1 - np.exp(-t * 900)), 0.0005, 0.1) * 0.6

def pad(notes, d, bright=1.0, attack=0.6, release=0.9):
    t = T(d + release); out = np.zeros((2, len(t)))
    env = np.minimum(1, t / attack) ** 1.3 * np.minimum(1, np.maximum(0, (d + release - t) / release)) ** 1.3
    for j, m in enumerate(notes):
        f0 = hz(m)
        for v, (c, p) in enumerate(((-7, -.8), (-2.5, .35), (3, -.3), (7.5, .85))):
            f = f0 * 2 ** (c / 1200); y = 0
            for n in range(1, 9):
                if n * f > 5200: break
                y = y + np.sin(2 * np.pi * n * f * t + j * 1.7 + v * 2.1 + n) / n ** (1.85 / bright) * (1 + .25 * np.sin(2 * np.pi * (.11 + .05 * v) * t + j + n))
            a = (p + 1) * np.pi / 4
            out += np.stack([y * np.cos(a), y * np.sin(a)])
    return out * env * 0.05

def swell(notes, d):                  # a reversed chord: leads into the next downbeat
    y = pad(notes, d, 1.1, 0.02, 0.4)[:, :int(d * SR)]
    return y * np.linspace(0, 1, y.shape[1]) ** 3

@lru_cache(None)
def bassnote(m, d):
    t, f = T(d), hz(m)
    y = np.sin(2 * np.pi * f * t) + 0.6 * np.sin(4 * np.pi * f * t) * np.exp(-t * 2.4) + 0.32 * np.sin(6 * np.pi * f * t) * np.exp(-t * 4) + 0.14 * np.sin(8 * np.pi * f * t) * np.exp(-t * 6)
    return fade(np.tanh(1.4 * y) * (1 - np.exp(-t * 160)) * np.exp(-t * .7), 0.003, 0.06) * 0.55

@lru_cache(None)
def kick():
    t = T(0.34); ph = 2 * np.pi * (47 * t + (118 - 47) / 34 * (1 - np.exp(-34 * t)))
    return fade(np.sin(ph) * np.exp(-t * 11) + 0.22 * filt(rng.standard_normal(len(t)) * np.exp(-t * 300), "lowpass", 2500), 0.0005, 0.05)
def hat(d=0.05): t = T(d); return filt(noise(d) * np.exp(-t * 90 / (d / 0.05)), "highpass", 7200) * 0.4
def shaker(): t = T(0.13); return filt(noise(0.13) * np.sin(np.pi * t / 0.13) ** 2, "bandpass", [4200, 9500]) * 0.5
def clap():
    t = T(0.22); y = noise(0.22) * np.exp(-t * 26)
    for k in (0, .011, .022): y += noise(0.22) * np.exp(-np.maximum(0, t - k) * 180) * (t >= k) * .6
    return filt(y, "bandpass", [900, 4200]) * 0.35
def tick(): t = T(0.05); return (np.sin(2 * np.pi * 1850 * t) * np.exp(-t * 170) + .5 * np.sin(2 * np.pi * 3120 * t) * np.exp(-t * 240)) * .4

# ---------------------------------------------------------------- harmony and patterns
def chord(name):
    """'Dm', 'Bb', 'Csus4', 'Fmaj7', 'G7', 'F/A' -> (bass note, five pad notes, four arpeggio notes)."""
    m = re.fullmatch(r"([A-G][#b]?)(maj7|m7|m|7|sus4|sus2|6|)(?:/([A-G][#b]?))?", name)
    if not m: raise SystemExit(f"unknown chord {name}")
    pc = lambda s: ("C D EF G A B".index(s[0]) + s.count("#") - s.count("b")) % 12
    iv = {"": (0, 4, 7), "m": (0, 3, 7), "7": (0, 4, 7, 10), "maj7": (0, 4, 7, 11), "m7": (0, 3, 7, 10), "sus4": (0, 5, 7), "sus2": (0, 2, 7), "6": (0, 4, 7, 9)}[m[2]]
    root, low = pc(m[1]), pc(m[3] or m[1])
    tones = {(root + i) % 12 for i in iv}
    stack = lambda a, b: [n for n in range(a, b) if n % 12 in tones]
    up = stack(57, 80)
    return 33 + (low - 33) % 12, (45 + (low - 45) % 12, *up[:4]), tuple([n for n in up if n >= 60][:4])

def drone(t0, t1, notes, g=.10):
    d = t1 - t0; t = T(d); y = np.zeros((2, len(t)))
    for j, m in enumerate(notes):
        for c, p in ((-4, -.6), (4, .6)):
            f = hz(m) * 2 ** (c / 1200)
            s = np.sin(2 * np.pi * f * t) + .35 * np.sin(4 * np.pi * f * t + 1) + .2 * np.sin(6 * np.pi * f * t) * (.5 + .5 * np.sin(2 * np.pi * .13 * t + j))
            a = (p + 1) * np.pi / 4; y += np.stack([s * np.cos(a), s * np.sin(a)])
    air = filt(noise(d), "bandpass", [250, 900]) * .12
    y += np.stack([air, np.roll(air, 900)])
    B["drone"].add(t0, y * np.minimum(1, t / 1.6) * np.minimum(1, (d - t) / .35), g)

VEL = (1, .55, .72, .5, .85, .55, .72, .5)
def arp(b, name, g=.36, bright=1.0, step=.5, octave=0, spread=.35, pattern=(0, 2, 1, 3, 2, 1, 3, 2), start=0.0, until=None, voice=pluck):
    tones = chord(name)[2]
    for k in range(int(round(BEATS / step))):
        if start - 1e-6 <= k * step < (until if until is not None else BEATS) - 1e-6:
            s = voice(tones[pattern[k % len(pattern)]] + octave, .9, bright) if voice is pluck else voice(tones[pattern[k % len(pattern)]] + octave)
            B["pluck"].add(b * BAR + k * step * BEAT, s, g * VEL[k % 8], spread * (-1) ** k)
def padbar(b, name, g=.62, bright=.95, bars=1, **kw): B["pad"].add(b * BAR, pad(chord(name)[1], bars * BAR, bright, **kw), g)
def bassline(b, name, beats, g=.44, length=.5):          # beats: [(beat, semitones above the bass note), ...]
    for x, up in beats: B["bass"].add(b * BAR + x * BEAT, bassnote(chord(name)[0] + up, length), g)
def drums(b, kicks=(), hats=(), claps=(), shakes=(), g=1.0):
    o = b * BAR
    for x in kicks: B["drum"].add(o + x * BEAT, kick(), .62 * g); KICKS.append(o + x * BEAT)
    for x in hats: B["drum"].add(o + x * BEAT, hat(), .30 * g * (1 if x % 1 else .7), .25)
    for x in claps: B["drum"].add(o + x * BEAT, clap(), .30 * g, -.1)
    for x in shakes: B["drum"].add(o + x * BEAT, shaker(), .16 * g * (1.2 if x % 1 == .5 else .8), -.3)
def ticks(b, beats, g=.08):
    for x in beats: B["drum"].add(b * BAR + x * BEAT, tick(), g, .2 * (-1) ** int(x))
def notes(bus, seq, voice, pan=0.0):                     # seq: [(seconds, note, gain), ...]
    for t, m, g in seq: B[bus].add(t, voice(m), g, pan)

# ---------------------------------------------------------------- sound effects
def sweepnoise(d, f0, f1, q=.5, shape="sin"):
    n = noise(d); t = np.linspace(0, 1, len(n)); out = np.zeros_like(n); K = 24; edge = np.linspace(0, len(n), K + 1).astype(int)
    for k in range(K):                # one band at a time, overlapped
        a, b = edge[max(0, k - 1)], edge[min(K, k + 2)]
        c = f0 * (f1 / f0) ** ((k + .5) / K); lo, hi = max(30, c * (1 - q / 2)), min(c * (1 + q / 2), 20000)
        out[a:b] += filt(n[a:b], "bandpass", [lo, hi]) * np.hanning(b - a + 2)[1:-1]
    return out * (np.sin(np.pi * t) ** 1.6 if shape == "sin" else t ** 2.4 if shape == "up" else (1 - t) ** 1.8)
def tone(d, f, k): t = T(d); return np.sin(2 * np.pi * f * t) * np.exp(-t * k)
def chirp(d, f0, f1, k): t = T(d); return np.sin(2 * np.pi * np.cumsum(f1 + (f0 - f1) * np.exp(-t * k)) / SR)
def burst(d, lo, hi, k): t = T(d); return filt(noise(d) * np.exp(-t * k), "bandpass", [lo, hi])
def layer(*xs): n = max(len(x) for x in xs); return sum(np.pad(x, (0, n - len(x))) for x in xs)
def late(x, s): return np.concatenate([np.zeros(int(s * SR)), x])

def _hit(c):
    t = T(2.2); low = np.sin(2 * np.pi * (36 * t + 60 / 9 * (1 - np.exp(-9 * t)))) * np.exp(-t * 2.1)
    return layer(np.tanh(1.8 * low), burst(.5, 80, 900, 11) * 1.4, burst(.12, 1500, 7000, 60) * .6, burst(1.6, 300, 1400, 3) * .18)
def _rewind(c):
    d = 1.15; t = T(d); w = np.sin(2 * np.pi * np.cumsum(220 + 1500 * (t / d) ** 2 + 90 * np.sin(2 * np.pi * 17 * t)) / SR)
    return layer(sweepnoise(d, 500, 6500, .8, "up") * 1.6, w * (t / d) ** 2 * .12 * (.6 + .4 * np.sign(np.sin(2 * np.pi * 34 * t))))
def _print(c):
    d = .15; t = T(d); buzz = filt(np.sign(np.sin(2 * np.pi * 120 * t)) * (1 - t / d), "bandpass", [500, 3800]) * .8
    return layer(buzz, burst(d, 1800, 6500, 14) * .5, tone(.25, 92, 22), burst(.03, 900, 3000, 150))
v = lambda a=.92, b=1.1: rng.uniform(a, b)
n_ = lambda c, d=72: hz(c.get("note", d))

# type: (what it is for, gain, share sent to the reverb, sound)
FX = {
    # hands and machines
    "key":     ("one key while text is typed", .40, 0, lambda c: layer(burst(.045, 1400 * v(), 5200 * v(), 150) * .55, tone(.05, 190 * v(), 95) * .35)),
    "enter":   ("the return key, sending", .50, .1, lambda c: layer(burst(.08, 700, 3600, 80) * .8, tone(.12, 120, 40) * .7)),
    "click":   ("a mouse click on the interface", .36, .05, lambda c: layer(burst(.02, 2000, 7500, 320) * .9, late(burst(.02, 1500, 5000, 320) * .5, .07), tone(.03, 900, 160) * .3)),
    "tick":    ("a small step: a row, a counter, a list item", .24, .2, lambda c: layer(tone(.05, 1500 * v(), 90) * .5, burst(.02, 2500, 8000, 260) * .4)),
    "event":   ("the program did something: a tool call, a request", .28, .25, lambda c: layer(tone(.09, 1318, 60) * .5, tone(.09, 1976, 85) * .22, burst(.03, 2500, 7000, 200) * .3)),
    "reply":   ("the program or the agent says something", .26, .35, lambda c: layer(tone(.22, 659, 22) * .6, late(tone(.25, 988, 20) * .4, .06))),
    "flip":    ("a digit or a tile turns", .46, .12, lambda c: layer(burst(.035, 1800 * v(), 6200, 190) * .9, late(burst(.03, 1200, 4200 * v(), 210) * .7, .014), tone(.07, 330 * v(), 70) * .55)),
    "print":   ("a line of paper comes out", .34, .12, _print),
    # movement
    "whoosh":  ("something large moves, the camera travels", .28, .3, lambda c: sweepnoise(.8, 500, 2400, .9) * 1.6),
    "panel":   ("a panel or card slides in", .24, .2, lambda c: sweepnoise(.45, 700, 2600, .9) * 1.4),
    "sweep":   ("a highlight is drawn, a wipe", .26, .1, lambda c: sweepnoise(.55, 1500, 4200, .8) * 1.6),
    "paper":   ("a new ground covers the picture", .36, .25, lambda c: layer(sweepnoise(.85, 5200, 900, 1.1) * 1.8, late(burst(.2, 120, 700, 24) * .8, .74))),
    "rise":    ("tension, lands .8 s later", .28, .3, lambda c: layer(sweepnoise(.85, 350, 3000, .9, "up") * 1.2, late(tone(.3, 110, 18) * .9, .8), late(burst(.06, 600, 3000, 90) * .5, .8))),
    "rewind":  ("time runs backwards, 1.15 s", .34, .25, _rewind),
    # weight
    "hit":     ("the moment of the film: once, twice at most", .50, .45, _hit),
    "thud":    ("a heavy thing is put down", .42, .3, lambda c: layer(tone(.5, 82, 11), tone(.3, 123, 18) * .4, burst(.1, 150, 900, 45) * .7)),
    "sub":     ("the floor drops", .34, .1, lambda c: chirp(1.5, 78, 38, 2.2) * np.exp(-T(1.5) * 1.6) * .9),
    "cut":     ("something is cut off or removed", .40, .3, lambda c: layer(burst(.07, 2600, 9500, 60), late(burst(.1, 1800, 8000, 45), .07), late(sweepnoise(.6, 3000, 500, 1.0, "down") * .8, .12), late(tone(.7, 65, 7) * .9, .07))),
    "gather":  ("many things become one", .40, .35, lambda c: layer(tone(.8, 73.4, 6), burst(.2, 200, 1500, 22) * .6, late(tone(.5, 146.8, 9) * .3, .02))),
    # meaning; these are in tune: give them note (MIDI) from the chord that is playing
    "bell":    ("an answer, a fact arrives", .32, .5, lambda c: bell(c.get("note", 81))),
    "bloom":   ("one of many: nodes, points, results; raise note as they come", .16, .6, lambda c: tone(.6, n_(c, 86), 9) * .5 + tone(.6, n_(c, 86) * 2.01, 16) * .16),
    "pop":     ("a label or a mark appears", .24, .3, lambda c: layer(tone(.3, n_(c, 76), 14) * .8, burst(.02, 2500, 7000, 260) * .35)),
    "no":      ("wrong, refused, failed", .32, .25, lambda c: layer(tone(.25, 233, 20) * .8, late(tone(.3, 174.6, 16) * .7, .07), burst(.03, 1000, 3000, 140) * .5)),
    "yes":     ("right, passed, done", .32, .5, lambda c: layer(marimba(c.get("note", 72)), late(marimba(c.get("note", 72) + 7), .09))),
    "end":     ("the name of the project", .34, .55, lambda c: layer(bell(c.get("note", 84), 4) * .5, late(bell(c.get("note", 84) + 5, 4) * .5, BEAT), late(bell(c.get("note", 84) - 3, 4) * .5, 2 * BEAT), tone(2, 43.7, 1.6) * .8)),
}

def play_cues(extra={}):
    """Puts a sound under every cue of the film. extra adds or replaces types, in the form of FX."""
    table = {**FX, **extra}
    for u in film.get("clips", []):                                     # the sound of the footage itself, where the film asks for it
        f = BUILD.parent / "stage/clips" / u["clip"] / "sound.wav"
        if not u["sound"] or u["speed"] != 1: continue
        if not f.exists(): raise SystemExit(f"clip '{u['clip']}' has no sound.wav: run tools/clips.mjs with --sound")
        s = wavfile.read(f)[1].astype(float).T / 32768; i = int(u["from"] * SR); s = s[:, i:i + int((u["b"] - u["a"]) * SR)]
        if s.shape[1] > SR // 10: B["fx"].add(u["a"], fade(s, .03, .06), u["sound"])
    for c in film["cues"]:
        if c["type"] not in table: raise SystemExit(f"no sound for cue '{c['type']}' at {c['t']}; known: {', '.join(table)}")
        _, g, wet, make = table[c["type"]]
        s = fade(np.asarray(make(c)), .0006, .02); g *= c.get("gain", 1)
        B["fx"].add(c["t"], s, g, c.get("pan", 0)); B["fxwet"].add(c["t"], s, g * wet, c.get("pan", 0))

# ---------------------------------------------------------------- mix
def impulse(d, lo, hi, seed):
    r = np.random.default_rng(seed); t = T(d); y = np.stack([r.standard_normal(len(t)) for _ in range(2)]) * np.exp(-t * 6.9 / d)
    y = np.stack([filt(filt(c, "lowpass", hi), "highpass", lo) for c in y]); y[:, :int(.012 * SR)] *= .2
    return y / np.sqrt((y ** 2).sum(1, keepdims=True))
def reverb(x, d=2.4, lo=220, hi=5200, seed=1):
    ir = impulse(d, lo, hi, seed); return np.stack([fftconvolve(x[k], ir[k])[:N] for k in range(2)])
def pingpong(x, s, fb=.38, n=5):
    out = np.zeros_like(x); d = int(s * SR); m = filt(x.mean(0), "lowpass", 3800)
    for k in range(1, n + 1):
        if k * d < N: out[k % 2, k * d:] += m[:N - k * d] * fb ** k
    return out
def limit(y, ceil):                   # look-ahead peak limiter
    pk = np.abs(y).max(0); w = int(.004 * SR)
    g = np.minimum(1, ceil / np.maximum(maximum_filter1d(pk, 2 * w + 1), 1e-9))
    rel = np.exp(-1 / (.12 * SR)); out = np.empty_like(g); s = 1.0
    for n in range(0, len(g), 16):
        m = g[n:n + 16].min(); s = m if m < s else m + (s - m) * rel ** 16; out[n:n + 16] = s
    return y * np.minimum(uniform_filter1d(out, w), g)
def lufs(path):
    e = subprocess.run(["ffmpeg", "-nostdin", "-hide_banner", "-i", str(path), "-af", "ebur128=peak=true", "-f", "null", "-"], capture_output=True, text=True).stderr
    tail = e[e.rindex("Summary:"):]
    return float(tail.split("I:")[1].split("LUFS")[0]), float(tail.split("Peak:")[1].split("dBFS")[0]), float(tail.split("LRA:")[1].split("LU")[0])

def finish(level=((0, 1),), fade_out=1.8, target=-15.0, gains={}):
    """level: [(seconds, gain), ...], how loud the music is over the film (the effects stay). Writes build/mix.wav and the two stems."""
    g = {"drone": .75, "pad": .95, "pluck": 1.35, "piano": 1.15, "bass": .52, "drum": .72, "effects": 1.15, **gains}
    x = {k: b.x for k, b in B.items()}
    duck = np.ones(N)
    for t in KICKS + [c["t"] for c in film["cues"] if c["type"] == "hit"]:
        i = int(t * SR); e = T(.34); n = min(len(e), N - i); duck[i:i + n] = np.minimum(duck[i:i + n], 1 - .42 * np.exp(-e[:n] * 8))
    x["pad"] = np.stack([filt(c, "highpass", 130) for c in x["pad"]]) * duck   # the low end belongs to the bass; without this the mix turns to mud
    x["bass"] = x["bass"] * (1 - (1 - duck) * .7)
    x["drone"] = np.stack([filt(c, "highpass", 55) for c in x["drone"]])
    x["pluck"] = x["pluck"] + pingpong(x["pluck"], .75 * BEAT) * .7
    music = 1.25 * sum(g[k] * x[k] for k in ("drone", "pad", "pluck", "piano", "bass", "drum"))
    music += reverb(.16 * x["pad"] + .34 * x["pluck"] + .55 * x["piano"] + .04 * x["drum"], 2.6)
    music = music + np.stack([filt(c, "highpass", 1400) for c in music])       # air
    lt, lg = zip(*level)
    music = np.stack([filt(c, "highpass", 32) for c in music]) * np.interp(np.arange(N) / SR, lt, lg)
    effects = g["effects"] * x["fx"] + .9 * reverb(x["fxwet"], 1.9, 260, 6500, 2)
    effects = np.stack([filt(c, "highpass", 26) for c in effects])
    j = int(round(DUR * SR)); i = int((DUR - fade_out) * SR); end = np.ones(N); end[i:j] = np.cos(np.linspace(0, np.pi / 2, j - i)) ** 1.2; end[j:] = 0
    write = lambda name, y: wavfile.write(BUILD / name, SR, (np.clip(y[:, :j].T, -1, 1) * 32767).astype(np.int16))
    mix = (music + effects) * end
    k = .14 / np.sqrt((mix ** 2).mean())
    for _ in range(5):
        write("mix.wav", limit(mix * k, 10 ** (-2.6 / 20))); I, P, R = lufs(BUILD / "mix.wav")
        print(f"{I:.1f} LUFS, true peak {P:.1f} dB, range {R:.1f} LU")
        if abs(I - target) < .25: break
        k *= 10 ** ((target - I) / 20)
    write("stem-music.wav", music * end * k); write("stem-effects.wav", effects * end * k)   # same gain, not limited: check.py reads the balance from these
