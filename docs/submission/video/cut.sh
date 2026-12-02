#!/bin/sh
# Cuts the recordings into frames for the stage. The room's four stretches come from stage/data.js (data/build.py).
set -e
cd "$(dirname "$0")"
python3 data/build.py >/dev/null
node tools/clips.mjs door data/clips/front-door.mp4 | tail -1
node tools/clips.mjs rollcall data/clips/roll-call.mp4 | tail -1
node tools/clips.mjs result data/clips/result.mp4 | tail -1
for name in open quieter bite silent; do
  a=$(node -e "global.window={};require('./stage/data.js');console.log(window.DATA.segments['$name'])")
  node tools/clips.mjs $name data/clips/room.mp4 --from=$a --to=$(python3 -c "print(round($a+10.2,2))") | tail -1
done
