// Did You Hear That? Kiroween 2026, Costume Contest. 100 BPM, the game's own beat: one bar is 2.4 s.
film({ bpm: 100, bars: 56, max: 180 });
const D = window.DATA, R = window.RECTS || {}, L = W * .0625;
const VIEW = { width: 1280, height: 720 };                       // the CSS size the stills were taken at
const BOX = { x: (W - 1560) / 2, y: 14, w: 1560, h: 878 }; // footage sits above the caption band, like a painting on the wall

// The room's sounds, from the game's own code, at the moments the visit's log gives
const ROOM_SRC = D.segments;               // picked from the log by data/build.py
const WAV = { Thump: 'thump', Murmur: 'murmur', Tink: 'tink', Scritch: 'scritch', Squeak: 'squeak' };
function roomSounds(name, t0, t1) {
  const from = ROOM_SRC[name];
  for (const [s, who, side, level, outcome, ms] of D.rounds) {
    const t = t0 + s - from;
    if (t < t0 || t > t1 - .3 || !who || level == null) continue;
    const pan = side === 'left' ? -.8 : .8;
    cue(t, 'creature', { wav: WAV[who], level, pan });
    if (outcome === 'caught') cue(t + ms / 1000, 'chime', { pan: pan * .5 });
    if (outcome === 'missed' && t + 1.6 < t1) cue(t + 1.6, 'snuff', { pan: 0 });
  }
}
function footage(root, name, t0, opt = {}) {
  css(el('div', 'abs frame', root), { left: BOX.x - 3 + 'px', top: BOX.y - 3 + 'px', width: BOX.w + 6 + 'px', height: BOX.h + 6 + 'px' });
  return Clip(root, BOX, name, { play: [[t0, opt.from || 0]], end: opt.end, ...opt });
}

// Ground: the painted night, dimmed, behind everything that is not footage
everyFrame(t => { stage.style.background = 'var(--ground)'; });

// 0–4  Cold open: the counted room, as played
scene(0, bar(4), root => {
  const c = footage(root, 'open', 0, { end: bar(4) });
  roomSounds('open', 0, bar(4));
  return t => { c.draw(t); root.style.opacity = seg(t, 0, .5, E.lin); };
});

// 4–8  The person and the problem: a day of listening, and a row of beeps nobody answers
scene(bar(4), bar(8), root => {
  const yard = css(el('img', 'fill', root), { width: W + 'px', height: H + 'px', objectFit: 'cover', opacity: .22, filter: 'blur(6px)' }); yard.src = 'art/yard.webp';
  const s = css(svg('svg', { viewBox: `0 0 ${W} ${H}` }, root), { position: 'absolute', inset: 0 });
  const cx = W / 2, cy = 400;
  // headphones, drawn as one line
  const band = stroke(svg('path', { d: `M${cx - 170} ${cy + 40} C${cx - 170} ${cy - 210} ${cx + 170} ${cy - 210} ${cx + 170} ${cy + 40}`, fill: 'none', stroke: 'var(--ink)', 'stroke-width': 14, 'stroke-linecap': 'round' }, s));
  const cups = ['left', 'right'].map((side, i) => svg('rect', { x: cx + (i ? 130 : -210), y: cy + 10, width: 80, height: 130, rx: 30, fill: `var(--${side})` }, s));
  // the day going by: an arc of hours around the headphones
  const day = stroke(svg('path', { d: `M${cx - 330} ${cy + 120} A330 330 0 1 1 ${cx + 330} ${cy + 120}`, fill: 'none', stroke: 'var(--muted)', 'stroke-width': 4, 'stroke-dasharray': '2 22', 'stroke-linecap': 'round' }, s));
  // a row of beeps, each one waiting for a press that never comes
  const beeps = Array.from({ length: 9 }, (_, i) => svg('circle', { cx: cx - 320 + i * 80, cy: 760, r: 14, fill: 'var(--muted)' }, s));
  cue(bar(4), 'panel'); cue(bar(4, 2), 'whoosh');
  beeps.forEach((_, i) => cue(bar(6) + i * BEAT / 2, 'tick', { gain: .6, pan: -.6 + i * .15 }));
  return t => {
    band(seg(t, bar(4), bar(4, 2)));
    cups.forEach((c, i) => set(c, { opacity: seg(t, bar(4, 1) + i * .2, bar(4, 2) + i * .2) }));
    day(seg(t, bar(4, 2), bar(6), E.lin));
    beeps.forEach((b, i) => { const a = bar(6) + i * BEAT / 2; set(b, { opacity: seg(t, a, a + .1, E.lin) * (1 - .8 * seg(t, a + .4, a + 1.2, E.lin)) }); });
    root.style.opacity = 1 - seg(t, bar(8) - .3, bar(8), E.lin);
  };
});

