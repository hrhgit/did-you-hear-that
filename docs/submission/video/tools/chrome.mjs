// A small headless Chrome driver over the DevTools protocol. Node 22+ only, no packages.
// const b = await launch(); const p = await b.page({width, height, dpr}); await p.goto(url); await p.eval(fn, ...args); await p.shot(file); await b.close();
import { spawn } from 'node:child_process';
import { existsSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

const BIN = [process.env.CHROME, '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome', '/Applications/Chromium.app/Contents/MacOS/Chromium',
  '/usr/bin/google-chrome', '/usr/bin/chromium', '/usr/bin/chromium-browser', 'C:/Program Files/Google/Chrome/Application/chrome.exe'].find(p => p && existsSync(p));

export async function launch({ app = false } = {}) {
  if (!BIN) throw new Error('Chrome not found: set CHROME to its path');
  const profile = mkdtempSync(join(tmpdir(), 'film-chrome-'));
  const child = spawn(BIN, [
    ...(app ? ['--window-size=1380,880', '--window-position=24,40', '--disable-backgrounding-occluded-windows']
      : ['--headless=new']),
    '--remote-debugging-port=0', `--user-data-dir=${profile}`, '--no-first-run', '--no-default-browser-check',
    '--disable-background-networking', '--disable-background-timer-throttling', '--disable-crash-reporter', '--hide-scrollbars', '--force-color-profile=srgb',
    '--allow-file-access-from-files', app ? `--app=${app}` : 'about:blank'], { stdio: ['ignore', 'ignore', 'pipe'] });
  const url = await new Promise((ok, no) => {
    let log = '';
    child.stderr.on('data', d => { log += d; const m = log.match(/DevTools listening on (ws:\S+)/); if (m) ok(m[1]); });
    child.once('exit', c => no(new Error(`Chrome exited (${c})\n${log.slice(-600)}`)));
  });
  const ws = new WebSocket(url);
  await new Promise((ok, no) => { ws.onopen = ok; ws.onerror = () => no(new Error('cannot reach Chrome')); });
  let id = 0;
  const waiting = new Map(), listeners = new Map();
  ws.onmessage = ({ data }) => {
    const m = JSON.parse(data);
    if (m.id) { const w = waiting.get(m.id); waiting.delete(m.id); m.error ? w.no(new Error(m.error.message)) : w.ok(m.result); }
    else for (const f of listeners.get(m.sessionId) || []) f(m.method, m.params);
  };
  const send = (method, params = {}, sessionId) => new Promise((ok, no) => { waiting.set(++id, { ok, no }); ws.send(JSON.stringify({ id, method, params, sessionId })); });

  async function page({ width = 1920, height = 1080, dpr = 1, dark = false } = {}) {
    let existing;
    if (app) {
      const url = new URL(app).href;
      for (let attempt = 0; attempt < 100 && !existing; attempt++) {
        const { targetInfos } = await send('Target.getTargets');
        existing = targetInfos.find(target => target.type === 'page' && target.url === url);
        if (!existing) await new Promise(resolve => setTimeout(resolve, 30));
      }
      if (!existing) throw new Error('The dedicated Chrome app page did not open');
    }
    const { targetId } = existing ?? await send('Target.createTarget', { url: 'about:blank' });
    const { sessionId } = await send('Target.attachToTarget', { targetId, flatten: true });
    const on = f => { if (!listeners.has(sessionId)) listeners.set(sessionId, new Set()); listeners.get(sessionId).add(f); return () => listeners.get(sessionId).delete(f); };
    let observer;
    const s = (method, params) => {
      const result = send(method, params, sessionId);
      if (!observer || !/^(Runtime.evaluate|Page.captureScreenshot|Input.dispatch)/.test(method)) return result;
      const began = Date.now();
      return result.finally(() => observer(method, began, Date.now()));
    };
    const errors = [];
    on((m, p) => {
      if (m === 'Runtime.exceptionThrown') errors.push(p.exceptionDetails.exception?.description || p.exceptionDetails.text);
      if (m === 'Runtime.consoleAPICalled' && p.type === 'error') errors.push(p.args.map(a => a.value ?? a.description).join(' '));
      if (m === 'Network.loadingFailed' && !p.canceled) errors.push('failed to load: ' + p.errorText);
    });
    await s('Page.enable'); await s('Runtime.enable'); await s('Network.enable');
    const size = (w, h, d) => s('Emulation.setDeviceMetricsOverride', { width: w, height: h, deviceScaleFactor: d, mobile: false });
    if (!app) await size(width, height, dpr);
    else {
      const { windowId } = await send('Browser.getWindowForTarget', { targetId });
      for (let tries = 0; tries < 5; tries++) {
        const { result: { value: [innerW, innerH, outerW, outerH] } } = await s('Runtime.evaluate', {
          expression: '[innerWidth, innerHeight, outerWidth, outerHeight]', returnByValue: true,
        });
        if (innerW === width && innerH === height) break;
        if (tries === 4) throw new Error(`Could not size the app content: ${innerW}x${innerH}`);
        await send('Browser.setWindowBounds', { windowId, bounds: {
          width: outerW - innerW + width, height: outerH - innerH + height,
        } });
        await new Promise(resolve => setTimeout(resolve, 160));
      }
    }
    await s('Emulation.setEmulatedMedia', { features: [{ name: 'prefers-color-scheme', value: dark ? 'dark' : 'light' }] });
    const evaluate = async (f, ...args) => {
      const expression = typeof f === 'string' ? f : `(${f})(...${JSON.stringify(args)})`;
      const r = await s('Runtime.evaluate', { expression, awaitPromise: true, returnByValue: true });
      if (r.exceptionDetails) throw new Error(r.exceptionDetails.exception?.description || r.exceptionDetails.text);
      return r.result.value;
    };
    const mouse = (type, x, y, extra = {}) => s('Input.dispatchMouseEvent', { type, x, y, ...extra });
    return {
      errors, eval: evaluate, size, send: s, on, observeCalls: callback => { observer = callback; },
      async goto(u) {
        const loaded = new Promise(ok => { const off = on(m => { if (m === 'Page.loadEventFired') { off(); ok(); } }); });
        const r = await s('Page.navigate', { url: u });
        if (r.errorText) throw new Error(`${u}: ${r.errorText}`);
        await loaded;
        await evaluate(() => document.fonts.ready.then(() => Promise.all([...document.images].map(i => i.decode().catch(() => { console.error('image: ' + i.src); })))).then(() => 0));
      },
      async shot(file, { quality = 92, png = file?.endsWith('.png') } = {}) {
        const { data } = await s('Page.captureScreenshot', png ? { format: 'png' } : { format: 'jpeg', quality, optimizeForSpeed: true });
        const buf = Buffer.from(data, 'base64');
        if (file) writeFileSync(file, buf);
        return buf;
      },
      move: (x, y) => mouse('mouseMoved', x, y),
      async click(x, y) {
        await mouse('mouseMoved', x, y);
        await mouse('mousePressed', x, y, { button: 'left', clickCount: 1 });
        await mouse('mouseReleased', x, y, { button: 'left', clickCount: 1 });
      },
      type: text => s('Input.insertText', { text }),
    };
  }
  // the film's page, at the size the film asks for
  async function stage() {
    const p = await page();
    await p.goto(new URL('../stage/index.html', import.meta.url).href);
    if (p.errors.length || !await p.eval('typeof drawn === "function"')) throw new Error('the film does not start: ' + (p.errors.join('\n') || 'film.js did not reach ready()'));
    const [w, h] = await p.eval('[W, H]');
    if (w !== 1920 || h !== 1080) await p.size(w, h, 1);
    return p;
  }
  return {
    page, stage, pid: child.pid,
    async close() {
      await Promise.race([send('Browser.close').catch(() => {}), new Promise(r => setTimeout(r, 2000))]);
      ws.close();
      if (child.exitCode === null) { child.kill('SIGKILL'); await new Promise(r => child.once('exit', r)); }
      rmSync(profile, { recursive: true, force: true, maxRetries: 5, retryDelay: 100 });
    },
  };
}
