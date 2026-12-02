// From the repo root: node docs/submission/video/tools/shots.mjs docs/submission/video/shots.config.mjs
// CAPTURE_SMOKE=1 runs a short browser check with a temporary response override and writes no assets.
// CAPTURE_ROLL_STILL=1 retakes only the roll-call still in a fresh visit.
// CAPTURE_RUN=diagnosis repeats the original setup with timing probes in data/diagnosis.
// CAPTURE_RUN=retake isolates the effects of removing stills and acknowledging JPEGs immediately.
// CAPTURE_RUN=window records one complete visit, then takes result stills after stopping.
// CAPTURE_REQUIRE_CLEAN_FALSE_ALARMS=1 checks the raw result before recording the result segment.
// Build its helper first with:
// mkdir -p docs/submission/video/build
// swiftc -parse-as-library -O docs/submission/video/tools/record-window.swift -o docs/submission/video/build/record-window
// caffeinate -di env CAPTURE_RUN=window node docs/submission/video/tools/shots.mjs docs/submission/video/shots.config.mjs
// Subdirectories under data hold takes for verification before replacing the published assets.
import { createListener, listener } from './tools/capture-listener.mjs';
import { eventTime, exportVisit, watchJournal } from './tools/capture-journal.mjs';

const runMode = process.env.CAPTURE_RUN;
const windowTake = runMode === 'window';
const retake = runMode && runMode !== 'diagnosis';
export const size = { width: 1280, height: 720, dpr: retake ? 1.5 : 3 };

