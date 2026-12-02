import { cp, mkdir, readFile, readdir, writeFile } from 'node:fs/promises';
import { listener } from './capture-listener.mjs';

const logs = new URL('../../../../logs/visits/', import.meta.url);
const dataRoot = new URL('../data/', import.meta.url);
const sleep = ms => new Promise(resolve => setTimeout(resolve, ms));
const epoch = entry => Date.parse(entry.at) / 1000;
export const eventTime = epoch;

// Observe the browser's outgoing development journal, and later verify the server's files.
// This avoids guessing which directory is current or delaying a reaction by waiting for disk.
export async function watchJournal({ on, send, mark }) {
  const entries = [];
  let finished;
  await send('Network.enable', { maxPostDataSize: 4 * 1024 * 1024 });
  on((method, { request } = {}) => {
    if (method !== 'Network.requestWillBeSent' || request.method !== 'POST') return;
    const url = new URL(request.url);
    if (url.pathname !== '/__dev-visit-log' || !request.postData) return;
    const began = performance.now();
    const body = JSON.parse(request.postData);
    mark('journal', { sequence: body.sequence, event: body.kind, parseMs: performance.now() - began });
    if (url.searchParams.get('kind') === 'event') entries[body.sequence - 1] = body;
    if (url.searchParams.get('kind') === 'finished') finished = body;
  });
  const firstAfter = (seq, match) => entries.slice(seq).find(entry => entry && match(entry));
  const waitFor = async (seq, match, description, timeoutMs = 15000) => {
    const until = Date.now() + timeoutMs;
    while (Date.now() < until) {
      const entry = firstAfter(seq, match);
      if (entry) return entry;
      await sleep(20);
    }
    throw new Error(`Journal timed out waiting for ${description} after #${seq}`);
  };
  return { entries, waitFor, finished: () => finished };
}

