"""Checks the finished video: check.py [out/demo.mp4] [--max-seconds N] [--private WORD ...] [--allow WORD ...]

What a machine can see: the file, the sound, frozen or broken frames, sounds missing from the picture's jumps, private words in the
text that went into the film, and that every quoted passage in facts.json stands word for word in its source.
Writes build/contact-sheet.png to look at. It cannot judge the story, the look or the music: look at the sheet and at full frames,
and have a person listen. Exits 1 if something must be fixed.
"""
import argparse, getpass, json, re, socket, subprocess, sys
from pathlib import Path
import numpy as np
from scipy.io import wavfile

ap = argparse.ArgumentParser(); ap.add_argument("video", nargs="?", default="out/demo.mp4"); ap.add_argument("--max-seconds", type=float); ap.add_argument("--min-seconds", type=float)
ap.add_argument("--private", nargs="*", default=[]); ap.add_argument("--allow", nargs="*", default=[]); a = ap.parse_args()
ROOT = Path(__file__).resolve().parent.parent
video = Path(a.video) if Path(a.video).is_absolute() or Path(a.video).exists() else ROOT / a.video
film = json.load(open(ROOT / "build/cues.json")); DUR = film["dur"]
FW, FH = film.get("width", 1920), film.get("height", 1080); TOP, END = film.get("band", [900, 1080]); clips = film.get("clips", [])
LIMIT = a.max_seconds or film.get("max", 180); LEAST = film.get("min", 0) if a.min_seconds is None else a.min_seconds
bad, warn, good = [], [], []
def need(ok, yes, no): (good if ok else bad).append(yes if ok else no)
def run(*c, text=True): return subprocess.run(c, capture_output=True, text=text)

# ---- the file
info = json.loads(run("ffprobe", "-v", "error", "-show_format", "-show_streams", "-of", "json", str(video)).stdout)
v = next(s for s in info["streams"] if s["codec_type"] == "video"); au = [s for s in info["streams"] if s["codec_type"] == "audio"]
seconds, (n, d) = float(info["format"]["duration"]), map(int, v["r_frame_rate"].split("/")); fps = n / d
need(v["codec_name"] == "h264" and v["pix_fmt"] == "yuv420p" and (v["width"], v["height"]) == (FW, FH), f"H.264 yuv420p {FW}x{FH}", f"picture is {v['codec_name']} {v['pix_fmt']} {v['width']}x{v['height']}, the film is {FW}x{FH}")
need(bool(au) and au[0]["codec_name"] == "aac" and au[0]["channels"] == 2, "AAC stereo", "no stereo AAC sound")
need(abs(seconds - DUR) < .15, f"{seconds:.1f} s at {fps:g} fps, as the film says", f"{seconds:.2f} s, but the film is {DUR:.2f} s")
need(seconds <= LIMIT - 2, f"under the limit of {LIMIT:g} s", f"{seconds:.1f} s leaves less than 2 s under the limit of {LIMIT:g} s"); need(seconds >= LEAST, f"over the minimum of {LEAST:g} s" if LEAST else "no minimum length", f"{seconds:.1f} s is under the minimum of {LEAST:g} s")
head = video.read_bytes()[:4_000_000]; need(0 < head.find(b"moov") < (head.find(b"mdat") if b"mdat" in head else 1 << 40), "starts without a full download", "moov is not at the front (+faststart)")

