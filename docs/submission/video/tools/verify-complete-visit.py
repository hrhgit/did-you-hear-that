"""Cross-check one staged window recording against its visit log and result PNGs."""
import hashlib
import json
import subprocess
import sys
from collections import Counter
from concurrent.futures import ThreadPoolExecutor
from datetime import datetime
from pathlib import Path

from PIL import Image

root = Path(__file__).resolve().parents[1]
data = root / "data"
take = Path(sys.argv[1]) if len(sys.argv) > 1 else data / "window"


def read(path):
    return json.loads(path.read_text())


def timestamp(text):
    return datetime.fromisoformat(text).timestamp()


def sha(path):
    with path.open("rb") as file:
        return hashlib.file_digest(file, "sha256").hexdigest()


def check_journal(summary):
    files = sorted((take / "visit").glob("*.json"))
    original = root.parents[2] / "logs/visits/live" / summary["visit"]
    assert (take / "listener.json").read_bytes() == (data / "listener.json").read_bytes()
    assert len(files) == summary["journalFiles"]
    assert [f.name for f in files] == sorted(f.name for f in original.glob("*.json"))
    assert all(f.read_bytes() == (original / f.name).read_bytes() for f in files)
    log = {e["sequence"]: e for e in map(read, files)}
    assert {entry["visit"] for entry in log.values()} == {summary["visit"]}
    assert not any(e["kind"] in ("error", "unhandledRejection") for e in log.values())
    presented = {n for n, e in log.items() if e["kind"] == "presented"
                 and not (e["detail"].get("practice") or e["detail"].get("reminder"))}
    scored = {n for n, e in log.items() if e["kind"] == "trialScored"}
    assert len(summary["rounds"]) == summary["presentedCount"] == len(presented)
    assert len(scored) == summary["scoredCount"]
    assert {r["journalSequence"] for r in summary["rounds"]} == presented
    assert {r["scoredJournalSequence"] for r in summary["rounds"] if r["scoredJournalSequence"]} == scored
    for row in summary["rounds"]:
        if row["scoredJournalSequence"]:
            trial = log[row["scoredJournalSequence"]]["detail"]["trial"]
            assert (row["outcome"], row["side"], row["levelDb"]) == (
                trial["outcome"], trial["ear"], trial["playedLevelDb"],
            )
    assert sum(e["kind"] == "practiceSoundScored" and e["detail"]["trial"]["outcome"] == "caught"
               for e in log.values()) == 5
    assert summary["roomTimeLimitMs"] == 180000
    return log


def check_timing(log, summary, timing, stills):
    segments = timing["segments"]
    assert [s["name"] for s in segments] == ["front-door", "roll-call", "room", "result"]
    assert all(a["end"] == b["start"] for a, b in zip(segments, segments[1:]))
    counting, result = log[stills["countingSequence"]], log[stills["resultSequence"]]
    assert log[1]["kind"] == "started" and counting["kind"] == "countingStarted"
    assert result["detail"]["stage"] == "result" and stills["visit"] == summary["visit"]
    assert stills["visitSeed"] == summary["visitSeed"] == result["detail"]["visitSeed"]
    assert segments[0]["start"] < timestamp(log[1]["at"]) < segments[0]["end"]
    assert segments[2]["start"] == timestamp(counting["at"]) and summary["video"]["countingStartSeconds"] == 0
    assert segments[3]["start"] == timestamp(result["at"])
    assert stills["still"]["timeOrigin"] == stills["limits"]["timeOrigin"] == timing["page"]["timeOrigin"]
    assert stills["still"]["viewport"] == [1280, 720, 3] and stills["still"]["scrollTop"] == 0
    assert stills["limits"]["scrollTop"] > 0
    shots = [a for a in timing["actions"] if a["kind"] == "shot"]
    assert [a["name"] for a in shots] == ["result", "result-limits"]
    assert segments[-1]["end"] <= timing["source"]["stopped"] <= shots[0]["at"]/1000 < shots[1]["at"]/1000
    action_times = {a["kind"]: a["at"] for a in timing["actions"]}
    holds = {
        "resultHoldMs": action_times["limits-scroll-start"] - action_times["result-visible"],
        "scrollMs": action_times["limits-scroll-end"] - action_times["limits-scroll-start"],
        "limitsHoldMs": round(segments[-1]["end"] * 1000 - action_times["limits-scroll-end"]),
    }
    assert holds["resultHoldMs"] >= 3990 and holds["scrollMs"] >= 840 and holds["limitsHoldMs"] >= 2990
    return {
        **holds, "countingSequence": counting["sequence"], "resultSequence": result["sequence"],
        "roomVideoStartsAt": counting["at"], "resultAt": result["at"],
        "pageTimeOrigin": stills["still"]["timeOrigin"], "stillTimes": shots,
        "recordingStopped": timing["source"]["stopped"],
    }


