"""Finds stretches where a recording stands still: python3 tools/freezes.py data/clips/room.mp4 [min_ms]

A frame whose luma differs from the one before by less than 0.005 (signalstats YDIF) counts as unchanged.
Runs of unchanged frames at least min_ms long (default 80) are printed as (start s, length s).
The game's yard always moves a little (the beat, the candle), so in the counted room any such run is a stall.
"""
import re, subprocess, sys

path, min_ms = sys.argv[1], float(sys.argv[2]) if len(sys.argv) > 2 else 80
out = subprocess.run(["ffmpeg", "-hide_banner", "-i", path, "-vf", "signalstats,metadata=print:key=lavfi.signalstats.YDIF", "-f", "null", "-"],
                     capture_output=True, text=True).stderr
fps = float(eval(re.search(r"(\d+(?:\.\d+)?(?:/\d+)?) fps", out).group(1)))
d = [float(x) for x in re.findall(r"YDIF=([0-9.]+)", out)]
runs, i = [], 0
while i < len(d):
    if d[i] < .005:
        j = i
        while j < len(d) and d[j] < .005: j += 1
        if (j - i) / fps * 1000 >= min_ms: runs.append((round(i / fps, 2), round((j - i) / fps, 2)))
        i = j
    else: i += 1
print(f"{path}: {len(d)} frames at {fps:g} fps, {len(runs)} stills of {min_ms:g} ms or more")
for r in runs: print(*r)
