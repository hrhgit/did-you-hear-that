// Stills of the real interface at 3x, with the positions the film points at: node tools/shots.mjs shots.config.mjs
// The config exports default async ({ goto, shot, record, hover, click, key, type, wait, pause, rect, textRect, eval }) => { ... }
//   record('name', async () => { ... }) films what happens in the page meanwhile, to data/clips/name.mp4 (no sound); then tools/clips.mjs. For games and whatever moves by itself.
//   shot('name') -> stage/shots/name.png;  rect('key', selector, text?) and textRect('key', selector, text) -> RECTS in stage/shots/rects.js, [x, y, w, h] in CSS px
// and may export size = { width, height, dpr, dark }. Every state in a still must come from a real click here.
import { launch } from './chrome.mjs';
import { spawn, spawnSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { writeFile } from 'node:fs/promises';
import { createInterface } from 'node:readline';
import { join, resolve } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
const config = await import(pathToFileURL(resolve(process.argv[2])).href);
process.chdir(fileURLToPath(new URL('../', import.meta.url)));
const run = process.env.CAPTURE_RUN;
if (run && !['diagnosis', 'retake', 'window'].includes(run)) throw new Error('Unknown CAPTURE_RUN');
const windowCapture = run === 'window';
const crop = process.env.CAPTURE_CROP;
if (crop && (!windowCapture || !/^\d+:\d+:\d+:\d+$/.test(crop))) {
  throw new Error('CAPTURE_CROP expects width:height:x:y in window recordings');
}
const retake = run && run !== 'diagnosis';
const runDirectory = run ? resolve('data', run) : null;
const stillDirectory = run ? join(runDirectory, 'stills') : resolve('stage/shots');
const clipDirectory = run ? join(runDirectory, 'clips') : resolve('data/clips');
const notes = [];
const mark = (kind, fields = {}) => { if (run) notes.push({ kind, at: Date.now(), ...fields }); };
mkdirSync(stillDirectory, { recursive: true });
let capture;
const segments = [];
const appUrl = windowCapture ? process.env.CAPTURE_URL ?? 'http://127.0.0.1:4178/' : false;
const rects = {}, b = await launch({ app: appUrl });
let p;
try {
  p = await b.page({ width: 1440, height: 720, dpr: 3, ...config.size });
} catch (error) {
  await b.close();
  throw error;
}
if (run) {
  p.observeCalls((kind, at, end) => mark(kind, { at, end }));
  await p.send('Page.addScriptToEvaluateOnNewDocument', { source: `(${() => {
    const metrics = { timeOrigin: performance.timeOrigin, tasks: [], intervals: [], frames: [], canvasPaints: [] };
    const observer = new PerformanceObserver(list => {
      for (const entry of list.getEntries()) metrics.tasks.push([entry.startTime, entry.duration, entry.name]);
    });
    observer.observe({ type: 'longtask', buffered: true });
    let last;
    let paintFrame;
    const drawImage = CanvasRenderingContext2D.prototype.drawImage;
    CanvasRenderingContext2D.prototype.drawImage = function (...args) {
      if (paintFrame !== last && this.canvas.classList.contains('room-canvas')) {
        paintFrame = last;
        metrics.canvasPaints.push(performance.now());
      }
      return drawImage.apply(this, args);
    };
    function frame(now) {
      if (last !== undefined && now - last > 50) metrics.intervals.push([last, now]);
      metrics.frames.push(now);
      last = now;
      requestAnimationFrame(frame);
    }
    requestAnimationFrame(frame);
    window.captureMetrics = () => {
      for (const entry of observer.takeRecords()) metrics.tasks.push([entry.startTime, entry.duration, entry.name]);
      return metrics;
    };
  }})()` });
}
let pageMetrics;
const find = `(s, t) => [...document.querySelectorAll(s)].find(e => e.getBoundingClientRect().height && (!t || e.textContent.includes(t)))`;
const sleep = ms => new Promise(r => setTimeout(r, ms));
const box = (s, t) => p.eval(`(() => { const e = (${find})(${JSON.stringify(s)}, ${JSON.stringify(t ?? null)}); if (!e) return null; e.scrollIntoViewIfNeeded(); const r = e.getBoundingClientRect(); return [r.x, r.y, r.width, r.height]; })()`);
async function wait(s, t, ms = 10000) {
  for (const end = Date.now() + ms; Date.now() < end; await sleep(60)) { const r = await box(s, t); if (r) return r; }
  throw new Error(`not on the page: ${s} ${t ?? ''}`);
}
const centre = async (s, t) => { const [x, y, w, h] = await wait(s, t); return [x + w / 2, y + h / 2]; };
try {
  const afterCapture = await config.default({
    eval: p.eval, type: p.type, resize: p.size, move: p.move, wait,
    saveEvidence: (name, value) => writeFileSync(join(runDirectory, name + '.json'), JSON.stringify(value, null, 2) + '\n'),
    goto: async u => { await p.goto(u); await sleep(300); },
    send: p.send, on: p.on, mark,
    finishRecording: async () => {
      if (!windowCapture || !capture || capture.stopped) return;
      capture.stopped = Date.now() / 1000;
      capture.child.stdin.end('stop\n');
      await capture.closed;
    },
    readMetrics: async () => { if (run) pageMetrics = await p.eval(() => window.captureMetrics()); },
    shot: async (name, { settleMs = 350 } = {}) => {
      if (settleMs) await sleep(settleMs);
      if (windowCapture && capture && !capture.stopped) throw new Error('Stop window recording before taking a still');
      mark('shot', { name });
      await p.shot(join(stillDirectory, name + '.png'));
      console.log(name);
    },
    record: async (name, act, { contiguous = true } = {}) => {
      if (!capture && windowCapture) {
        mkdirSync(clipDirectory, { recursive: true });
        const dir = mkdtempSync(join(clipDirectory, '.capture-'));
        const input = join(dir, 'tab.mp4');
        const geometry = await p.eval(() => ({ width: innerWidth, height: innerHeight, outerWidth, outerHeight }));
        if (geometry.width !== config.size.width || geometry.height !== config.size.height ||
            geometry.outerWidth !== geometry.width || geometry.outerHeight < geometry.height) {
          throw new Error('Unexpected app window geometry');
        }
        const titleHeight = geometry.outerHeight - geometry.height;
        const pixelScale = Math.min(1920 / geometry.outerWidth, 1080 / geometry.outerHeight);
        const cropTop = Math.ceil(titleHeight * pixelScale / 2) * 2 + 2;
        const viewportCrop = titleHeight === 0 ? null : [
          Math.floor(geometry.width * pixelScale / 2) * 2 - 2,
          1080 - cropTop - 2, 2, cropTop,
        ].join(':');
        const child = spawn(resolve('build/record-window'),
          [String(b.pid), String(config.size.width), String(config.size.height), input],
          { stdio: ['pipe', 'pipe', 'inherit'] });
        const closed = new Promise((ok, reject) => {
          child.once('error', reject);
          child.once('close', (code, signal) => code === 0 ? ok() : reject(new Error(`Window recorder exited ${code ?? signal}`)));
        });
        capture = { dir, input, child, closed, crop: crop ?? viewportCrop };
        const lines = createInterface({ input: child.stdout });
        await Promise.race([closed.then(() => { throw new Error('No window frames'); }), new Promise(ok => {
          lines.on('line', line => {
            const info = JSON.parse(line);
            if (info.event === 'ready') {
              capture.origin = info.origin;
              capture.returned = Date.now() / 1000;
              ok();
            } else if (info.event === 'finished') {
              capture.relativeFrames = info.frames;
              capture.writerDrops = info.writerDrops;
              capture.otherFrameStatuses = info.otherFrameStatuses;
            }
          });
        })]);
      }
      if (!capture) {
        mkdirSync(clipDirectory, { recursive: true });
        const dir = mkdtempSync(join(clipDirectory, '.capture-'));
        const frames = [];
        const { width, height, dpr } = { width: 1440, height: 720, dpr: 3, ...config.size };
        const scale = Math.min(dpr, 1920 / Math.max(width, height));
        const even = x => Math.round(x / 2) * 2;
        const outputWidth = even(width * scale), outputHeight = even(height * scale);
        let writeQueue = Promise.resolve();
        let writeError;
        const off = p.on((method, event) => {
          if (method !== 'Page.screencastFrame') return;
          const frame = {
            at: event.metadata.timestamp,
            file: join(dir, frames.length + '.jpg'),
            received: Date.now(),
          };
          const ack = () => {
            frame.ack = Date.now();
            void p.send('Page.screencastFrameAck', { sessionId: event.sessionId });
          };
          frames.push(frame);
          if (retake) {
            ack();
            const bytes = Buffer.from(event.data, 'base64');
            writeQueue = writeQueue.then(async () => {
              const began = performance.now();
              await writeFile(frame.file, bytes);
              frame.writeMs = performance.now() - began;
            }).catch(error => { writeError ??= error; });
          } else {
            const began = performance.now();
            writeFileSync(frame.file, Buffer.from(event.data, 'base64'));
            frame.writeMs = performance.now() - began;
            ack();
          }
        });
        const drain = async () => {
          await writeQueue;
          if (writeError) throw writeError;
        };
        capture = { dir, frames, outputWidth, outputHeight, off, drain };
        await p.send('Page.startScreencast', {
          format: 'jpeg', quality: retake ? 90 : 95, maxWidth: outputWidth, maxHeight: outputHeight,
        });
        for (let retries = 0; !frames.length && retries < 200; retries++) await sleep(25);
        if (!frames.length) throw new Error('Chrome did not send an initial frame');
      }
      const previous = segments.at(-1);
      const start = previous
        ? contiguous ? previous.end : Date.now() / 1000
        : windowCapture ? capture.returned : capture.frames[0].at;
      // Returning a journal timestamp shares the same boundary with the next contiguous clip.
      const boundary = await act();
      const end = boundary ?? Date.now() / 1000;
      if (!(end > start)) throw new Error(`Invalid recording boundary for ${name}`);
      segments.push({ name, start, end });
      return { start, end };
    },
    key: async (key, ms = 60) => { const e = { key, code: /^[a-z]$/i.test(key) ? 'Key' + key.toUpperCase() : key === ' ' ? 'Space' : key, windowsVirtualKeyCode: { ArrowLeft: 37, ArrowUp: 38, ArrowRight: 39, ArrowDown: 40, Enter: 13, Escape: 27, Tab: 9, ' ': 32 }[key] ?? key.toUpperCase().charCodeAt(0) }; await p.send('Input.dispatchKeyEvent', { type: 'keyDown', ...e }); await sleep(ms); await p.send('Input.dispatchKeyEvent', { type: 'keyUp', ...e }); },
    pause: sleep,
    hover: async (s, t) => p.move(...await centre(s, t)),
    click: async (s, t) => { await p.click(...await centre(s, t)); await sleep(200); },
    rect: async (key, s, t) => { rects[key] = await wait(s, t); },
    region: (key, bounds) => { rects[key] = bounds; },
    textRect: async (key, s, text) => {
      await wait(s, text);
      rects[key] = await p.eval((s, text) => {
        for (const e of document.querySelectorAll(s)) for (let n, w = document.createTreeWalker(e, NodeFilter.SHOW_TEXT); (n = w.nextNode());) {
          const i = n.textContent.indexOf(text); if (i < 0) continue;
          const g = new Range(); g.setStart(n, i); g.setEnd(n, i + text.length);
          const r = g.getBoundingClientRect(); if (r.height) return [r.x, r.y, r.width, r.height];
        }
        return null;
      }, s, text);
      if (!rects[key]) throw new Error(`text is split over elements: ${text}`);
    },
  });
  if (capture && windowCapture) {
    if (!capture.stopped) throw new Error('Window recording was not stopped before navigation');
    const { input, origin } = capture;
    const duration = Number(spawnSync('ffprobe', [
      '-v', 'error', '-show_entries', 'format=duration', '-of', 'default=nw=1:nk=1', input,
    ], { encoding: 'utf8' }).stdout.trim());
    if (!(duration > 0) || !Number.isFinite(origin) || !capture.relativeFrames?.length) {
      throw new Error('Window recorder did not produce a video with frame timestamps');
    }
    writeFileSync(join(runDirectory, 'timing.json'), JSON.stringify({
      segments, page: pageMetrics, actions: notes,
      source: { type: run, origin, writerDrops: capture.writerDrops,
        otherFrameStatuses: capture.otherFrameStatuses,
        returned: capture.returned, stopped: capture.stopped, duration },
      frames: capture.relativeFrames?.map(seconds => ({ at: origin + seconds })),
    }));
    const videoFilter = capture.crop ? `crop=${capture.crop},scale=1920:1080:flags=lanczos,setsar=1,fps=60` : 'fps=60';
    for (const { name, start, end } of segments) {
      // Window capture can stop delivering identical frames while the result card is held.
      // Extend that final picture only up to the measured end of the real hold.
      const filter = name === 'result' ? videoFilter + ',tpad=stop_mode=clone:stop=-1' : videoFilter;
      const result = spawnSync('ffmpeg', [
        '-nostdin', '-v', 'error', '-y', '-ss', Math.max(0, start - origin).toFixed(3), '-i', input,
        '-vf', filter, '-fps_mode', 'cfr', '-r', '60', '-enc_time_base', '1:60',
        '-t', (end - start).toFixed(3), '-c:v', 'libx264', '-preset', 'veryfast', '-crf', '12',
        '-pix_fmt', 'yuv420p', join(clipDirectory, name + '.mp4'),
      ], { encoding: 'utf8' });
      if (result.status !== 0) throw new Error(result.stderr || String(result.error));
      console.log(`${name}: ${(end - start).toFixed(3)} s from ${run} recorder`);
    }
  } else if (capture) {
    await p.send('Page.stopScreencast');
    capture.off();
    await capture.drain();
    const { dir, frames, outputWidth, outputHeight } = capture;
    if (run) writeFileSync(join(runDirectory, 'timing.json'), JSON.stringify({
      segments, page: pageMetrics, actions: notes, frames: frames.map(({ file, ...timing }) => timing),
    }));
    for (const { name, start, end } of segments) {
      const initial = frames.findLast(frame => frame.at <= start) ?? frames[0];
      const changed = frames.filter(frame => frame.at > start && frame.at < end);
      const timeline = [{ ...initial, at: start }, ...changed];
      const list = join(dir, 'list.txt');
      // Use a millisecond time base for the JPEGs, preserving both irregular frame timing and
      // stationary holds. At 60 fps the same picture is held until Chrome paints the next one.
      const section = (file) => `file '${file.replaceAll("'", "'\\''")}'\noption framerate 1000\n`;
      const atMs = at => Math.round((at - start) * 1000);
      writeFileSync(list, timeline.map(({ file, at }, index) =>
        section(file) + `duration ${((atMs(timeline[index + 1]?.at ?? end) - atMs(at)) / 1000).toFixed(3)}\n`,
      ).join('') + section(timeline.at(-1).file));
      const duration = end - start;
      const result = spawnSync('ffmpeg', [
        '-nostdin', '-v', 'error', '-y', '-f', 'concat', '-safe', '0', '-i', list,
        '-vf', `fps=60,scale=${outputWidth}:${outputHeight}`, '-t', duration.toFixed(3),
        ...(retake ? ['-fps_mode', 'cfr', '-r', '60', '-enc_time_base', '1:60'] : []),
        '-c:v', 'libx264', '-preset', 'veryfast', '-crf', '12', '-pix_fmt', 'yuv420p',
        join(clipDirectory, name + '.mp4'),
      ], { encoding: 'utf8' });
      if (result.status !== 0) throw new Error(result.stderr || String(result.error));
      const rate = changed.length / duration;
      console.log(`${name}: ${duration.toFixed(3)} s, ${rate.toFixed(2)} pictures a second (${changed.length} new frames)`);
    }
  }
  if (Object.keys(rects).length) {
    writeFileSync(join(stillDirectory, 'rects.js'), 'window.RECTS = ' + JSON.stringify(rects, null, 1) + ';\n');
  }
  await afterCapture?.();
} finally {
  if (capture?.child && !capture.stopped) capture.child.kill();
  await b.close();
  if (capture) rmSync(capture.dir, { recursive: true, force: true });
}
for (const e of new Set(p.errors)) console.log('page error:', e);
process.exit(0);