export default async page => {
  const base = process.env.CAPTURE_URL ?? 'http://127.0.0.1:4178/';
  const smoke = process.env.CAPTURE_SMOKE === '1';
  const pilot = process.env.CAPTURE_PILOT === '1';
  const rollStill = process.env.CAPTURE_ROLL_STILL === '1';
  const { click, key, pause, wait, send, on, eval: evaluate } = page;
  const record = smoke || rollStill ? async (_name, act) => { await act(); } : page.record;
  const shot = (name, options) => smoke || retake || (rollStill && name !== 'roll-call')
    ? undefined : page.shot(name, options);
  const rect = smoke || rollStill || retake ? async () => {} : page.rect;
  const run = process.env.CAPTURE_RUN;
  if (pilot && !retake) throw new Error('CAPTURE_PILOT needs a retake or window output directory');
  const journal = await watchJournal(page);
  const decide = createListener();
  const next = (sequence, kind, filter = () => true) =>
    journal.waitFor(sequence, entry => entry.kind === kind && filter(entry), kind);

  if (smoke || pilot) {
    const path = new URL('/src/config/visit-flow-config.ts', base);
    const original = await (await fetch(path)).text();
    const source = original.replace(/(?<=roomTimeLimitMs: )3 \* 60 \* 1e3/, pilot ? '26000' : '12000');
    if (source === original) throw new Error('Could not find the counting limit in the served module');
    on((method, event) => {
      if (method === 'Fetch.requestPaused') void send('Fetch.fulfillRequest', {
        requestId: event.requestId, responseCode: 200,
        responseHeaders: [{ name: 'Content-Type', value: 'text/javascript' }],
        body: Buffer.from(source).toString('base64'),
      });
    });
    await send('Fetch.enable', { patterns: [{ urlPattern: path.href + '*' }] });
  }
  await send('Page.addScriptToEvaluateOnNewDocument', {
    source: `(${(visitSeed, archiveSeed) => {
      // Only the entry point asks for two words. Leave the journal's random visit ID alone.
      const original = Crypto.prototype.getRandomValues;
      Crypto.prototype.getRandomValues = function (words) {
        if (words instanceof Uint32Array && words.length === 2) {
          Crypto.prototype.getRandomValues = original;
          words.set([visitSeed, archiveSeed]);
          return words;
        }
        return original.call(this, words);
      };
    }})(${listener.pageSeed}, ${listener.archiveSeed})`,
  });

  const entryUrl = new URL(base);
  if (windowTake) entryUrl.searchParams.set('capture', 'window');
  await page.goto(entryUrl.href);
  const pageTimeOriginMs = await evaluate(() => performance.timeOrigin);
  await rect('door.enter', 'button', 'Enter the house');
  await shot('door');
  await record('front-door', async () => {
    await pause(2000);
    await click('button', 'Enter the house');
    await wait('h1', 'Left and right');
    await pause(550);
    for (let attempt = 0; attempt < 8; attempt++) {
      await click('button', 'Play the check');
      if (await evaluate(() => [...document.querySelectorAll('button')].some(
        button => button.textContent.trim() === 'Left' && !button.disabled && button.getClientRects().length))) break;
      await pause(400);
    }
    const checkAnswer = '.visit-sheet-check button:not([disabled])';
    await wait(checkAnswer, 'Left');
    await rect('check.left', checkAnswer, 'Left');
    await rect('check.right', checkAnswer, 'Right');
    await shot('check', { settleMs: 0 });
    await pause(650);
    await click(checkAnswer, 'Left');
    await wait('button', 'Go on');
    await pause(850);
    await click('button', 'Go on');
    await wait('h1', 'Before you go in');
    await rect('rules.enter', 'button', 'Enter the room');
    await shot('rules');
    await pause(1750);
    await click('button', 'Enter the room');
    if (windowTake) await page.move(6, 100);
  });

  async function answer(trial) {
    const response = decide(trial);
    if (!response) return;
    const target = pageTimeOriginMs + trial.windowStartMs + response.delay;
    if (target > Date.now()) await pause(target - Date.now());
    page.mark('answer', { target, side: response.side, trialNumber: trial.trialNumber });
    await key(response.side === 'left' ? 'ArrowLeft' : 'ArrowRight', 35);
  }

  async function yardRects(state, side) {
    if (smoke || rollStill || retake) return;
    await rect(state + '.yard', '.room-picture');
    const [x, y, w, h] = await evaluate(() => {
      const { x, y, width, height } = document.querySelector('.room-picture').getBoundingClientRect();
      return [x, y, width, height];
    });
    const jack = Math.min(h * 0.2, w * 0.2);
    const creature = Math.min(h * 0.19, w * 0.17);
    page.region(state + '.jack', [x + (w - jack) / 2, y + h * 0.78 - jack * 0.91, jack, jack]);
    if (side) {
      const standX = x + w / 2 + (side === 'left' ? -1 : 1) * Math.min(w * 0.3, jack * 2.6);
      page.region(state + '.creature', [standX - creature / 2, y + h * 0.78 - creature, creature, creature]);
    }
  }

  let counting;
  await record('roll-call', async () => {
    let sequence = 0;
    for (let i = 0; i < 5; i++) {
      const turn = await next(sequence, 'presented', entry => entry.detail.practice === true);
      if (i === 1 && !smoke && !retake) {
        const side = turn.detail.ear;
        await wait(`.room-scene[data-featured-place="${side}"]`);
        await Promise.all([
          shot('roll-call', { settleMs: 430 }),
          yardRects('roll-call', side),
        ]);
      }
      await answer(turn.detail);
      const scored = await next(turn.sequence, 'practiceSoundScored');
      if (scored.detail.trial.outcome !== 'caught') throw new Error('A roll-call sound went uncaught');
      sequence = scored.sequence;
    }
    counting = await next(sequence, 'countingStarted');
    console.log('roll call: five catches; counting began');
    return eventTime(counting);
  });
  if (rollStill) return;

  let result;
  let caught = false, slipped = false, bestCombo = 0, dimmest = 100;
  const roomClip = await record('room', async () => {
    let sequence = counting.sequence;
    while (!result) {
      const event = await journal.waitFor(sequence, entry =>
        ['presented', 'trialScored'].includes(entry.kind) ||
        (entry.kind === 'state' && entry.detail.stage === 'result'), 'next room event');
      sequence = event.sequence;
      if (event.kind === 'state') {
        result = event;
        break;
      }
      if (event.kind === 'presented') {
        await answer(event.detail);
        continue;
      }
      if (smoke || retake) continue;
      const { reaction, standing, room } = event.detail;
      if (!caught && reaction === 'ripple') {
        caught = true;
        await shot('room-caught', { settleMs: 100 });
        await rect('room-caught.caption', '.visit-caption');
        await rect('room-caught.creature-card', `.creature-card[data-creature="${room.roomId}"]`);
      }
      if (!slipped && reaction === 'slipped') {
        slipped = true;
        await wait('.visit-caption', 'got away');
        await shot('room-slipped', { settleMs: 70 });
        await rect('room-slipped.caption', '.visit-caption');
      }
      if (reaction === 'slipped' && standing.flame < dimmest && (dimmest === 100 || standing.flame <= dimmest - 12)) {
        dimmest = standing.flame;
        await shot('room-dim', { settleMs: 250 });
        await yardRects('room-dim');
        await rect('room-dim.flame-meter', '.rhythm-flame');
      }
      if (standing.combo > bestCombo && (bestCombo === 0 || standing.combo >= 4)) {
        bestCombo = standing.combo;
        await shot('room-combo', { settleMs: 110 });
        await rect('room-combo.count', '.rhythm-combo');
        await yardRects('room-combo');
      }
    }
    return eventTime(result);
  });
  if (smoke) {
    console.log(`smoke: reached result, ${journal.entries.filter(e => e?.kind === 'trialScored').length} scored trials`);
    return;
  }
  async function resultRects() {
    await page.rect('result.chart', '.result-curve-svg');
    for (const band of listener.thresholds) {
      const column = `.result-curve-column[data-creature="${band.id}"]`;
      await page.rect(`result.column.${band.id}`, column + ' .result-curve-beam');
      await page.rect(`result.pitch.${band.id}`, column + ' .result-curve-pitch');
    }
  }

  if (windowTake) {
    if (process.env.CAPTURE_REQUIRE_CLEAN_FALSE_ALARMS === '1') {
      for (let tries = 0; !journal.finished() && tries < 100; tries++) await pause(20);
      const final = journal.finished();
      if (!final || final.visitLog.visitSeed !== result.detail.visitSeed ||
          final.summary.rooms.length !== listener.thresholds.length ||
          final.visitLog.searchMethod !== 'joint-v1') throw new Error('Missing matching joint-v1 result');
      const ears = final.summary.rooms.flatMap(({ room, left, right }) =>
        [['left', left], ['right', right]].map(([side, ear]) => ({
          room: room.roomId, side, state: ear.state, reasons: ear.reasons ?? [],
        })));
      const flagged = ears.filter(ear => ear.reasons.some(
        reason => reason === 'falseAlarmRate' || reason === 'visitFalseAlarmRate'));
      page.saveEvidence('false-alarm-check', {
        visit: result.visit, resultSequence: result.sequence, searchMethod: final.visitLog.searchMethod,
        falseAlarms: final.summary.pooledFalseAlarmCount,
        silentTurns: final.summary.pooledNoSoundTrialCount,
        rate: final.summary.pooledFalseAlarmRateFraction,
        limit: final.summary.visitFalseAlarmRateLimitFraction, ears, flagged,
      });
      if (flagged.length || final.summary.pooledFalseAlarmRateAboveLimit) {
        await page.finishRecording();
        throw new Error('False alarm rate flagged this visit; stopped before result footage and stills');
      }
      console.log(`false alarm gate: ${final.summary.pooledFalseAlarmCount}/${final.summary.pooledNoSoundTrialCount} silent turns, no ears flagged`);
    }
    await record('result', async () => {
      await wait('.result-curve-svg');
      await evaluate(() => new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve))));
      page.mark('result-visible', { visit: result.visit, sequence: result.sequence });
      await pause(4000);
      page.mark('limits-scroll-start');
      await evaluate(() => new Promise(resolve => {
        const limits = document.querySelector('.result-limits');
        const scroller = limits.closest('.result');
        const from = scroller.scrollTop;
        const bounds = limits.getBoundingClientRect();
        const view = scroller.getBoundingClientRect();
        const to = from + bounds.top + bounds.height / 2 - view.top - view.height / 2;
        const start = performance.now();
        const scroll = now => {
          const t = Math.min(1, (now - start) / 850);
          scroller.scrollTop = from + (to - from) * (t * t * (3 - 2 * t));
          if (t < 1) requestAnimationFrame(scroll); else resolve();
        };
        requestAnimationFrame(scroll);
      }));
      page.mark('limits-scroll-end');
      await pause(3000);
    });
    await page.finishRecording();
    await page.readMetrics();
    if (!pilot) {
      // Resize the same Chrome document only after the video stream has closed.
      await page.resize(1280, 720, 3);
      await evaluate(() => document.querySelector('.result').scrollTo({ top: 0, behavior: 'instant' }));
      await pause(700);
      await resultRects();
      await page.shot('result', { settleMs: 0 });
      const still = await evaluate(() => {
        const result = document.querySelector('.result');
        const chart = document.querySelector('.result-curve-svg');
        const centre = element => {
          const rect = element.getBoundingClientRect();
          return [rect.x + rect.width / 2, rect.y + rect.height / 2];
        };
        const grid = [...chart.querySelectorAll('.result-curve-grid')];
        const ticks = [...chart.querySelectorAll('.result-curve-tick')].map((tick, i) => ({
          db: Number(tick.textContent.replace('−', '-')), y: centre(grid[i])[1],
        }));
        const points = [...chart.querySelectorAll('.result-curve-now .result-curve-point')].map(mark => ({
          room: mark.dataset.room, side: mark.dataset.side, mark: mark.dataset.mark,
          centre: centre(mark),
        }));
        return { timeOrigin: performance.timeOrigin, viewport: [innerWidth, innerHeight, devicePixelRatio],
          scrollTop: result.scrollTop, ticks, points, headline: result.innerText.split('\n').find(Boolean) };
      });
      await evaluate(() => document.querySelector('.result-limits').scrollIntoView({ behavior: 'instant', block: 'center' }));
      await page.rect('result-limits.text', '.result-limits');
      await page.shot('result-limits', { settleMs: 250 });
      const limits = await evaluate(() => {
        const section = document.querySelector('.result-limits');
        return { timeOrigin: performance.timeOrigin, scrollTop: section.closest('.result').scrollTop,
          text: section.innerText };
      });
      if (still.timeOrigin !== pageTimeOriginMs || limits.timeOrigin !== pageTimeOriginMs) {
        throw new Error('Result stills must come from the recording document');
      }
      page.saveEvidence('result-stills', {
        visit: result.visit, countingSequence: counting.sequence, resultSequence: result.sequence,
        visitSeed: result.detail.visitSeed, still, limits,
      });
    }
  } else if (!retake) {
    if (!caught || !slipped || dimmest === 100 || bestCombo < 4) {
      throw new Error(`Missing room evidence: caught=${caught}, slipped=${slipped}, flame=${dimmest}, combo=${bestCombo}`);
    }

    await record('result', async () => {
      await wait('.result-curve-svg');
      await shot('result', { settleMs: 400 });
      await resultRects();
      const holdUntil = Date.parse(result.at) + 4000;
      if (holdUntil > Date.now()) await pause(holdUntil - Date.now());
      await evaluate(() => document.querySelector('.result-limits').scrollIntoView({ behavior: 'smooth', block: 'center' }));
      await pause(900);
      await shot('result-limits', { settleMs: 0 });
      await rect('result-limits.text', '.result-limits');
      await pause(3000);
    });

    if (await evaluate(() => document.querySelector('.result-swap') !== null)) {
      await record('swap-offer', async () => {
        await evaluate(() => document.querySelector('.result-swap').scrollIntoView({ behavior: 'smooth', block: 'center' }));
        await pause(850);
        await shot('swap-offer', { settleMs: 0 });
        await rect('swap-offer.offer', '.result-swap');
        await rect('swap-offer.button', '.result-swap button');
        await pause(2500);
      });
    } else {
      console.log('result: no swap offer for this visit');
    }
  }

  // Leaving naturally emits the pagehide journal event. Wait for the server to finish the outbox.
  await evaluate(async () => {
    const pending = () => Object.keys(localStorage).some(key => key.startsWith('did-you-hear-that:pending-event:'));
    for (let i = 0; pending() && i < 200; i++) await new Promise(resolve => setTimeout(resolve, 25));
    if (pending()) throw new Error('The game journal did not finish uploading');
  });
  await page.finishRecording();
  if (!windowTake) await page.readMetrics();
  await page.goto('about:blank');
  if (pilot) return;
  return () => exportVisit(journal, counting, result, roomClip, pageTimeOriginMs, run);
};
