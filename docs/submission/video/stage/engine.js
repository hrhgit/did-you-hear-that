// The film is one function of time: seek(t) draws the moment t, and nothing else decides what is on screen.
// So any frame can be drawn in any order, by several browsers at once, and the sound can read its cues from the same numbers.
//   film({bpm, bars, width, height, lang, max, min, band})   once, first; afterwards BEAT, BAR and DUR are seconds, bar(n, beats) is a moment on the grid,
//                                     W and H are the frame, BAND is [top, bottom] of the caption band, and scenes keep out of it
//   scene(a, b, root => t => {...})   builds its elements once, then draws them at t (absolute seconds) while a <= t < b
//   cue(t, type, {gain, pan, note})   a sound at t; the types are in audio/synth.py
//   captions([[a, b, text], ...])     the burned-in captions (\n breaks a line);  notes([...]) the smaller line that says what is real
//   everyFrame(t => {...})            for what outlives scenes: the ground colour, a wipe
//   ready()                           once, last
'use strict';
const stage = document.getElementById('stage');
const scenes = [], always = [];
let BPM, BEATS, BEAT, BAR, DUR, W, H, BAND, LIMITS;
window.CUES = []; window.CAPS = []; window.NOTES = []; window.USES = [];
const pending = new Set();                   // pictures still being decoded for the moment that was drawn last

// max and min: the contest's limits in seconds.  lang: the language of the captions (en, zh-CN, ja, ...), which picks the typefaces.
function film({ bpm, bars, beats = 4, width = 1920, height = 1080, lang = 'en', max = 180, min = 0, band }) {
  BPM = bpm; BEATS = beats; BEAT = 60 / bpm; BAR = BEAT * beats; DUR = +(bars * BAR).toFixed(3);
  W = width; H = height; LIMITS = { max, min };
  // Wide: the bottom sixth, one row. Squarer: a fifth, two rows. Upright: higher up, because the players of phone apps cover the bottom.
  const form = W / H >= 1.6 ? 'wide' : W >= H ? 'square' : 'tall';
  BAND = band || { wide: [.8334, 1], square: [.775, 1], tall: [.74, .9] }[form].map(k => Math.round(k * H));
  document.documentElement.lang = lang;
  stage.classList.add(form);
  for (const [k, v] of Object.entries({ W: W + 'px', H: H + 'px', band: BAND[0] + 'px', bandend: BAND[1] + 'px', u: Math.min(W, H) / 1080 })) document.documentElement.style.setProperty('--' + k, v);
}
const bar = (n, beats = 0) => +(n * BAR + beats * BEAT).toFixed(4);

// ---------- numbers
const clamp = (x, a = 0, b = 1) => Math.min(b, Math.max(a, x));
const mix = (a, b, p) => a + (b - a) * p;
const E = {
  lin: p => p,
  io: p => p < .5 ? 4 * p * p * p : 1 - Math.pow(-2 * p + 2, 3) / 2,
  out: p => 1 - Math.pow(1 - p, 3),
  out5: p => 1 - Math.pow(1 - p, 5),
  in: p => p * p * p,
  back: p => Math.max(0, 1 + 2.2 * Math.pow(p - 1, 3) + 1.2 * Math.pow(p - 1, 2)),
};
const seg = (t, a, b, e = E.io) => e(clamp((t - a) / (b - a)));                                              // 0 before a, 1 after b
const inout = (t, a, b, f = .25, g = .25) => Math.min(seg(t, a, a + f, E.out), 1 - seg(t, b - g, b, E.in));  // fades in at a, out at b
const rand = i => { const x = Math.sin(i * 127.1 + 311.7) * 43758.5453; return x - Math.floor(x); };         // the same number for the same i, always
function keys(t, list, e = E.io) {            // list: [[t, value or [values], seconds to get there], ...]; moves start at t
  let v = [].concat(list[0][1]);
  for (const [a, to, d = .8] of list.slice(1)) if (t >= a) { const p = seg(t, a, a + d, e); v = v.map((x, i) => mix(x, [].concat(to)[i], p)); }
  return v;
}