// 8–12  The house: its title over the real front door
scene(bar(8), bar(12), root => {
  const c = footage(root, 'door', bar(8, 2), { end: bar(12) });
  const veil = css(el('div', 'fill', root), { background: 'var(--ground)' });
  const title = css(el('img', 'abs', root), { width: '880px', left: (W - 880) / 2 + 'px', top: '200px' }); title.src = 'art/title.webp';
  cue(bar(8), 'hit');
  cue(bar(9, 3), 'whoosh');
  return t => {
    c.draw(t);
    title.style.opacity = inout(t, bar(8), bar(10), .15, .5);
    title.style.transform = `scale(${mix(1.06, 1, seg(t, bar(8), bar(10), E.out))})`;
    veil.style.opacity = 1 - seg(t, bar(9, 2), bar(10), E.lin);
  };
});

// 12–16  The roll call: five creatures, five pitches
scene(bar(12), bar(16), root => {
  const c = footage(root, 'rollcall', bar(12), { end: bar(16) });
  const xs = [265, 372, 480, 587, 694].map(x => x * 2);  // the shelf of creature cards, in the clip's pixels
  const labels = D.creatures.map((k, i) => css(el('div', 'abs label', c.page, (k.hz >= 1000 ? k.hz / 1000 + ' kHz' : k.hz + ' Hz')), { left: xs[i] - 80 + 'px', width: '160px', top: '770px', textAlign: 'center', fontSize: '40px', color: 'var(--candle)' }));
  labels.forEach((_, i) => cue(bar(13) + i * BEAT, 'pop', { note: [74, 77, 81, 84, 86][i], pan: -.6 + .3 * i }));
  return t => { c.draw(t); labels.forEach((n, i) => { const a = bar(13) + i * BEAT; n.style.opacity = seg(t, a, a + .3); n.style.transform = at(0, mix(14, 0, seg(t, a, a + .4, E.out))); }); };
});

// 16–28  The counted room at its own speed: catches, misses, silent turns
const ROOM = [['quieter', 16], ['bite', 20], ['silent', 24]];
for (const [name, b] of ROOM) scene(bar(b), bar(b + 4), root => {
  const c = footage(root, name, bar(b), { end: bar(b + 4) });
  roomSounds(name, bar(b), bar(b + 4));
  return t => c.draw(t);
});

