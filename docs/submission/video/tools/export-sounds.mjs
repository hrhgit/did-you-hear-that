// From the repo root: ./node_modules/.bin/tsx docs/submission/video/tools/export-sounds.mjs
import { mkdir, writeFile } from 'node:fs/promises';
import { audioOutputConfig } from '../../../../src/config/audio-output-config.ts';
import { audioSafetyConfig } from '../../../../src/config/audio-safety-config.ts';
import { beatMsOf, rhythmConfig } from '../../../../src/config/rhythm-config.ts';
import { createSeededRandom } from '../../../../src/config/seeded-random.ts';
import { visitFlowConfig } from '../../../../src/config/visit-flow-config.ts';
import { preparePlayback } from '../../../../src/audio/output/prepare-playback.ts';
import { renderPlayableBuffer } from '../../../../src/audio/output/render-playable-buffer.ts';
import { renderBeatBar } from '../../../../src/audio/synth/beat-bar.ts';
import { decibelsToGain } from '../../../../src/audio/synth/decibels-to-gain.ts';
import { listener } from './capture-listener.mjs';

const sampleRateHz = 48000;
const calibrationGain = decibelsToGain(audioOutputConfig.calibrationReferenceDb);
const output = new URL('../audio/game/', import.meta.url);
const random = createSeededRandom(listener.pageSeed);

function wav(channels) {
  const frameCount = channels[0].length;
  const bytesPerFrame = channels.length * 3;
  const dataSize = frameCount * bytesPerFrame;
  const buffer = Buffer.alloc(44 + dataSize);
  buffer.write('RIFF', 0);
  buffer.writeUInt32LE(36 + dataSize, 4);
  buffer.write('WAVEfmt ', 8);
  buffer.writeUInt32LE(16, 16);
  buffer.writeUInt16LE(1, 20);
  buffer.writeUInt16LE(channels.length, 22);
  buffer.writeUInt32LE(sampleRateHz, 24);
  buffer.writeUInt32LE(sampleRateHz * bytesPerFrame, 28);
  buffer.writeUInt16LE(bytesPerFrame, 32);
  buffer.writeUInt16LE(24, 34);
  buffer.write('data', 36);
  buffer.writeUInt32LE(dataSize, 40);
  let offset = 44;
  for (let frame = 0; frame < frameCount; frame++) {
    for (const channel of channels) {
      buffer.writeIntLE(Math.round(channel[frame] * 0x7fffff), offset, 3);
      offset += 3;
    }
  }
  return buffer;
}

async function exportWav(name, channels, levelDb) {
  await writeFile(new URL(name + '.wav', output), wav(channels));
  console.log(`${name}.wav: ${(channels[0].length / sampleRateHz).toFixed(3)} s, ${channels.length} channel(s), ${levelDb} dB relative to anchor`);
}

async function exportSound(name, soundId, requestedLevelDb) {
  const rendered = renderPlayableBuffer(soundId, sampleRateHz, random);
  if (rendered.kind !== 'ready') throw new Error(`${soundId}: ${rendered.reason}`);
  const playback = preparePlayback({
    samples: rendered.samples, sampleRateHz, soundId, earChoice: 'left',
    calibrationGain, requestedLevelDb,
  });
  if (playback.kind !== 'ready') throw new Error(`${soundId}: ${playback.reason}`);
  // Export the active channel so it can be placed on either ear in the edit.
  await exportWav(name, [playback.left], playback.playedLevelDb);
}

await mkdir(output, { recursive: true });
for (const { creature, id } of listener.thresholds) {
  await exportSound(creature.toLowerCase(), id, visitFlowConfig.practiceStartLevelDb);
}
await exportSound('catch-chime', 'chime', visitFlowConfig.chimeMaxLevelDb);
await exportSound('jack-snuff', 'snuff', visitFlowConfig.missLevelDb);

const bar = renderBeatBar(sampleRateHz, beatMsOf(rhythmConfig), rhythmConfig.beatsPerBar);
const peak = bar.reduce((max, sample) => Math.max(max, Math.abs(sample)), 0);
const beatGain = Math.min(calibrationGain * decibelsToGain(rhythmConfig.beatLevelDb), audioSafetyConfig.ceilingFraction / peak);
const playedBar = bar.map(sample => sample * beatGain);
await exportWav('beat', [playedBar, playedBar], rhythmConfig.beatLevelDb);