// ---------- elements
function el(tag, cls, parent, text) {
  const n = document.createElement(tag);
  if (cls) n.className = cls;
  if (text != null) n.textContent = text;
  (parent || stage).append(n);
  return n;
}
function svg(tag, attrs, parent) {
  const n = document.createElementNS('http://www.w3.org/2000/svg', tag);
  set(n, attrs || {});
  if (parent) parent.append(n);
  return n;
}
const set = (n, o) => { for (const k in o) n.setAttribute(k, o[k]); };
const css = (n, o) => { for (const k in o) n.style[k] = o[k]; return n; };
const show = (n, v) => { n.style.display = v ? '' : 'none'; };
const at = (x, y, s = 1) => `translate(${x}px,${y}px) scale(${s})`;
const cue = (t, type, o = {}) => CUES.push({ t: +t.toFixed(3), type, ...o });
function stroke(path) {                       // draws a path along its length: const d = stroke(p); d(0..1)
  const n = path.getTotalLength();
  path.style.strokeDasharray = `${n} ${n}`;
  return p => { path.style.strokeDashoffset = n * (1 - p); path.style.visibility = p > .004 ? 'visible' : 'hidden'; };   // a dash of length 0 still draws its round caps
}

// ---------- text
// parts: a string, or [{text, cls}, ...]. Typed text gets key sounds, spoken text appears word by word without any.
function typed(parent, parts, t0, t1, opt = {}) {
  const box = el('span', '', parent), spans = [];
  for (const part of [].concat(parts)) spans.push({ s: el('span', part.cls || '', box), text: part.text ?? part });
  const total = spans.reduce((n, x) => n + x.text.length, 0);
  const caret = opt.caret === false ? null : el('i', 'caret', box);
  if (opt.sound !== false) for (let i = 0, last = -1; i < total; i++) {
    const t = t0 + (t1 - t0) * (i + .5) / total;
    if (t - last < .055) continue;            // closer than this is one noise, not two keys
    cue(t, 'key', { gain: .8 + .4 * rand(i), pan: -.25 + .5 * rand(i + 50) }); last = t;
  }
  return t => {
    let left = Math.floor(total * clamp((t - t0) / (t1 - t0)) + 1e-6);
    for (const x of spans) { const k = Math.min(left, x.text.length), v = x.text.slice(0, k); if (x.s.textContent !== v) x.s.textContent = v; left -= k; }
    if (caret) caret.style.visibility = t >= t0 - .6 && t < (opt.caretEnd ?? t1 + .5) && (t < t0 || t > t1 ? Math.floor(t / .3) % 2 === 0 : true) ? 'visible' : 'hidden';
  };
}
function wordsOf(text) {                      // Chinese and Japanese have no spaces: split by dictionary, and keep punctuation with the word before it
  if (!/[\u3040-\u30ff\u3400-\u9fff]/.test(text)) return text.split(/(?<=\s)/);
  const out = [];
  for (const { segment, isWordLike } of new Intl.Segmenter(document.documentElement.lang, { granularity: 'word' }).segment(text)) if (isWordLike || !out.length) out.push(segment); else out[out.length - 1] += segment;
  return out;
}
function spoken(parent, parts, t0, t1) {
  const words = [];
  for (const part of [].concat(parts)) {
    const holder = el('span', part.cls || '', parent);
    for (const w of wordsOf(part.text ?? part)) words.push(el('span', '', holder, w));
  }
  const n = words.reduce((a, w) => a + w.textContent.length, 0);
  let seen = 0;
  const times = words.map(w => { const t = t0 + (t1 - t0) * seen / n; seen += w.textContent.length; return t; });
  return t => words.forEach((w, i) => { w.style.opacity = seg(t, times[i], times[i] + .22, E.out); });
}