// 28–34  The search, drawn from the log: Murmur's left side, turn by turn
scene(bar(28), bar(34), root => {
  const TH = D.thread, turns = D.rounds.filter(r => r[1] === TH.creature && r[2] === TH.side), est = D.creatures.find(k => k.name === TH.creature);
  const SIDE = `var(--${TH.side})`, OTHER = `var(--${TH.side === 'left' ? 'right' : 'left'})`, estDb = est[TH.side], [lo, hi] = est[TH.side + 'Range'];
  const x0 = 260, x1 = W - 200, yOf = db => 120 + (-20 - db) * 26, xOf = s => x0 + (x1 - x0) * s / 150;
  const s = css(svg('svg', { viewBox: `0 0 ${W} ${H}` }, root), { position: 'absolute', inset: 0 });
  for (const db of [-20, -25, -30, -35, -40, -45]) {
    svg('line', { x1: x0, x2: x1, y1: yOf(db), y2: yOf(db), stroke: '#ffffff14', 'stroke-width': 2 }, s);
    const tx = svg('text', { x: x0 - 24, y: yOf(db) + 10, fill: 'var(--muted)', 'font-size': 30, 'text-anchor': 'end', 'font-family': 'var(--sans)' }, s); tx.textContent = db;
  }
  const head = css(el('div', 'abs label', root, `${TH.creature} · ${TH.hz >= 1000 ? TH.hz / 1000 + ' kHz' : TH.hz + ' Hz'} · ${TH.side} ear`), { left: x0 + 'px', top: '40px', fontSize: '40px', color: SIDE });
  const axis = css(el('div', 'abs label dim', root, 'dB from calibration'), { left: '40px', top: yOf(-46) + 'px', fontSize: '28px' });
  const pts = turns.map(([sec, , , db, outcome], i) => {
    const t = bar(28, 2) + i * BEAT * 1.25, caught = outcome === 'caught';
    cue(t, caught ? 'bloom' : 'no', { gain: caught ? 1.8 : 1, note: 62 + Math.round((db + 45) / 2), pan: -.7 + 1.4 * sec / 150 });
    const dot = svg('circle', { cx: xOf(sec), cy: yOf(db), r: caught ? 16 : 14, fill: caught ? SIDE : 'none', stroke: caught ? 'none' : OTHER, 'stroke-width': 5 }, s);
    const again = i > 0 && turns[i - 1][3] === db && turns[i - 1][4] === outcome && sec - turns[i - 1][0] < 8;
    const lab = svg('text', { x: xOf(sec), y: caught ? yOf(db) - 30 : yOf(db) + 52, fill: caught ? SIDE : OTHER, 'font-size': 28, 'text-anchor': 'middle', 'font-family': 'var(--sans)' }, s); lab.textContent = again ? '' : caught ? db : 'missed ×' + turns.filter(r => r[3] === db && r[4] === outcome && Math.abs(r[0] - sec) < 8).length;
    return { t, dot, lab };
  });
  const path = svg('path', { d: 'M' + turns.map(([sec, , , db]) => `${xOf(sec)} ${yOf(db)}`).join('L'), fill: 'none', stroke: SIDE, 'stroke-width': 3, 'stroke-dasharray': '6 10', opacity: .6 }, s);
  const line = stroke(path);
  const band = svg('rect', { x: x0, width: x1 - x0, y: yOf(hi), height: yOf(lo) - yOf(hi), fill: SIDE, opacity: 0 }, s);
  const mark = svg('line', { x1: x0, x2: x1, y1: yOf(estDb), y2: yOf(estDb), stroke: 'var(--candle)', 'stroke-width': 4 }, s);
  const tag = css(el('div', 'abs label', root, `estimate ${estDb} dB`), { left: x0 + 20 + 'px', top: yOf(estDb) + 14 + 'px', fontSize: '34px', color: 'var(--candle)' });
  const tEst = bar(32, 2);
  cue(bar(28), 'paper'); cue(tEst, 'bell', { note: 81 });
  return t => {
    head.style.opacity = axis.style.opacity = seg(t, bar(28), bar(28, 1));
    line(seg(t, pts[0].t, pts.at(-1).t, E.lin));
    for (const p of pts) { const k = seg(t, p.t, p.t + .35, E.back); set(p.dot, { opacity: k, r: (p.dot.getAttribute('fill') === 'none' ? 14 : 16) * k }); set(p.lab, { opacity: seg(t, p.t, p.t + .2, E.lin) }); }
    set(band, { opacity: .18 * seg(t, tEst, tEst + .5) });
    set(mark, { opacity: seg(t, tEst, tEst + .3) });
    tag.style.opacity = seg(t, tEst + .2, tEst + .6);
    root.style.opacity = seg(t, bar(28), bar(28) + .4, E.lin) * (1 - seg(t, bar(34) - .3, bar(34), E.lin));
  };
});

// 34–38  The result appears, as recorded
scene(bar(34), bar(38), root => {
  const c = footage(root, 'result', bar(34), { end: bar(38) });
  cue(bar(34), 'gather'); cue(bar(34, 2), 'bell', { note: 77 });
  return t => c.draw(t);
});

// 38–42  Closer: the chart, with the simulated listener's true edges beside the estimates
const SHOT = { x: BOX.x, y: BOX.y, w: BOX.w, h: BOX.h };
scene(bar(38), bar(42), root => {
  css(el('div', 'abs frame', root), { left: SHOT.x - 3 + 'px', top: SHOT.y - 3 + 'px', width: SHOT.w + 6 + 'px', height: SHOT.h + 6 + 'px' });
  const sh = Shot(root, SHOT, VIEW).add('result');
  const [cx, cy, cw, ch] = R['result.chart'];
  const ids = ['cellar', 'corridor', 'nursery', 'stairs', 'attic'];
  const yOf = db => 280.3 + (-20 - db) * 7.07;          // read off the chart's own axis: −20 at 280, −50 at 492 CSS px
  const ticks = D.creatures.map((k, i) => {
    const r = R['result.column.' + ids[i]], mid = r[0] + r[2] / 2, truth = D.truth[k.name];
    return ['left', 'right'].map((side, j) => css(el('div', 'abs', sh.page), { left: mid + (j ? 2 : -24) + 'px', top: yOf(truth[side]) - 2 + 'px', width: '22px', height: '4px', background: '#fff', boxShadow: '0 0 6px #000', zIndex: 3 }));
  }).flat();
  ticks.forEach((_, i) => cue(bar(39) + i * BEAT / 4, 'tick', { gain: .5, pan: -.5 + i * .1 }));
  cue(bar(38), 'whoosh');
  return t => {
    sh.camera(t, [[bar(38), [VIEW.width / 2, VIEW.height / 2, 1]], [bar(38, 1), [cx + cw / 2, cy + ch / 2, 1.55], 1.6], [bar(39, 2), [cx + cw / 2, cy + ch / 2 + 10, 1.7], bar(42) - bar(39, 2)]]);
    ticks.forEach((n, i) => { n.style.opacity = seg(t, bar(39) + i * BEAT / 4, bar(39) + i * BEAT / 4 + .2, E.lin); });
  };
});