def check_chart(summary, stills, listener):
    points = {(p["room"], p["side"]): p for p in stills["still"]["points"]}
    axis = sorted(stills["still"]["ticks"], key=lambda t: t["y"])
    assert len(points) == 10 and len(axis) >= 2
    top, bottom = axis[0], axis[-1]
    scale = (bottom["db"] - top["db"]) / (bottom["y"] - top["y"])
    for name in ("result", "result-limits"):
        with Image.open(take / "stills" / (name + ".png")) as img:
            assert img.size == (3840, 2160)
    with Image.open(take / "stills/result.png") as img:
        image = img.convert("RGB")
    rows = []
    for band, row in zip(listener["thresholds"], summary["results"], strict=True):
        assert band["creature"] == row["creature"]
        for side in ("left", "right"):
            ear, point = row[side], points[band["id"], side]
            assert point["mark"] == ear["state"]
            x, y = (round(c * 3) for c in point["centre"])
            level = top["db"] + (point["centre"][1] - top["y"]) * scale
            r, g, b = image.getpixel((x, y))
            if ear["state"] == "found":
                assert abs(ear["thresholdDb"] - level) < 0.03, (ear, level)
                color_matches = (r > 170 and r - b > 35) if side == "left" else (b > 170 and b - r > 10)
                assert color_matches, (point, (r, g, b))
            rows.append({
                "creature": band["creature"], "side": side, "loggedDb": ear["thresholdDb"],
                "mark": point["mark"], "pixel": [x, y], "pixelRGB": [r, g, b],
                "axisDb": round(level, 2) if ear["state"] in ("found", "betterThanFloor") else None,
            })
    return rows


def check_clip(segment, frames):
    name = segment["name"]
    path = take / "clips" / (name + ".mp4")
    detector = subprocess.check_output(["python3", str(root / "tools/freezes.py"), str(path)], text=True)
    print(detector, end="", flush=True)
    info = json.loads(subprocess.check_output([
        "ffprobe", "-v", "error", "-show_entries",
        "stream=width,height,avg_frame_rate,duration,codec_type", "-of", "json", str(path),
    ], text=True))
    assert len(info["streams"]) == 1
    stream = info["streams"][0]
    assert (stream["width"], stream["height"], stream["avg_frame_rate"], stream["codec_type"]) == (
        1920, 1080, "60/1", "video",
    )
    assert abs(float(stream["duration"]) - (segment["end"] - segment["start"])) < .04
    pts = [row["at"] for row in frames if segment["start"] <= row["at"] < segment["end"]]
    gaps = [(round(a-segment["start"], 3), round((b-a)*1000, 2))
            for a, b in zip(pts, pts[1:]) if b-a >= .08]
    return {"name": name, "stream": stream, "freezes": detector.splitlines()[1:],
            "captureGapsAtLeast80Ms": gaps, "sha256": sha(path)}


summary = read(take / "visit-summary.json")
alarm = read(take / "false-alarm-check.json")
assert alarm["visit"] == summary["visit"] and len(alarm["ears"]) == 10 and not alarm["flagged"]
assert not any({"falseAlarmRate", "visitFalseAlarmRate"} & set(ear["reasons"]) for ear in alarm["ears"])
assert alarm["rate"] <= alarm["limit"] and alarm["falseAlarms"] == summary["falseAlarms"]
timing = read(take / "timing.json")
stills = read(take / "result-stills.json")
log = check_journal(summary)
alignment = check_timing(log, summary, timing, stills)
chart = check_chart(summary, stills, read(data / "listener.json"))
with ThreadPoolExecutor(max_workers=4) as pool:
    clips = list(pool.map(lambda segment: check_clip(segment, timing["frames"]), timing["segments"]))
assert not clips[2]["freezes"] and not clips[2]["captureGapsAtLeast80Ms"]
outcomes = dict(Counter(r["outcome"] for r in summary["rounds"]))
report = {
    "visit": summary["visit"], "journalFiles": len(log), **alignment,
    "rounds": len(summary["rounds"]), "outcomes": outcomes, "clips": clips, "chart": chart,
    "stills": {name: sha(take / "stills" / (name + ".png")) for name in ("result", "result-limits")},
}
(take / "verification.json").write_text(json.dumps(report, indent=2) + "\n")
print(summary["visit"], len(log), outcomes)
for row in chart:
    print(row["creature"], row["side"], row["loggedDb"], row["axisDb"], row["mark"])
