// Draws chosen moments to look at: node tools/snap.mjs <dir> <t> [<t> ...]   or   <from>:<to>:<step>
import { launch } from './chrome.mjs';
import { mkdirSync } from 'node:fs';
const [dir, ...args] = process.argv.slice(2);
mkdirSync(dir, { recursive: true });
const times = args.flatMap(a => { if (!a.includes(':')) return [+a]; const [f, t, s] = a.split(':').map(Number), r = []; for (let x = f; x <= t + 1e-6; x += s) r.push(+x.toFixed(3)); return r; });
const b = await launch(), p = await b.stage();
for (const t of times) {
  await p.eval(t => drawn(t), t);
  await p.shot(`${dir}/f${t.toFixed(2).padStart(6, '0')}.jpg`, { quality: 88 });
}
for (const e of new Set(p.errors)) console.log('ERROR', e);
await b.close();
process.exit(p.errors.length ? 1 : 0);