// 42–46  What it can and cannot tell
scene(bar(42), bar(46), root => {
  css(el('div', 'abs frame', root), { left: SHOT.x - 3 + 'px', top: SHOT.y - 3 + 'px', width: SHOT.w + 6 + 'px', height: SHOT.h + 6 + 'px' });
  const sh = Shot(root, SHOT, VIEW).add('result-limits');
  const [x, y, w, h] = R['result-limits.text'];
  cue(bar(42), 'whoosh');
  return t => sh.camera(t, [[bar(42), [VIEW.width / 2, VIEW.height / 2, 1]], [bar(42, 1), [x + w / 2, y + h / 2, 1.35], 2], [bar(43, 2), [x + w / 2, y + h / 2 + 30, 1.45], bar(46) - bar(43, 2)]]);
});

// 46–52  Built with Kiro: what .kiro holds, and the spec against a bare prompt
scene(bar(46), bar(52), root => {
  const B = D.built, X = D.experiment;
  const counts = [[B.specs, 'specs'], [B.steering, 'steering files'], [B.hooks, 'hooks'], [B.properties, 'property test files']];
  const row = counts.map(([n, what], i) => {
    const box = css(el('div', 'abs', root), { left: L + i * 430 + 'px', top: '90px', width: '400px' });
    const num = el('div', 'big', box, '0'); css(num, { color: 'var(--candle)' });
    el('div', 'label dim', box, what);
    cue(bar(46, 1) + i * BEAT, 'flip', { pan: -.6 + .4 * i });
    return { num, n, t: bar(46, 1) + i * BEAT, box };
  });
  const bars = [['Spec first', X.spec, 'var(--left)'], ['Plain chat, with the steering', X.noSpec, 'var(--left)'], ['One-line prompt, nothing else', X.bare, 'var(--right)']];
  const top = 420, scale = 34;
  const lines = bars.map(([name, v, colour], i) => {
    const y = top + i * 130;
    const lab = css(el('div', 'abs label', root, name), { left: L + 'px', top: y + 'px', fontSize: '36px' });
    const bar_ = css(el('div', 'abs', root), { left: L + 560 + 'px', top: y + 4 + 'px', height: '44px', width: '0px', background: colour, borderRadius: '4px' });
    const val = css(el('div', 'abs label', root, v.toFixed(1) + '%'), { top: y + 'px', fontSize: '40px', color: colour });
    const t = bar(48, 2) + i * BEAT * 1.5;
    cue(t, i === 2 ? 'thud' : 'pop', { note: [76, 76, 69][i] });
    return { lab, bar_, val, v, t };
  });
  const head = css(el('div', 'abs label', root, `Wrong answers not flagged, ${X.listeners.toLocaleString('en-US')} simulated listeners`), { left: L + 'px', top: top - 80 + 'px', fontSize: '34px', color: 'var(--muted)' });
  return t => {
    for (const r of row) { r.box.style.opacity = seg(t, r.t, r.t + .3); r.num.textContent = Math.round(r.n * seg(t, r.t, r.t + .8, E.out)); }
    head.style.opacity = seg(t, bar(48), bar(48) + .4);
    for (const b of lines) {
      const k = seg(t, b.t, b.t + .7, E.out), w = b.v * scale * k;
      b.lab.style.opacity = seg(t, b.t - .2, b.t + .2);
      b.bar_.style.width = w + 'px';
      b.val.style.left = L + 580 + w + 'px'; b.val.style.opacity = seg(t, b.t + .4, b.t + .7);
    }
    root.style.opacity = seg(t, bar(46), bar(46) + .4, E.lin) * (1 - seg(t, bar(52) - .3, bar(52), E.lin));
  };
});