// ---------- the real interface: a still taken by tools/shots.mjs at 3x, seen through a camera
// box: where it sits on the stage.  size: the page in CSS px, as in shots.config.mjs.  RECTS holds the positions recorded with the stills.
//   const s = Shot(root, {x, y, w, h}, {width: 1440, height: 720});  s.add('results')  s.camera(t, [[t0, [cx, cy, zoom]], [t1, [cx, cy, zoom], .9]])
//   s.use(t, [[t0, 'start'], [t1, 'results']])   s.pointer(t, [[t0, [x, y]], [t1, [x, y], .7]], [clicks])   s.mark(rect)(p)
function Shot(parent, box, size) {
  const frame = css(el('div', 'shot', parent), { position: 'absolute', left: box.x + 'px', top: box.y + 'px', width: box.w + 'px', height: box.h + 'px', overflow: 'hidden' });
  const page = css(el('div', '', frame), { position: 'absolute', width: size.width + 'px', height: size.height + 'px', transformOrigin: '0 0' });
  const imgs = {}, fit = Math.min(box.w / size.width, box.h / size.height);
  let cursor, ring;
  const self = {
    frame, page, fit,
    add(name) { const i = imgs[name] = el('img', '', page); i.src = `shots/${name}.png`; css(i, { position: 'absolute', left: 0, top: 0, width: size.width + 'px' }); return self; },
    use(t, list, d = .12) {
      let now = list[0][1], before = null, since = -9;
      for (const [a, name] of list) if (t >= a) { before = now; now = name; since = a; }
      for (const k in imgs) { show(imgs[k], k === now || k === before); css(imgs[k], { zIndex: k === now ? 1 : 0, opacity: k === now && before && before !== now ? seg(t, since, since + d, E.lin) : 1 }); }
    },
    camera(t, list) { const [cx, cy, z] = keys(t, list), s = fit * z; page.style.transform = `translate(${box.w / 2 - cx * s}px,${box.h / 2 - cy * s}px) scale(${s})`; self.scale = s; },
    mark(r, pad = 6) { const m = css(el('div', 'mark', page), { position: 'absolute', zIndex: 2, left: r[0] - pad + 'px', top: r[1] - pad + 'px', width: r[2] + 2 * pad + 'px', height: r[3] + 2 * pad + 'px' }); return p => { show(m, p > 0); m.style.clipPath = `inset(-9px ${(1 - p) * 100}% -9px -9px)`; }; },
    pointer(t, list, clicks = []) {
      if (!cursor) {
        ring = css(el('div', '', page), { position: 'absolute', zIndex: 3, width: '44px', height: '44px', margin: '-22px', borderRadius: '50%', border: '3px solid currentColor' });
        cursor = svg('svg', { width: 22, height: 26, viewBox: '0 0 22 26' }, page); css(cursor, { position: 'absolute', zIndex: 4 });
        svg('path', { d: 'M2 1v20l5-5 4 9 4-2-4-8h8z', fill: '#111', stroke: '#fff', 'stroke-width': 1.6 }, cursor);
      }
      const [x, y] = keys(t, list), c = clicks.filter(c => t >= c && t < c + .45).pop();
      show(cursor, t >= list[0][0]);
      css(cursor, { left: x + 'px', top: y + 'px', transform: c != null && t < c + .12 ? 'scale(.86)' : '' });
      show(ring, c != null);
      if (c != null) css(ring, { left: x + 'px', top: y + 'px', opacity: 1 - (t - c) / .45, transform: `scale(${.3 + seg(t, c, c + .45, E.out)})` });
    },
  };
  return self;
}

