"""Turns what the project really recorded into stage/data.js. Nothing is typed in by hand here: every value is read from a file."""
import json
import re
from pathlib import Path

HERE = Path(__file__).resolve().parent
ROOT = HERE.parents[3]                                         # the repository

visit = json.load(open(HERE / "visit-summary.json"))           # one real visit, played by the simulated listener
listener = json.load(open(HERE / "listener.json"))

# Every counted turn: [seconds from the start of counting, creature, side, level, outcome, answer delay]
rounds = [[r["seconds"], r["creature"], r["side"], r["levelDb"], r["outcome"], r["responseTimeMs"]]
          for r in visit["rounds"]]
creatures = [{"name": r["creature"], "hz": r["frequencyHz"],
              "left": r["left"]["thresholdDb"], "right": r["right"]["thresholdDb"],
              "leftRange": [r["left"]["lowDb"], r["left"]["highDb"]],
              "rightRange": [r["right"]["lowDb"], r["right"]["highDb"]]} for r in visit["results"]]
truth = {t["creature"]: {"left": t["left"], "right": t["right"]} for t in listener["thresholds"]}


# Which stretches of the room the film shows, picked from the log so a new recording needs no hand edits.
# Each is 4 bars at 100 BPM (9.6 s) and starts on one of the game's beats: sounds start on the off-beat.
BAR, BEAT = 9.6, 0.6
sounds = [r for r in visit["rounds"] if not r["silent"]]
phase = sorted(round(r["seconds"] % BEAT, 2) for r in sounds)[len(sounds) // 2]
beat0 = (phase + BEAT / 2) % BEAT
end = max(r["seconds"] for r in visit["rounds"])
starts = [beat0 + k * BEAT for k in range(int((end - BAR) / BEAT) + 1)]
def inside(a, b=None):
    b = a + BAR - 1.8 if b is None else b
    return [r for r in visit["rounds"] if a + .2 <= r["seconds"] <= b]
def score(a, kind):
    rs = inside(a); c = sum(r["outcome"] == "caught" for r in rs); m = sum(r["outcome"] == "missed" for r in rs)
    s = sum(r["silent"] for r in rs)
    if kind == "open": return c * 2 - m * 3 + (5 if rs and rs[0]["outcome"] == "caught" else 0) - a / 20
    if kind == "quieter": return c * 2 + max([r["combo"] for r in rs] or [0]) - m * 2
    if kind == "bite": return m * 3 + min([100] + [r["flame"] for r in rs]) * -.05
    if kind == "silent": return s * 3 + c - m * 2
segments, taken = {}, []
for kind in ("bite", "silent", "quieter", "open"):
    ok = [a for a in starts if all(abs(a - b) >= BAR for b in taken)]
    a = max(ok, key=lambda a: score(a, kind)); taken.append(a); segments[kind] = round(a, 2)
first = next(r for r in inside(segments["open"], segments["open"] + BAR) if not r["silent"])
# The thread: the side whose ladder has the most turns, ends found, and has at least one miss
ladders = {}
for r in sounds: ladders.setdefault((r["creature"], r["side"]), []).append(r)
found = {(k["creature"], s) for k in visit["results"] for s in ("left", "right") if k[s]["state"] == "found"}
thread = max((k for k in ladders if k in found and any(r["outcome"] == "missed" for r in ladders[k])), key=lambda k: len(ladders[k]))

# What .kiro holds, counted from the repository
kiro = ROOT / ".kiro"
built = {
    "specs": sum(1 for p in (kiro / "specs").iterdir() if p.is_dir()),
    "steering": len(list((kiro / "steering").glob("*.md"))),
    "hooks": sum(len(json.load(open(p))["hooks"]) for p in (kiro / "hooks").glob("*.json")),
    "properties": len(list((ROOT / "tests/properties").rglob("*.property.test.ts"))),
}

# The spec experiment: wrong and unflagged ears over the population of 3000 listeners
text = (ROOT / "docs/experiments/spec-vs-no-spec.md").read_text()
def wrong(name):
    row = re.search(rf"^\| {name} \| [\d.]+ percent \| [\d.]+ percent \| ([\d.]+) percent \|", text, re.M)
    return float(row.group(1))
population = int(re.search(r"population of (\d+) listeners", text).group(1))
experiment = {"listeners": population,
              "spec": wrong("Spec version"), "noSpec": wrong("No-spec version"), "bare": wrong("Bare-prompt version")}

# How far each found side lands from the simulated listener's set threshold
errors = [abs(k[s] - truth[k["name"]][s]) for k in creatures for s in ("left", "right") if k[s] is not None]
accuracy = {"sides": len(errors), "within5": sum(e <= 5 for e in errors), "worst": round(max(errors), 1) if errors else None}
out = {"accuracy": accuracy, "segments": segments, "firstSide": first["side"], "thread": {"creature": thread[0], "side": thread[1], "hz": ladders[thread][0]["frequencyHz"]}, "rounds": rounds, "creatures": creatures, "truth": truth, "built": built, "experiment": experiment,
       "falseAlarms": visit["falseAlarms"], "silentPresses": sum(1 for r in visit["rounds"] if r["silent"] and r["answer"]), "silent": sum(1 for r in visit["rounds"] if r["silent"])}
(HERE.parent / "stage/data.js").write_text("window.DATA = " + json.dumps(out, ensure_ascii=False, indent=1) + ";\n")
print(json.dumps({k: out[k] for k in ("accuracy", "segments", "firstSide", "thread", "built", "falseAlarms", "silent")}))