// 52–56  The name and where to play it
scene(bar(52), DUR, root => {
  const yard = css(el('img', 'fill', root), { width: W + 'px', height: H + 'px', objectFit: 'cover', opacity: .55 }); yard.src = 'art/yard.webp';
  const title = css(el('img', 'abs', root), { width: '820px', left: (W - 820) / 2 + 'px', top: '150px' }); title.src = 'art/title.webp';
  const url = css(el('div', 'abs label', root, 'hrhgit.github.io/did-you-hear-that'), { left: 0, width: W + 'px', textAlign: 'center', top: '540px', fontSize: '52px', color: 'var(--candle)' });
  const sub = css(el('div', 'abs label dim', root, 'Put on headphones · about five minutes · nothing leaves your browser'), { left: 0, width: W + 'px', textAlign: 'center', top: '630px', fontSize: '34px' });
  const tag = css(el('div', 'abs label dim', root, 'Kiroween 2026 · Costume Contest · built with Kiro'), { left: 0, width: W + 'px', textAlign: 'center', top: '700px', fontSize: '30px' });
  cue(bar(52), 'end', { note: 77 });
  return t => {
    root.style.opacity = seg(t, bar(52), bar(52) + .6, E.lin) * (1 - seg(t, DUR - .8, DUR, E.lin));
    title.style.transform = `scale(${mix(.96, 1, seg(t, bar(52), bar(54), E.out))})`;
    url.style.opacity = seg(t, bar(53), bar(53) + .5);
    sub.style.opacity = seg(t, bar(53, 2), bar(53, 2) + .5);
    tag.style.opacity = seg(t, bar(54), bar(54) + .5);
  };
});

const X = D.experiment, times = (X.bare / X.spec).toFixed(0);
captions([
  [.6, 4.6, `Something just made a sound on your ${D.firstSide}.`],
  [4.9, 9.3, 'Catch it, and it comes back quieter.'],
  [10.0, 13.4, 'You wear headphones all day.'],
  [13.7, 19.0, 'Has one ear started missing quiet sounds? You would never know.'],
  [19.6, 23.9, 'The usual way to find out is a row of beeps nobody volunteers for.'],
  [24.3, 28.6, 'So here is a haunted house for headphones.'],
  [29.2, 33.4, 'Five creatures live in the yard, each with its own pitch.'],
  [33.7, 38.1, 'First they each say hello, loud and clear.'],
  [38.8, 42.8, 'Then the counting starts. Press the side you heard.'],
  [43.2, 47.7, 'Every catch sends that creature back quieter.'],
  [48.4, 52.6, "Miss one, and it bites Jack's candle."],
  [53.0, 57.4, 'A miss tells the house it went too quiet.'],
  [58.0, 62.6, 'Some turns are silent. A press then counts as a false alarm.'],
  [63.0, 67.0, `In this visit: ${D.silent} silent turns, ${D.silentPresses} ${D.silentPresses === 1 ? 'press' : 'presses'}.`],
  [67.6, 72.0, 'The fading is the scare. It is also the search.'],
  [72.4, 76.8, `${D.thread.creature}'s ${D.thread.side} side, every turn of the visit.`],
  [77.2, 81.4, 'The level settles where the catches stop.'],
  [82.0, 86.4, 'After three minutes, the yard turns into a chart.'],
  [86.8, 91.2, 'Left and right ear, at each of the five pitches.'],
  [92.0, 96.2, "White marks: this listener's real edges, set in advance."],
  [96.6, 100.4, D.accuracy.within5 === D.accuracy.sides ? `Every estimate lands within ${Math.ceil(D.accuracy.worst)} dB of them.` : `${D.accuracy.within5} of ${D.accuracy.sides} land within 5 dB; the furthest is ${D.accuracy.worst} dB off.`],
  [101.2, 105.6, 'It compares left with right, and you now with you later.'],
  [106.0, 110.2, 'It is not a diagnosis, and it says so.'],
  [110.8, 115.2, `Built with Kiro: ${D.built.specs} specs, ${D.built.steering} steering files, ${D.built.hooks} hooks.`],
  [115.6, 120.0, 'The same search was also built from a one-line prompt.'],
  [120.4, 124.6, `That one was wrong without saying so ${times} times as often.`],
]);
notes([
  [0, bar(4), "Real play by a simulated listener at 1× speed. Sounds from the game's own code."],
  [bar(12), bar(28), "Real play by a simulated listener at 1× speed. Sounds from the game's own code."],
  [bar(28), bar(34), "Drawn from this visit's own log."],
  [bar(34), bar(42), 'The simulated listener had set thresholds for each ear and pitch.'],
  [bar(46), bar(52), `Counted from the repository. ${D.experiment.listeners.toLocaleString('en-US')} simulated listeners, one run of each prompt. A small test, not a benchmark.`],
]);
ready();