# ---- the sound
e = run("ffmpeg", "-nostdin", "-hide_banner", "-i", str(video), "-af", "ebur128=peak=true", "-vn", "-f", "null", "-").stderr; e = e[e.rindex("Summary:"):]
I, P, R = (float(e.split(k)[1].split(u)[0]) for k, u in (("I:", "LUFS"), ("Peak:", "dBFS"), ("LRA:", "LU")))
need(-16.5 <= I <= -13.5, f"{I:.1f} LUFS, range {R:.1f} LU", f"loudness {I:.1f} LUFS; should be about -15"); need(P <= -.5, f"true peak {P:.1f} dB", f"true peak {P:.1f} dB")
pcm = np.frombuffer(run("ffmpeg", "-nostdin", "-v", "error", "-i", str(video), "-vn", "-f", "f32le", "-ac", "2", "-ar", "48000", "-", text=False).stdout, np.float32).reshape(-1, 2)
wav = wavfile.read(ROOT / "build/mix.wav")[1].astype(np.float32) / 32768
m1, m2 = pcm.mean(1), wav.mean(1); k = min(len(m1), len(m2), 48000 * 30); from scipy.signal import correlate
lag = int(correlate(m1[:k], m2[:k], "full", "fft").argmax()) - (k - 1); need(abs(lag) < 480, f"sound sits {lag / 48:.1f} ms from build/mix.wav", f"sound is {lag / 48:.0f} ms off")
win = 4800; rms = np.sqrt((pcm[:len(pcm) // win * win].reshape(-1, win, 2) ** 2).mean((1, 2))); quiet = rms < 10 ** (-52 / 20); run_, worst, wi = 0, 0, 0
for i, q in enumerate(quiet[:int((DUR - 1) * 10)]):
    run_ = run_ + 1 if q else 0
    if run_ > worst: worst, wi = run_, i
need(worst <= 10, "no silence over 1 s", f"silent for {worst / 10:.1f} s around {wi / 10 - worst / 10:.1f} s")
mus, eff = (wavfile.read(ROOT / f"build/stem-{s}.wav")[1].astype(np.float32).mean(1) / 32768 for s in ("music", "effects"))
from scipy.signal import butter, sosfilt
hp = lambda x: sosfilt(butter(2, 700, "highpass", fs=48000, output="sos"), x); mh, eh, by = hp(mus), hp(eff), {}
starts = sorted({c["t"] for c in film["cues"]})
for c in film["cues"]:            # the loudest tenth of a second of the sound, up to the next one
    i = int(c["t"] * 48000); later = [t for t in starts if t > c["t"] + .1]; j = min(i + 57600, int(later[0] * 48000) if later else len(mh), len(mh)); W_ = 4800
    r = [20 * np.log10((np.abs(eh[k:k + W_]).max() + 1e-6) / (np.sqrt((mh[k:k + W_] ** 2).mean()) + 1e-6)) for k in range(i, max(i + 1, j - W_ // 2), W_) if k + W_ <= len(mh)]
    if r: by.setdefault(c["type"], []).append(max(r))
soft = {t: float(np.median(x)) for t, x in by.items() if np.median(x) < 3}
if soft: warn.append("sounds the music may cover (peak above music, dB): " + ", ".join(f"{t} {x:.0f}" for t, x in soft.items()))
B = {}; spec = np.abs(np.fft.rfft(wav.mean(1))) ** 2; fr = np.fft.rfftfreq(len(wav), 1 / 48000)
for name, lo, hi in (("low", 30, 250), ("mid", 250, 2000), ("high", 2000, 12000)): B[name] = 10 * np.log10(spec[(fr >= lo) & (fr < hi)].sum() / spec.sum() + 1e-12)
good.append("balance: " + ", ".join(f"{k} {x:.0f} dB" for k, x in B.items()))
if B["low"] > -1: warn.append("the mix is nearly all bass")
if B["high"] < -26: warn.append("the mix has almost no highs")

# ---- the picture, every frame, small
k = 320 / max(FW, FH); W, H = (max(10, round(x * k / 10) * 10) for x in (FW, FH)); p = subprocess.Popen(["ffmpeg", "-nostdin", "-v", "error", "-i", str(video), "-an", "-vf", f"scale={W}:{H}:flags=area,format=gray", "-f", "rawvideo", "-"], stdout=subprocess.PIPE)
F = np.frombuffer(p.communicate()[0], np.uint8).reshape(-1, H, W); body = F.astype(np.int16); body[:, int(TOP / FH * H):int(np.ceil(END / FH * H))] = 0   # without the captions
filmed = lambda t: any(u["a"] < t < u["b"] for u in clips)
need(abs(len(F) - round(DUR * fps)) <= 1, f"{len(F)} frames", f"{len(F)} frames instead of {round(DUR * fps)}")
def blocks(x): return np.abs(x).reshape(len(x), H // 10, 10, W // 10, 10).mean((2, 4)).max((1, 2))            # the block that changed most
step = np.concatenate([blocks(body[i + 1:i + 301] - body[i:i + 300][:len(body[i + 1:i + 301])]) for i in range(0, len(body) - 1, 300)])
start = 0; stills = []
for i in range(len(step) + 1):
    if i == len(step) or step[i] > .6:
        if i - start > 2.5 * fps: stills.append((start / fps, i / fps))
        start = i + 1
for x, y in stills: warn.append(f"nothing above the captions moves from {x:.1f} to {y:.1f} s")
if not stills: good.append("nothing above the captions stands still for more than 2.5 s")
whole = np.concatenate([np.abs(body[i + 1:i + 301] - body[i:i + 300][:len(body[i + 1:i + 301])]).mean((1, 2)) for i in range(0, len(body) - 1, 300)])
flash = [i for i in range(1, len(body) - 1) if whole[i - 1] > 4 and whole[i] > 4 and np.abs(body[i + 1] - body[i - 1]).mean() < .35 * min(whole[i - 1], whole[i])]
(warn.append("in the footage, a frame unlike both its neighbours at " + ", ".join(f"{i / fps:.2f} s" for i in flash[:8] if filmed(i / fps))) if any(filmed(i / fps) for i in flash) else None); flash = [i for i in flash if not filmed(i / fps)]
need(not flash, "no single broken frame", "a frame unlike both its neighbours at " + ", ".join(f"{i / fps:.2f} s" for i in flash[:8]))
dark = [i for i in range(int(.6 * fps), len(F) - int(1.2 * fps)) if F[i].std() < 1]
if dark: warn.append(f"empty picture at {dark[0] / fps:.1f} s ({len(dark) / fps:.1f} s in all)")
jump = [i for i in range(len(whole)) if whole[i] > 9 and not filmed((i + .5) / fps)]; times = np.array([c["t"] for c in film["cues"]] or [-99])
mute = [(i + 1) / fps for i in jump if not (((i + 1) / fps - times > -.3) & ((i + 1) / fps - times < 1)).any()]   # a wipe may jump a while after its sound began
mute = [t for j, t in enumerate(mute) if not j or t - mute[j - 1] > .5]
if mute: warn.append("the picture jumps without a sound at " + ", ".join(f"{t:.1f}" for t in mute[:12]) + " s")
gaps = np.diff(np.concatenate([[0], times, [DUR]])); g = int(gaps.argmax())
if gaps[g] > 5: warn.append(f"no effect for {gaps[g]:.1f} s from {np.concatenate([[0], times])[g]:.1f} s")

# ---- words that must not be in it
def git(k): return run("git", "config", "--global", k).stdout.strip()
words = {w for w in [getpass.getuser(), str(Path.home()), socket.gethostname().split(".")[0], git("user.name"), git("user.email"), *a.private] if len(w) > 3} - set(a.allow)
texts = {f: f.read_text(errors="replace") for d in ("stage", "data") for f in (ROOT / d).rglob("*") if f.suffix in (".js", ".json", ".html", ".css", ".txt", ".jsonl", ".md", ".py") and f.name != "engine.js"}
texts[Path("video metadata")] = json.dumps(info["format"].get("tags", {})) + json.dumps([s.get("tags", {}) for s in info["streams"]])
hits = [(f, w) for f, t in texts.items() for w in words if re.search(r"(?<![a-z0-9])" + re.escape(w) + r"(?![a-z0-9])", t, re.I)]
hits += [(f, m[0]) for f, t in texts.items() for m in [re.search(r"(/Users/|/home/|C:\\Users\\)(?!you\b|user\b|me\b)\w+|[\w.+-]+@(?!example\.)[\w-]+\.\w{2,}|sk-[\w-]{16,}|ghp_\w{20,}|AKIA\w{16}", t)] if m and m[0] not in a.allow]
need(not hits, "no private words in the text of the film", "private words: " + "; ".join(f"{w!r} in {f.relative_to(ROOT) if f.is_absolute() else f}" for f, w in hits[:8]))

# ---- what is quoted is in its source
facts = json.load(open(ROOT / "facts.json")) if (ROOT / "facts.json").exists() else None
if facts is None: bad.append("facts.json is missing: list what the film quotes and where each number comes from")
else:
    norm = lambda s: re.sub(r"\s+", " ", s); onscreen = norm(" ".join(t for f, t in texts.items() if f.is_absolute() and f.parts[-2] == "stage"))
    def literal(s): return norm(json.dumps(s, ensure_ascii=False)[1:-1])
    checked = 0
    entries = {x.get("source") for x in facts if x["kind"] == "clip"}
    for s in {u["source"] for u in clips}: need(any(e and Path(e).name == s for e in entries), f"footage {s} is in facts.json", f"footage {s} has no entry of kind clip in facts.json: what it is, who recorded it, what was cut or masked")
    for x in facts:
        if x["kind"] == "clip":
            need((ROOT / x["source"]).exists(), "", f"source not found: {x['source']}")
            if x.get("label"): need(norm(x["label"]) in onscreen, f"labelled on screen: {x['label'][:60]!r}", f"not on screen: {x['label'][:60]!r}")
            continue
        if x["kind"] not in ("quote", "number"):
            need(bool(x.get("label")) and norm(x["label"]) in onscreen, f"labelled on screen: {x['label'][:60]!r}" if x.get("label") else "", f"{x['kind']} without its words on screen: {(x.get('label') or x['text'])[:60]!r}")
            continue
        src = (ROOT / x["source"]).resolve()
        if not src.exists(): bad.append(f"source not found: {x['source']}"); continue
        t = norm(src.read_text(errors="replace"))
        for part in filter(None, (s.strip() for s in x["text"].split("…"))):
            checked += 1
            if norm(part) not in t and literal(part) not in t: bad.append(f"not in {x['source']}: {part[:70]!r}")
            if norm(part) not in onscreen and literal(part) not in onscreen: warn.append(f"in facts.json but not in the film: {part[:70]!r}")
    need(True, f"{checked} quoted passages and numbers are in their sources", "")

# ---- something to look at
cols, every = 8, max(1.0, DUR / 64); rows = int(np.ceil(DUR / every / cols))
run("ffmpeg", "-nostdin", "-v", "error", "-y", "-ss", str(every / 2), "-i", str(video), "-vf", f"fps=1/{every},scale=480:480:force_original_aspect_ratio=decrease,tile={cols}x{rows}:padding=8:color=0x888888", "-frames:v", "1", str(ROOT / "build/contact-sheet.png"))
if clips: warn.append("footage cannot be searched for private things: look at every second of it")
for x in filter(None, good): print("ok   ", x)
for x in warn: print("look ", x)
for x in bad: print("ERROR", x)
print(f"\n{video.name}: {video.stat().st_size / 1e6:.1f} MB. Now look at build/contact-sheet.png, then at full frames, and have someone listen.")
sys.exit(bool(bad))