// ---------- real footage: a recording made by a camera, a screen or a phone, cut into frames by tools/clips.mjs
// play: [[film time, second of the clip, speed], ...]; speed 1 is as recorded, 0 holds the frame.  end: when it leaves the film.
// It has the camera, mark and pointer of Shot, in the clip's own pixels.  fit: 'contain' or 'cover'.  sound: the gain of its own sound (at speed 1 only)
//   const c = Clip(root, {x, y, w, h}, 'demo', {play: [[t0, 3.2], [t1, 9, 4]], end: t2})   then in draw: c.draw(t)
function Clip(parent, box, name, { play, end, fit = 'contain', sound = 0 }) {
  const info = (window.CLIPS || {})[name];
  if (!info) throw new Error(`no clip '${name}': run tools/clips.mjs`);
  const self = Shot(parent, box, info), canvas = css(el('canvas', '', self.page), { position: 'absolute', left: 0, top: 0 }), g = canvas.getContext('2d'), cache = new Map();
  Object.assign(canvas, { width: info.width, height: info.height });
  const cover = fit === 'cover' ? Math.max(box.w / info.width, box.h / info.height) / self.fit : 1;
  self.camera(0, [[0, [info.width / 2, info.height / 2, cover]]]);
  play.forEach(([t, from, speed = 1], i) => USES.push({ clip: name, source: info.source, a: t, b: play[i + 1]?.[0] ?? end, from, speed, sound, length: info.frames / info.fps, top: box.y, bottom: box.y + box.h }));
  let wanted = -1, drawn = -1;
  const load = i => {
    let p = cache.get(i);
    if (!p) {
      const img = new Image(); img.src = `clips/${name}/${String(i + 1).padStart(5, '0')}.jpg`;
      cache.set(i, p = img.decode().then(() => img));
      if (cache.size > 48) cache.delete(cache.keys().next().value);
    }
    return p;
  };
  self.frameAt = t => {
    let [a, from, speed = 1] = play[0];
    for (const p of play) if (t >= p[0] - 1e-6) [a, from, speed = 1] = p;
    return clamp(Math.floor((from + Math.max(0, t - a) * speed) * info.fps + 1e-4), 0, info.frames - 1);
  };
  self.draw = t => {
    const i = self.frameAt(t);
    if (i !== wanted) {
      wanted = i;
      const job = load(i).then(img => { if (wanted === i && drawn !== i) { g.drawImage(img, 0, 0, info.width, info.height); drawn = i; } }, () => console.error(`clip ${name}: frame ${i + 1} does not load`)).finally(() => pending.delete(job));
      pending.add(job);
      if (playing) for (let k = 1; k <= 12; k++) if (i + k < info.frames) load(i + k).catch(() => {});
    }
  };
  return self;
}
const playing = new URLSearchParams(location.search).has('play');

// ---------- structure
function scene(a, b, build) {
  const root = css(el('div', 'fill'), { overflow: 'hidden' });
  scenes.push({ a, b, root, draw: build(root) });
}
const everyFrame = f => always.push(f);
const line = (cls, store) => list => { for (const [a, b, text] of list) store.push({ a, b, text, el: el('div', cls, null, text) }); };
const captions = line('caption', CAPS), notes = line('note', NOTES);

function ready() {
  CUES.sort((x, y) => x.t - y.t);
  Object.assign(window, { DUR, BPM, BEATS, W, H, BAND, LIMITS });
  window.seek = t => {
    for (const f of always) f(t);
    for (const s of scenes) { const on = t >= s.a && t < s.b; show(s.root, on); if (on) s.draw(t); }
    for (const c of CAPS) { const on = t >= c.a && t < c.b; show(c.el, on); if (on) css(c.el, { clipPath: `inset(-4px ${(1 - seg(t, c.a, c.a + .45, E.out)) * 100}% -4px 0)`, opacity: 1 - seg(t, c.b - .2, c.b, E.lin) }); }
    for (const c of NOTES) { const on = t >= c.a && t < c.b; show(c.el, on); if (on) c.el.style.opacity = inout(t, c.a, c.b, .4, .2); }
  };
  // what the tools call: the moment t, with every picture in it decoded and painted
  window.drawn = async t => { seek(t); while (pending.size) await Promise.all(pending); await new Promise(r => requestAnimationFrame(() => r())); };
  seek(0);
  const query = new URLSearchParams(location.search);
  if (query.has('t')) seek(+query.get('t'));
  if (playing) {                    // index.html?play over a local web server: watch it with its sound
    const fit = () => css(stage, { transform: `scale(${Math.min(innerWidth / W, innerHeight / H)})` });
    fit(); addEventListener('resize', fit);
    const au = css(el('audio', '', document.body), { position: 'fixed', right: '12px', top: '12px', opacity: .35 });
    au.controls = true;                       // a blob, because simple servers do not answer range requests and the sound could not be sought
    fetch('../build/mix.wav').then(r => r.blob()).then(b => { au.src = URL.createObjectURL(b); });
    const loop = () => { seek(Math.min(DUR - .01, au.currentTime)); requestAnimationFrame(loop); };
    loop();
  }
}
