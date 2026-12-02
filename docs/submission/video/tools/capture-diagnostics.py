"""Compare game frame intervals, Chrome capture and encoded pictures on their actual timestamps.

Run from any directory:
  python3 tools/capture-diagnostics.py data/diagnosis/timing.json data/diagnosis/clips
  python3 tools/capture-diagnostics.py data/retake/timing.json data/retake/clips
Use "-" for the timing file to inspect an older recording that has no browser trace.
"""
import json
import re
import subprocess
import sys
from pathlib import Path
from statistics import median


def picture_holds(path):
    result = subprocess.run(
        ["ffmpeg", "-hide_banner", "-threads", "2", "-filter_threads", "2",
         "-i", str(path), "-vf", "signalstats,metadata=print:key=lavfi.signalstats.YDIF",
         "-f", "null", "-"], capture_output=True, text=True, check=True,
    )
    pairs = re.findall(r"pts_time:([\d.]+)\s*\n[^\n]*YDIF=([\d.]+)", result.stderr)
    frames = [(float(at), float(diff)) for at, diff in pairs]
    if not frames:
        raise ValueError(f"No decoded frames: {path}")
    duration = float(subprocess.check_output([
        "ffprobe", "-v", "error", "-show_entries", "format=duration",
        "-of", "default=nw=1:nk=1", str(path),
    ], text=True))
    # YDIF measures the difference to the preceding frame. A PTS gap also holds the preceding
    # picture, even if the frame that eventually ends the gap looks entirely different.
    points = [at for at, _ in frames] + [duration]
    changed = [0] + [i for i, (_, diff) in enumerate(frames) if i and diff >= .005] + [len(frames)]
    holds = [
        [points[i], points[j]] for i, j in zip(changed, changed[1:])
        if points[j] - points[i] >= .080
    ]
    gaps = [[a, b] for a, b in zip(points, points[1:]) if b - a >= .080]
    return holds, gaps


def stage_evidence(timing, name, holds):
    segment = next(s for s in timing["segments"] if s["name"] == name)
    start, end = segment["start"] * 1000, segment["end"] * 1000
    origin = timing["page"]["timeOrigin"]
    page_frames = [origin + t for t in timing["page"]["frames"]]
    captured = [f for f in timing.get("frames", []) if start <= f["at"] * 1000 < end]
    capture_times = [f["at"] * 1000 for f in captured]
    gaps = [[a, b] for a, b in zip(capture_times, capture_times[1:]) if b - a >= 80]
    actions = timing["actions"]
    screenshots = [a for a in actions if a["kind"] == "Page.captureScreenshot"
                   and start <= a["at"] < end]
    tasks = [(origin+t, origin+t+d, label) for t, d, label in timing["page"]["tasks"]
             if start <= origin+t < end]
    raf = [(a, b) for a, b in zip(page_frames, page_frames[1:]) if start <= a < end]
    paints = [origin + t for t in timing["page"].get("canvasPaints", [])]
    journal = [a["parseMs"] for a in actions if a["kind"] == "journal" and start <= a["at"] < end]
    write = [f["writeMs"] for f in captured if "writeMs" in f]
    ack = [f["ack"] - f["received"] for f in captured if "ack" in f]

    def related(a, b):
        return {
            "screenshotMs": [s["end"] - s["at"] for s in screenshots if s["at"] < b and s["end"] > a],
            "rAFGapMs": round(max((d-c for c, d in raf if c < b and d > a), default=0), 2),
            "canvasPaints": sum(a < t < b for t in paints),
            "longTasksMs": [round(d-c, 2) for c, d, _ in tasks if c < b and d > a],
            "otherCalls": [s["kind"] for s in actions if s.get("end") and s["kind"] != "Page.captureScreenshot"
                           and s["at"] < b and s["end"] > a],
        }

    def annotated(ranges):
        return [
            {"atSeconds": round((a-start)/1000, 3), "durationMs": round(b-a, 2), **related(a, b)}
            for a, b in ranges
        ]

    def calls(prefix):
        return [a["end"]-a["at"] for a in actions
                if a["kind"].startswith(prefix) and start <= a["at"] < end]

    return {
        "captureFrames": len(captured),
        "screenshotMs": [a["end"] - a["at"] for a in screenshots],
        "evaluateMs": calls("Runtime.evaluate"),
        "inputCallsMaxMs": max(calls("Input.dispatch"), default=0),
        "journalParseMaxMs": round(max(journal, default=0), 3),
        "writeMedianMaxMs": [round(median(write), 3), round(max(write), 3)] if write else None,
        "receiveToAckMaxMs": max(ack, default=0),
        "rAFMaxMs": round(max((b-a for a, b in raf), default=0), 2),
        "rAFGapsOver50Ms": annotated([(a,b) for a,b in raf if b-a>50]),
        "longTasks": [{"atSeconds": round((a-start)/1000, 3), "durationMs": round(b-a, 2), "name": label}
                      for a, b, label in tasks],
        "captureGapsAtLeast80Ms": annotated(gaps),
        "encodedHoldEvidence": annotated([(start+a*1000, start+b*1000) for a,b in holds]),
    }


if __name__ == "__main__":
    timing_path, clip_dir = sys.argv[1:]
    timing = json.loads(Path(timing_path).read_text()) if timing_path != "-" else None
    report = {}
    for name in ["front-door", "roll-call", "room"]:
        holds, gaps = picture_holds(Path(clip_dir) / (name + ".mp4"))
        report[name] = {
            "displayHoldsAtLeast80Ms": [[round(a, 3), round(b-a, 3)] for a, b in holds],
            "filePtsGapsAtLeast80Ms": [[round(a, 3), round(b-a, 3)] for a, b in gaps],
            **(stage_evidence(timing, name, holds) if timing else {}),
        }
    print(json.dumps(report, indent=2))
