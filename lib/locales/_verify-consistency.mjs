#!/usr/bin/env node
// Meaning guard for a consistency pass. Reads <review>/consistency-fragment.json, asks Haiku per chunk of
// changed keys which ones changed meaning vs en beyond register, gender or leaked-English fixes, drops those.
//   node lib/locales/_verify-consistency.mjs [--review DIR] [--concurrency 12]
// Writes consistency-fragment-kept.json, consistency-dropped.json and consistency-verify.txt (changed/kept/dropped per locale).
import { execFile } from 'node:child_process';
import { existsSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { flatten, nest } from './_generate-fragment.mjs';

const LOCALES = dirname(fileURLToPath(import.meta.url));
const a = (n, d) => { const i = process.argv.indexOf(n); return i > 0 ? process.argv[i + 1] : d; };
let d = LOCALES; while (dirname(d) !== d && !existsSync(join(d, '.state'))) d = dirname(d);
const review = resolve(a('--review', join(d, '.state/mlkit-langs/review')));
const limit = Number(a('--concurrency', 12));
const rd = (f) => JSON.parse(readFileSync(f, 'utf8'));
const en = flatten(rd(join(LOCALES, 'en.json')));
const frag = rd(join(review, 'consistency-fragment.json'));

const ant = (body) => new Promise((res, rej) => {
  const p = execFile('ant', ['messages', 'create', '--format', 'json'], { maxBuffer: 1 << 28 }, (e, out, err) => (e ? rej(new Error(String(err || e.message).slice(0, 300))) : res(JSON.parse(out))));
  p.stdin.end(JSON.stringify(body));
});
let active = 0; const waiters = [];
const gated = async (fn) => { while (active >= limit) await new Promise((r) => waiters.push(r)); active++; try { return await fn(); } finally { active--; waiters.shift()?.(); } };

async function verify(code, keys, old, neu) {
  const items = Object.fromEntries(keys.map((k) => [k, { en: en[k] ?? en[k.replace(/_(zero|one|two|few|many|other)$/, '_other')] ?? '', old: old[k], new: neu[k] }]));
  for (let attempt = 1; attempt <= 4; attempt++) {
    try {
      const r = await gated(() => ant({ model: 'claude-haiku-5-5', max_tokens: 16000, system: [{ type: 'text', text: `You check edits to ${new Intl.DisplayNames(['en'], { type: 'language' }).of(code)} UI strings. Return one JSON array of keys and nothing else.` }],
        messages: [{ role: 'user', content: `Each item has the English source, the old translation and the new translation. The new one is allowed to differ from the old only by a different form of address (informal/formal), a different grammatical gender for the assistant Mera, or by replacing a leaked English word. List the keys whose new translation changes the meaning or wording in any other way (a different word for a different concept, added or removed content). Return [] if none.\n${JSON.stringify(items)}` }] }));
      const bad = JSON.parse(r.content.map((b) => b.text ?? '').join('').trim().replace(/^```(?:json)?\s*/i, '').replace(/\s*```$/, ''));
      if (Array.isArray(bad) && bad.every((k) => k in items)) return new Set(bad);
    } catch (e) { console.error(`${code} attempt ${attempt}: ${e.message}`); }
  }
  throw new Error(`${code}: verify failed`);
}

const kept = {}; const dropped = {}; const lines = []; let tot = [0, 0, 0];
await Promise.all(Object.keys(frag).sort().map(async (code) => {
  const neu = flatten(frag[code]); const old = flatten(rd(join(LOCALES, `${code}.json`)));
  const keys = Object.keys(neu); const bad = new Set();
  const jobs = []; for (let i = 0; i < keys.length; i += 80) jobs.push(verify(code, keys.slice(i, i + 80), old, neu).then((s) => s.forEach((k) => bad.add(k))));
  await Promise.all(jobs);
  kept[code] = Object.fromEntries(keys.filter((k) => !bad.has(k)).map((k) => [k, neu[k]]));
  dropped[code] = Object.fromEntries([...bad].map((k) => [k, { old: old[k], new: neu[k] }]));
}));
for (const c of Object.keys(frag).sort()) {
  const [n, k, x] = [Object.keys(frag[c] ? flatten(frag[c]) : {}).length, Object.keys(kept[c]).length, Object.keys(dropped[c]).length];
  tot = [tot[0] + n, tot[1] + k, tot[2] + x]; lines.push(`${c}: changed ${n}, kept ${k}, dropped ${x}`);
}
lines.push(`total: changed ${tot[0]}, kept ${tot[1]}, dropped ${tot[2]}`);
writeFileSync(join(review, 'consistency-fragment-kept.json'), JSON.stringify(Object.fromEntries(Object.entries(kept).filter(([, o]) => Object.keys(o).length).map(([c, o]) => [c, nest(o)])), null, 2) + '\n');
writeFileSync(join(review, 'consistency-dropped.json'), JSON.stringify(dropped, null, 2) + '\n');
writeFileSync(join(review, 'consistency-verify.txt'), lines.join('\n') + '\n');
console.log(lines.join('\n'));
