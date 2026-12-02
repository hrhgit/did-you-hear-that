#!/bin/sh
# cues -> sound -> picture -> checks.   ./build.sh            the film, 60 fps
#                                       ./build.sh draft      30 fps, quick, to out/draft.mp4
set -e
cd "$(dirname "$0")"
node tools/cues.mjs
python3 audio/score.py
if [ "$1" = draft ]; then node tools/render.mjs 30 out/draft.mp4 24; python3 tools/check.py out/draft.mp4; shift
else node tools/render.mjs 60 out/demo.mp4 17; python3 tools/check.py out/demo.mp4 "$@"; fi
