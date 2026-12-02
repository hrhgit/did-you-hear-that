// Reads the film page, checks it, and writes build/cues.json for the sound: node tools/cues.mjs
import { launch } from './chrome.mjs';
import { spawnSync } from 'node:child_process';
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
const root = fileURLToPath(new URL('../', import.meta.url)), bad = [], warn = [];
process.chdir(root); mkdirSync('build', { recursive: true });

// Every frame must depend on t alone: clocks, random numbers and CSS animations break parallel rendering.
for (const f of ['stage/film.js', 'stage/style.css']) readFileSync(f, 'utf8').split('\n').forEach((l, i) => {
  const m = l.match(/Math\.random|Date\.now|new Date\(\)|performance\.now|setTimeout|setInterval|@keyframes|\btransition\s*:|\banimation\s*:/);
  if (m) bad.push(`${f}:${i + 1} uses ${m[0]}; draw it from t instead`);
  if (f.endsWith('.js') && /https?:\/\/(?!www\.w3\.org)\S+\.(js|css|woff2?|mp3|wav|png|jpe?g|svg)\b/.test(l)) warn.push(`${f}:${i + 1} loads a remote file`);
});

const b = await launch(), p = await b.stage();
const film = await p.eval(() => {
  const out = { dur: DUR, bpm: BPM, beats: BEATS, width: W, height: H, band: BAND, max: LIMITS.max, min: LIMITS.min, lang: document.documentElement.lang, clips: USES, cues: CUES, captions: [], notes: [] };
  for (const [list, cls] of [[CAPS, 'captions'], [NOTES, 'notes']]) for (const c of list) {
    seek((c.a + c.b) / 2);
    const n = c.el, r = n.getBoundingClientRect(), range = document.createRange(); range.selectNodeContents(n);
    out[cls].push({ a: c.a, b: c.b, text: c.text, left: r.left, right: range.getBoundingClientRect().right, top: range.getBoundingClientRect().top, bottom: range.getBoundingClientRect().bottom, rows: new Set([...range.getClientRects()].map(x => Math.round(x.top))).size });
  }
  return out;
});
film.cues = film.cues.filter(c => c.t < film.dur);
const C = film.captions, maxRows = 2, edge = film.width * .968;
// Reading load: a Chinese, Japanese or Korean character counts as 2.4 Latin ones, so 17 a second is about 7 Chinese characters a second.
const load = s => [...s].reduce((n, c) => n + (/[\u3040-\u30ff\u3400-\u9fff\uac00-\ud7af]/.test(c) ? 2.4 : /[\u3000-\u303f\uff00-\uffef]/.test(c) ? .6 : 1), 0);
for (const c of C) {
  const s = c.b - c.a, cps = load(c.text) / s, name = `caption ${c.a.toFixed(1)}s "${c.text.slice(0, 40)}"`;
  if (c.right > edge || c.bottom > film.band[1] - 8) bad.push(`${name} runs out of the picture (right ${c.right | 0}, bottom ${c.bottom | 0})`);
  if (c.rows > maxRows) bad.push(`${name} has ${c.rows} rows`);
  if (cps > 20) warn.push(`${name} is read at ${cps.toFixed(0)} Latin characters per second; give it ${(load(c.text) / 17).toFixed(1)} s`);
  if (s < 1.8) warn.push(`${name} is on screen for ${s.toFixed(1)} s`);
}
C.slice().sort((x, y) => x.a - y.a).forEach((c, i, a) => { if (i && c.a < a[i - 1].b - 1e-6) bad.push(`captions overlap at ${c.a.toFixed(1)} s`); });

for (const c of film.notes) {
  if (c.right > edge || c.top < film.band[0] || c.bottom > film.band[1]) bad.push(`note ${c.a.toFixed(1)}s "${c.text.slice(0, 40)}" runs out of the caption band`);
  const over = C.find(o => o.a < c.b && o.b > c.a && o.bottom > c.top + 2);
  if (over) bad.push(`note ${c.a.toFixed(1)}s "${c.text.slice(0, 40)}" and the caption "${over.text.slice(0, 40)}" overlap; shorten one`);
}
// Footage: what is not as recorded is said on the screen while it plays.
film.clips.sort((x, y) => x.a - y.a);
for (const [i, u] of film.clips.entries()) {
  const name = `clip '${u.clip}' at ${u.a.toFixed(1)}s`, words = [...C, ...film.notes].filter(c => c.a < u.b && c.b > u.a).map(c => c.text).join(' ');
  if (!(u.b > u.a)) { bad.push(`${name} has no end`); continue; }
  if (u.speed !== 1 && u.speed !== 0 && !/[\d.]\s*[×x]|speed|faster|slower|slow motion|倍|加速|快进|慢放|慢动作/i.test(words)) bad.push(`${name} plays at ${u.speed}x and no words on the screen say so`);
  if (u.top < film.band[1] && u.bottom > film.band[0] + 4) warn.push(`${name} lies under the captions; keep it out of the band or give .caption a ground of its own`);
  if (u.sound && u.speed !== 1) warn.push(`${name} keeps its own sound only at speed 1`);
  if (u.from + (u.b - u.a) * u.speed > u.length + .05) warn.push(`${name} runs past the end of the recording and stands still`);
  const before = film.clips.slice(0, i).reverse().find(o => o.clip === u.clip);
  if (before && u.from < before.from + (before.b - before.a) * before.speed - .05) warn.push(`${name} goes back to an earlier moment; say that it is shown again`);
  else if (before && u.from > before.from + (before.b - before.a) * before.speed + .05) warn.push(`${name} leaves part of the recording out; say so if the pause matters`);
}
// The same moment must look the same whichever moment was drawn before it.
// (A few pixels at the edge of a shape may differ by a few levels: the browser repaints only what changed.)
const times = Array.from({ length: 16 }, (_, i) => film.dur * (i + .37) / 16);
const draw = async t => { await p.eval(t => drawn(t), t); return p.shot(null, { png: true }); };
const raw = png => spawnSync('ffmpeg', ['-nostdin', '-v', 'error', '-i', '-', '-f', 'rawvideo', '-pix_fmt', 'gray', '-'], { input: png, maxBuffer: 1 << 28 }).stdout;
const differ = (x, y) => { if (x.equals(y)) return false; const a = raw(x), b = raw(y); let n = 0; for (let i = 0; i < a.length; i++) if (Math.abs(a[i] - b[i]) > 10) n++; return a.length !== b.length || n > 20; };
const one = []; for (const t of times) one.push(await draw(t));
for (const i of times.map((_, i) => i * 7 % 16)) if (differ(await draw(times[i]), one[i])) bad.push(`frame ${times[i].toFixed(2)} s depends on what was drawn before it`);
bad.push(...new Set(p.errors));
await b.close();

writeFileSync('build/cues.json', JSON.stringify(film, null, 1));
const n = {}; for (const c of film.cues) n[c.type] = (n[c.type] || 0) + 1;
console.log(`${film.dur.toFixed(1)} s, ${film.width}x${film.height}, ${C.length} captions, ${film.cues.length} cues`, n);
for (const w of warn) console.log('warn ', w);
for (const x of bad) console.log('ERROR', x);
process.exit(bad.length ? 1 : 0);