export async function exportVisit(journal, counting, result, roomClip, pageTimeOriginMs, run) {
  const data = run ? new URL(run + '/', dataRoot) : dataRoot;
  const final = journal.finished();
  if (!final) throw new Error('No finished-visit payload was observed');
  const source = new URL(`live/${counting.visit}/`, logs);
  const names = (await readdir(source)).sort();
  const entries = await Promise.all(names.map(async name => JSON.parse(await readFile(new URL(name, source)))));
  const eventNames = entries.map(entry => String(entry.sequence).padStart(8, '0') + '.json');
  if (entries.length < result.sequence || journal.entries.length > entries.length ||
      entries.some((entry, i) => names[i] !== eventNames[i] || entry.sequence !== i + 1 ||
        (journal.entries[i] ? JSON.stringify(entry) !== JSON.stringify(journal.entries[i])
          : i < result.sequence || entry.kind !== 'pageHiddenOrLeft'))) {
    throw new Error('The numbered files do not match the observed journal');
  }

  const clock = entries.find(entry => entry.kind === 'roomClock' && entry.detail.phase === 'running');
  if (!clock || entries[0].detail.roomTimeLimitMs !== 180000) throw new Error('Expected the full counting clock');
  const finishedTrials = final.visitLog.trials;
  const scored = entries.filter(entry => entry.kind === 'trialScored');
  const scoredByTrial = new Map(scored.map(entry => [trialKey(entry.detail.trial), entry]));
  const presented = entries.filter(entry => entry.kind === 'presented' && !entry.detail.practice && !entry.detail.reminder);
  const presentedByTrial = new Map(presented.map(entry => [trialKey(entry.detail), entry]));
  if (finishedTrials.length !== presented.length || finishedTrials.filter(trial => trial.status === 'scored').length !== scored.length) {
    throw new Error('The finished log and live trial counts disagree');
  }
  const secondsAt = entry => Number(
    ((pageTimeOriginMs + entry.detail.windowStartMs - Date.parse(counting.at)) / 1000).toFixed(3));
  const rounds = finishedTrials.map(trial => {
    const { creature, frequencyHz } = listener.thresholds[trial.roomIndex];
    const start = presentedByTrial.get(trialKey(trial));
    const score = scoredByTrial.get(trialKey(trial));
    if (!start || (trial.status === 'scored' && JSON.stringify(score?.detail.trial) !== JSON.stringify(trial))) {
      throw new Error(`Live trial differs from the finished log: ${trialKey(trial)}`);
    }
    return {
      seconds: secondsAt(start),
      creature, frequencyHz,
      trialNumber: trial.trialNumber,
      side: trial.ear ?? null,
      levelDb: trial.playedLevelDb ?? null,
      silent: trial.kind === 'noSound',
      answer: trial.response === 'none' ? null : trial.response ?? null,
      outcome: trial.outcome ?? trial.status,
      responseTimeMs: trial.responseTimeMs ?? null,
      judgement: score?.detail.judgement ?? null,
      combo: score?.detail.standing?.combo ?? null,
      flame: score?.detail.standing?.flame ?? null,
      journalSequence: start.sequence,
      scoredJournalSequence: score?.sequence ?? null,
    };
  });
  const reminders = entries.filter(entry => entry.kind === 'presented' && entry.detail.reminder);
  const reminderScores = new Map(entries.filter(entry => entry.kind === 'reminderSoundScored')
    .map(entry => [entry.detail.trial.order, entry]));
  const journalReminders = final.visitLog.reminders ?? [];
  if (reminders.length !== journalReminders.length) throw new Error('The finished log and live reminders disagree');
  const reminderRows = reminders.map((start, i) => {
    const trial = journalReminders[i];
    const score = reminderScores.get(trial.order);
    if (trial.status === 'scored' && JSON.stringify(score?.detail.trial) !== JSON.stringify(trial)) {
      throw new Error(`Live reminder differs from the finished log: ${trial.order}`);
    }
    const { creature, frequencyHz } = listener.thresholds[trial.roomIndex];
    return {
      seconds: secondsAt(start), creature, frequencyHz, side: trial.ear, levelDb: trial.playedLevelDb,
      answer: trial.response === 'none' ? null : trial.response ?? null,
      outcome: trial.outcome ?? trial.status, responseTimeMs: trial.responseTimeMs ?? null,
      journalSequence: start.sequence, scoredJournalSequence: score?.sequence ?? null,
    };
  });
  const results = final.summary.rooms.map(({ room, left, right, swappedRepeatOffered }) => ({
    creature: listener.thresholds[room.roomIndex].creature,
    frequencyHz: room.frequencyHz,
    left: earResult(left),
    right: earResult(right),
    swappedRepeatOffered,
  }));
  const summary = {
    visit: counting.visit,
    pageSeed: entries[0].detail.pageSeed,
    visitSeed: final.visitLog.visitSeed,
    listenerSeed: listener.listenerSeed,
    roomTimeLimitMs: entries[0].detail.roomTimeLimitMs,
    video: {
      file: 'clips/room.mp4',
      countingStartSeconds: Number((epoch(counting) - roomClip.start).toFixed(3)),
      countingStartAt: counting.at,
      countingStartJournalSequence: counting.sequence,
      countingStartElapsedMs: counting.elapsedMs,
      resultAt: result.at,
    },
    journalFiles: entries.length,
    presentedCount: presented.length,
    scoredCount: scored.length,
    falseAlarms: final.summary.pooledFalseAlarmCount,
    results,
  };
  await mkdir(data, { recursive: true });
  await cp(source, new URL('visit/', data), { recursive: true, force: false, errorOnExist: true });
  const onePerLine = rows => rows.length
    ? '[\n' + rows.map(row => '    ' + JSON.stringify(row)).join(',\n') + '\n  ]'
    : '[]';
  await writeFile(new URL('visit-summary.json', data), JSON.stringify(summary, null, 2).slice(0, -2)
    + ',\n  "rounds": ' + onePerLine(rounds) + ',\n  "reminders": ' + onePerLine(reminderRows) + '\n}\n');
  await writeFile(new URL('listener.json', data), JSON.stringify(listener, null, 2) + '\n');
  console.log(`journal: ${entries.length} files, ${rounds.length} counting turns, ${scored.length} scored, ${summary.falseAlarms} false alarms`);
}

const trialKey = ({ roomIndex, attempt, trialNumber }) => [roomIndex, attempt, trialNumber].join('/');
const earResult = ({ state, thresholdDb, lowDb, highDb }) => ({
  state, thresholdDb: thresholdDb ?? null, lowDb: lowDb ?? null, highDb: highDb ?? null,
});
