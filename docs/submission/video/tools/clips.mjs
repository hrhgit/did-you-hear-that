// Cuts a recording into frames for Clip(): node tools/clips.mjs <name> <file> [--from s] [--to s] [--fps 30] [--crop w:h:x:y] [--mask x:y:w:h]... [--size 1920] [--sound]
// --mask paints a black box over something private (in the pixels of the original, upright); --size is the longest side of a frame; --sound keeps its sound.
// Writes stage/clips/<name>/00001.jpg... and the entry in stage/clips/clips.js. Keep the original in data/clips/ and list it in facts.json.
import { spawnSync } from 'node:child_process';
import { existsSync, mkdirSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { basename, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { parseArgs } from 'node:util';
const s = { type: 'string' }, { values: o, positionals: [name, file] } = parseArgs({ allowPositionals: true, options: { from: s, to: s, fps: { ...s, default: '30' }, crop: s, mask: { ...s, multiple: true, default: [] }, size: { ...s, default: '1920' }, sound: { type: 'boolean' } } });
const stop = m => { console.error(m); process.exit(1); };
if (!name || !file || !/^[\w-]+$/.test(name)) stop('usage: clips.mjs <name> <file> [options]; a name is letters, digits, - and _');
const source = resolve(file); if (!existsSync(source)) stop(`no such file: ${file}`);
for (const [k, n, v] of [['from', 1, o.from], ['to', 1, o.to], ['fps', 1, o.fps], ['size', 1, o.size], ['crop', 4, o.crop], ...o.mask.map(m => ['mask', 4, m])]) if (v != null && !(v.split(':').length === n && v.split(':').every(x => /^\d+(\.\d+)?$/.test(x)))) stop(`--${k} ${v}: ${n === 1 ? 'a number' : 'four numbers with colons between'}`);
const run = (cmd, args) => { const r = spawnSync(cmd, args, { encoding: 'utf8', maxBuffer: 1 << 26 }); if (r.status) stop(r.stderr); return r.stdout; };
const streams = JSON.parse(run('ffprobe', ['-v', 'error', '-show_streams', '-of', 'json', source])).streams, v = streams.find(x => x.codec_type === 'video');
if (!v) stop('there is no picture in this file');
if (['arib-std-b67', 'smpte2084'].includes(v.color_transfer)) stop(`this is HDR video (${v.color_transfer}) and would look grey here. Record it again with HDR off (iPhone: Settings, Camera, Record Video), or export it as SDR from a video editor`);
process.chdir(fileURLToPath(new URL('../', import.meta.url)));
const dir = `stage/clips/${name}`; rmSync(dir, { recursive: true, force: true }); mkdirSync(dir, { recursive: true });
const cut = [...(o.from ? ['-ss', o.from] : []), ...(o.to ? ['-to', o.to] : [])];
const vf = [...o.mask.map(m => { const [x, y, w, h] = m.split(':'); return `drawbox=${x}:${y}:${w}:${h}:black:fill`; }), ...(o.crop ? [`crop=${o.crop}`] : []), `fps=${o.fps}`,
  `scale=w='if(gte(iw,ih),min(iw,${o.size}),-2)':h='if(gte(iw,ih),-2,min(ih,${o.size}))':flags=lanczos`, 'setsar=1'].join(',');
run('ffmpeg', ['-nostdin', '-v', 'error', '-y', ...cut, '-i', source, '-an', '-vf', vf, '-q:v', '2', '-map_metadata', '-1', `${dir}/%05d.jpg`]);
const frames = readdirSync(dir).length; if (!frames) stop('no frames: check --from and --to');
const { width, height } = JSON.parse(run('ffprobe', ['-v', 'error', '-show_streams', '-of', 'json', `${dir}/00001.jpg`])).streams[0];
if (o.sound) { if (!streams.some(x => x.codec_type === 'audio')) stop('this file has no sound'); run('ffmpeg', ['-nostdin', '-v', 'error', '-y', ...cut, '-i', source, '-vn', '-ac', '2', '-ar', '48000', '-c:a', 'pcm_s16le', '-map_metadata', '-1', '-bitexact', `${dir}/sound.wav`]); }
const list = 'stage/clips/clips.js', all = existsSync(list) ? JSON.parse(readFileSync(list, 'utf8').replace(/^window\.CLIPS = |;\s*$/g, '')) : {};
all[name] = { source: basename(source), from: +(o.from || 0), fps: +o.fps, frames, width, height, sound: !!o.sound };
writeFileSync(list, 'window.CLIPS = ' + JSON.stringify(all, null, 1) + ';\n');
console.log(`${name}: ${frames} frames, ${(frames / o.fps).toFixed(2)} s, ${width}x${height}. Second 0 of the clip is second ${o.from || 0} of ${basename(source)}.`);
