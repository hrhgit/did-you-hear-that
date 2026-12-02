// Renders the film: node tools/render.mjs [fps=60] [out=out/demo.mp4] [crf=17]      env: WORKERS=6 FRAMES=<dir for the frames>
// Each frame is seek(t) on the page, taken by several headless pages in parallel, then joined with build/mix.wav.
import { launch } from './chrome.mjs';
import { spawnSync } from 'node:child_process';
import { existsSync, mkdirSync, readFileSync, statSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { basename, dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
const fps = +(process.argv[2] || 60), out = resolve(process.argv[3] || fileURLToPath(new URL('../out/demo.mp4', import.meta.url))), crf = process.argv[4] || '17';
const wav = fileURLToPath(new URL('../build/mix.wav', import.meta.url));
if (!existsSync(wav)) { console.error('build/mix.wav is missing: run audio/score.py first. The film always has sound.'); process.exit(1); }
const root = fileURLToPath(new URL('../', import.meta.url));
const tune = readFileSync(join(root, 'stage/clips/clips.js'), 'utf8').includes('frames') ? [] : ['-tune', 'animation'];   // footage has grain; drawings do not
const dir = process.env.FRAMES || join(tmpdir(), 'film-frames-' + basename(dirname(root)) + '-' + basename(root)); mkdirSync(dir, { recursive: true }); mkdirSync(dirname(out), { recursive: true });
const t0 = Date.now(), took = () => ((Date.now() - t0) / 1000).toFixed(0) + 's';
const browsers = await Promise.all(Array.from({ length: +(process.env.WORKERS || 6) }, launch));
const pages = await Promise.all(browsers.map(b => b.stage()));
const dur = await pages[0].eval('DUR'), total = Math.round(dur * fps), name = i => join(dir, `${fps}-${String(i).padStart(5, '0')}.jpg`);
let next = 0, done = 0;
await Promise.all(pages.map(async p => {
  for (let a; (a = next) < total;) {
    next += 60;
    for (let i = a; i < Math.min(total, a + 60); i++) {
      await p.eval(t => drawn(t), i / fps);
      await p.shot(name(i), { quality: 96 });
      if (++done % 600 === 0) console.log(`${done}/${total} ${took()}`);
    }
  }
}));
const errors = new Set(pages.flatMap(p => p.errors));
await Promise.all(browsers.map(b => b.close()));
if (errors.size) { console.error([...errors].join('\n')); process.exit(1); }
const r = spawnSync('ffmpeg', ['-nostdin', '-v', 'error', '-y', '-framerate', String(fps), '-i', join(dir, `${fps}-%05d.jpg`), '-i', wav,
  '-vf', 'scale=in_range=pc:out_range=tv:in_color_matrix=bt601:out_color_matrix=bt709:flags=bicubic+accurate_rnd+full_chroma_int+full_chroma_inp,format=yuv420p', '-c:v', 'libx264', '-profile:v', 'high', '-preset', 'slow', '-crf', crf, ...tune,
  '-color_primaries', 'bt709', '-color_trc', 'bt709', '-colorspace', 'bt709', '-color_range', 'tv', '-r', String(fps), '-g', String(fps * 2),
  '-c:a', 'aac', '-b:a', '256k', '-ar', '48000', '-frames:v', String(total), '-t', String(dur), '-map_metadata', '-1', '-movflags', '+faststart', out], { stdio: 'inherit' });
if (r.status) process.exit(r.status || 1);
console.log(out, (statSync(out).size / 1e6).toFixed(1) + ' MB', took());
process.exit(0);
