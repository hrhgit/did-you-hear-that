"""Records a real command with timestamps, so that the film can replay what it printed.

Usage: record_run.py <out.json> -- <command> [args...]        (stdin is closed; stdout and stderr are merged)
Writes {"command", "seconds", "exit", "lines": [[elapsed, text], ...]}. The text is kept as printed; check.py looks for private strings.
"""
import json, subprocess, sys, time
out, sep, cmd = sys.argv[1], sys.argv[2], sys.argv[3:]
assert sep == "--" and cmd, __doc__
t0 = time.monotonic()
p = subprocess.Popen(cmd, stdin=subprocess.DEVNULL, stdout=subprocess.PIPE, stderr=subprocess.STDOUT, text=True, bufsize=1, errors="replace")
lines = [[round(time.monotonic() - t0, 3), l.rstrip("\n")] for l in p.stdout]
p.wait()
json.dump({"command": cmd, "seconds": round(time.monotonic() - t0, 3), "exit": p.returncode, "lines": lines}, open(out, "w"), ensure_ascii=False, indent=1)
print(out, len(lines), "lines", f"exit {p.returncode}")
