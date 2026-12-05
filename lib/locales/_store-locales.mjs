#!/usr/bin/env node
// Store listing translations for the app's new languages. Never uploads anything.
//
//   node lib/locales/_store-locales.mjs                    generate (resumes from cache), check, write
//   node lib/locales/_store-locales.mjs --locales he,ta    only these app codes
//   node lib/locales/_store-locales.mjs --stores apple     apple | play | apple,play
//   node lib/locales/_store-locales.mjs --apply-fixes FILE...   patch existing entries from reviewer fixes, check, write
//   node lib/locales/_store-locales.mjs --check            check what is in .state/mlkit-langs/store/results.json
//
// Source is en-US (store.config.json apple.info["en-US"], fastlane/metadata/android/en-US).
// Results land in .state/mlkit-langs/store/results.json, then store.config.json gets NEW
// apple.info entries and fastlane/metadata/android gets NEW locale folders (existing ones are never touched).

import { execFile } from 'node:child_process';
import { createHash } from 'node:crypto';
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..', '..');
const STATE_DIR = (() => {
  let d = ROOT;
  while (dirname(d) !== d && !existsSync(join(d, '.state'))) d = dirname(d);
  return join(d, '.state/mlkit-langs');
})();
const OUT_DIR = join(STATE_DIR, 'store');
const CACHE_DIR = join(OUT_DIR, 'cache');
const RESULTS = join(OUT_DIR, 'results.json');
const CONFIG = join(ROOT, 'store.config.json');
const ANDROID = join(ROOT, 'fastlane/metadata/android');
const MODEL = 'claude-haiku-5-5';
const CONCURRENCY = 6;
const ATTEMPTS = 3;

export const APP_CODES = 'af be bg bn ca cs cy da el eo et fa fi ga gl gu he hr ht hu is ka kn lt lv mk mr ms mt no ro sk sl sq sv sw ta te tl ur'.split(' ');

// app code -> store locale. Built only from each store's official list; a code absent here is skipped.
// Apple: developer.apple.com/help/app-store-connect/reference/app-store-localizations lists NAMES only; the
// codes are the App Store Connect API locale codes (fastlane's list generated from ASC). The Indic, sl and ur
// codes (bn-BD gu-IN kn-IN mr-IN sl-SI ta-IN te-IN ur-PK) are to be confirmed by the ASC API at upload time.
export const APPLE_LOCALES = {
  bn: 'bn-BD', ca: 'ca', cs: 'cs', da: 'da', el: 'el', fi: 'fi', gu: 'gu-IN', he: 'he', hr: 'hr', hu: 'hu',
  kn: 'kn-IN', mr: 'mr-IN', ms: 'ms', no: 'no', ro: 'ro', sk: 'sk', sl: 'sl-SI', sv: 'sv', ta: 'ta-IN',
  te: 'te-IN', ur: 'ur-PK',
};
// Play: support.google.com/googleplay/android-developer/answer/9844778 (Google's code for Hebrew is iw-IL, Filipino is fil).
export const PLAY_LOCALES = {
  af: 'af', be: 'be', bg: 'bg', bn: 'bn-BD', ca: 'ca', cs: 'cs-CZ', da: 'da-DK', el: 'el-GR', et: 'et', fa: 'fa',
  fi: 'fi-FI', gl: 'gl-ES', gu: 'gu', he: 'iw-IL', hr: 'hr', hu: 'hu-HU', is: 'is-IS', ka: 'ka-GE', kn: 'kn-IN',
  lt: 'lt', lv: 'lv', mk: 'mk-MK', mr: 'mr-IN', ms: 'ms', no: 'no-NO', ro: 'ro', sk: 'sk', sl: 'sl', sq: 'sq',
  sv: 'sv-SE', sw: 'sw', ta: 'ta-IN', te: 'te-IN', tl: 'fil', ur: 'ur',
};
const NAMES = {
  af: 'Afrikaans', be: 'Belarusian', bg: 'Bulgarian', bn: 'Bengali (Bangla)', ca: 'Catalan', cs: 'Czech', cy: 'Welsh',
  da: 'Danish', el: 'Greek', eo: 'Esperanto', et: 'Estonian', fa: 'Persian (Farsi)', fi: 'Finnish', ga: 'Irish',
  gl: 'Galician', gu: 'Gujarati', he: 'Hebrew', hr: 'Croatian', ht: 'Haitian Creole', hu: 'Hungarian', is: 'Icelandic',
  ka: 'Georgian', kn: 'Kannada', lt: 'Lithuanian', lv: 'Latvian', mk: 'Macedonian', mr: 'Marathi', ms: 'Malay',
  mt: 'Maltese', no: 'Norwegian (Bokmål)', ro: 'Romanian', sk: 'Slovak', sl: 'Slovenian', sq: 'Albanian', sv: 'Swedish',
  sw: 'Swahili', ta: 'Tamil', te: 'Telugu', tl: 'Filipino (Tagalog)', ur: 'Urdu',
};

const APPLE_LIMITS = { title: 30, subtitle: 30, promoText: 170, keywords: 100, description: 4000, releaseNotes: 4000 };
const PLAY_LIMITS = { title: 30, short: 80, full: 4000, changelog: 500 };
const APPLE_KEEP = ['marketingUrl', 'supportUrl', 'privacyPolicyUrl', 'privacyChoicesUrl'];
const APPLE_FIELDS = ['title', 'subtitle', 'promoText', 'description', 'keywords', 'releaseNotes'];
const PLAY_FIELDS = ['title', 'short', 'full', 'changelog'];

const len = (s) => [...s].length;
const fieldLen = (f, v) => (f === 'keywords' ? len(v.join(',')) : len(v));

export function skipped() {
  return {
    apple: APP_CODES.filter((c) => !APPLE_LOCALES[c]),
    play: APP_CODES.filter((c) => !PLAY_LOCALES[c]),
  };
}

function loadSources() {
  const info = JSON.parse(readFileSync(CONFIG, 'utf8')).apple.info['en-US'];
  const read = (f) => readFileSync(join(ANDROID, 'en-US', f), 'utf8').replace(/\n$/, '');
  return {
    apple: Object.fromEntries(APPLE_FIELDS.map((f) => [f, info[f]])),
    play: { title: read('title.txt'), short: read('short_description.txt'), full: read('full_description.txt'), changelog: read('changelogs/default.txt') },
  };
}

const brands = () => JSON.parse(readFileSync(join(STATE_DIR, 'brand-forms.json'), 'utf8'));
const isLatinBrand = (b) => b.app === 'Mera News';

const FORBIDDEN = [
  [/[—–]/, 'em or en dash'],
  [/open[- ]source/i, '"open source"'],
  [/\bnever\s+(any\s+)?ads?\b|ad-free\s+forever|no\s+ads,?\s+ever|\bads?\s+ever\b/i, 'a never-ads promise'],
  [/\bsummar(y|ies|ize|ise)/i, 'a summary claim'],
];

/** Problems of one locale's fields. `limits` is the store's table; en is the source. */
export function check(fields, en, limits, brand) {
  const problems = [];
  for (const f of Object.keys(limits)) {
    // Apple has `keywords` (array) and no `short`; the limits table decides what exists.
    const key = f;
    const v = fields[key];
    if (v == null || (Array.isArray(v) ? v.length === 0 : typeof v !== 'string' || !v.trim())) { problems.push(`${key}: missing`); continue; }
    if (key === 'keywords' && (!Array.isArray(v) || v.some((k) => typeof k !== 'string' || k.includes(',') || !k.trim()))) { problems.push('keywords: must be an array of strings without commas'); continue; }
    if (key !== 'keywords' && typeof v !== 'string') { problems.push(`${key}: not a string`); continue; }
    const n = fieldLen(key, v);
    if (n > limits[key]) problems.push(`${key}: LENGTH ${n} over ${limits[key]}`);
    const text = Array.isArray(v) ? v.join(',') : v;
    for (const [re, what] of FORBIDDEN) if (re.test(text)) problems.push(`${key}: contains ${what}`);
    const enText = Array.isArray(en[key]) ? en[key].join(',') : en[key];
    if (/Mera/.test(enText) && !isLatinBrand(brand) && !text.includes(brand.app) && !text.includes(brand.assistant)) {
      problems.push(`${key}: brand form "${brand.app}" or "${brand.assistant}" missing`);
    }
    if (/Mera/.test(enText) && isLatinBrand(brand) && !/Mera/.test(text)) problems.push(`${key}: "Mera" missing`);
    if (!isLatinBrand(brand) && key !== 'title') {
      const rest = text.replace(/Mera Labs(?: B\.V\.)?|https?:\/\/\S+|[\w.+-]*mera\.news\S*/gi, '');
      const m = rest.match(/.{0,15}Mera.{0,15}/s);
      if (m) problems.push(`${key}: Latin "Mera" left in a non-Latin script: ...${m[0].replace(/\n/g, ' ')}...`);
    }
  }
  if (!isLatinBrand(brand) && typeof fields.title === 'string' && !fields.title.includes(brand.app)) problems.push(`title: must start with "${brand.app}"`);
  return problems;
}

function ant(body) {
  return new Promise((res, rej) => {
    const p = execFile('ant', ['messages', 'create', '--format', 'json'], { maxBuffer: 1 << 28 }, (err, stdout, stderr) => {
      if (err) {
        const e = new Error(`ant failed: ${stderr || err.message}`.slice(0, 600));
        e.overloaded = /\b(429|529)\b|overloaded|rate.?limit/i.test(`${stderr} ${stdout}`);
        return rej(e);
      }
      try { res(JSON.parse(stdout)); } catch { rej(new Error(`ant output not JSON: ${stdout.slice(0, 200)}`)); }
    });
    p.stdin.end(JSON.stringify(body));
  });
}

const usage = { input: 0, output: 0, calls: 0, cached: 0 };
const parseJson = (t) => JSON.parse(t.trim().replace(/^```(?:json)?\s*/i, '').replace(/\s*```$/, ''));

async function call(system, user, tries = 3) {
  for (let i = 1; ; i++) {
    try {
      const r = await ant({ model: MODEL, max_tokens: 32000, system: [{ type: 'text', text: system }], messages: [{ role: 'user', content: user }] });
      usage.calls += 1; usage.input += r.usage?.input_tokens ?? 0; usage.output += r.usage?.output_tokens ?? 0;
      if (r.stop_reason === 'max_tokens') throw new Error('output cut off at max_tokens');
      return parseJson(r.content.map((b) => b.text ?? '').join(''));
    } catch (e) {
      // 429/529 back off and retry; invalid JSON retries up to `tries`.
      if (e.overloaded && i < 12) { await new Promise((r) => setTimeout(r, Math.min(60000, 2000 * 2 ** Math.min(i, 5)) * (0.5 + Math.random()))); continue; }
      if (!e.overloaded && i < tries) continue;
      throw e;
    }
  }
}

function systemPrompt(code, storeName, brand, limits) {
  const lim = Object.entries(limits).map(([k, v]) => `${k} at most ${v} characters${k === 'keywords' ? ' (all keywords joined with commas)' : ''}`).join('; ');
  return [
    `You translate ${storeName} store listing copy for the app Mera News from English into ${NAMES[code]} (language code ${code}).`,
    'Input is a JSON object of fields; answer with ONLY a JSON object with the same keys and no markdown fence.',
    '- Faithful translation of the English meaning, in plain everyday register, the way Google writes the Gemini app store listings. No sales hype, no added claims.',
    '- Keep line breaks, bullets (•), section headings in capitals (use capitals only where the script has them), URLs and "© 2026 Mera Labs B.V. All rights reserved." (translate only the rights sentence) as in the source.',
    `- Brand: "Mera News" is the app, write it as "${brand.app}". "Mera" alone is the assistant, write it as "${brand.assistant}". "Mera AI" is "${brand.assistant}" plus the usual word for AI. Mera Labs B.V., URLs and the Mera Protocol style names keep their proper-name form.`,
    isLatinBrand(brand) ? '' : `- The title is the native brand then ": Mera News", exactly in the form "${brand.app}: Mera News" (it is the only place Latin "Mera News" stays), followed by nothing else unless it still fits.`,
    '- Keywords are native search terms a reader of this language would type, not word-for-word translations. Return keywords as a JSON array of short strings, no commas inside a keyword.',
    '- Never use em dashes or en dashes. Use a comma or two sentences.',
    '- The app shows a publisher\'s headline and a link to the publisher; never say it summarises articles. Never promise "no ads ever"; "No ads" in the present tense is fine as in the source. Never say "open source".',
    `- Limits: ${lim}. Stay under every limit; some languages run 10 to 25 percent longer than English, so tighten wording to fit.`,
  ].filter(Boolean).join('\n');
}

async function translate(store, code, src, brand) {
  const limits = store === 'apple' ? APPLE_LIMITS : PLAY_LIMITS;
  const hash = createHash('sha256').update(JSON.stringify([2, store, code, brand, src])).digest('hex').slice(0, 24);
  const file = join(CACHE_DIR, `${hash}.json`);
  if (existsSync(file)) { usage.cached += 1; return JSON.parse(readFileSync(file, 'utf8')); }
  const sys = systemPrompt(code, store === 'apple' ? 'App Store' : 'Google Play', brand, limits);
  let hint = '';
  let out;
  for (let attempt = 1; attempt <= ATTEMPTS; attempt++) {
    out = await call(sys, JSON.stringify(src) + hint);
    const problems = check(out, src, limits, brand);
    const hard = problems.filter((p) => !p.includes('LENGTH'));
    if (hard.length === 0) {
      let over = problems.map((p) => p.split(':')[0]);
      // re-ask to shorten only the overflowing fields; a second ask only when the first still overflows
      for (let ask = 0; ask < 2 && over.length; ask++) {
        const sub = await call(sys + '\nShorten the given fields. Each is over its limit: cut wording (merge or tighten bullets, drop the least important sentence of a section) until it is clearly under the target given, keeping the brand forms, URLs and structure. Answer with the same keys.',
          JSON.stringify(Object.fromEntries(over.map((f) => [f, { limit: limits[f], target: Math.floor(limits[f] * 0.85), currentLength: fieldLen(f, out[f]), text: out[f] }]))));
        for (const f of over) if (sub[f] && typeof sub[f] === 'object' && !Array.isArray(sub[f])) sub[f] = sub[f].text;
        out = { ...out, ...sub };
        over = check(out, src, limits, brand).map((p) => p.split(':')[0]);
      }
      const again = check(out, src, limits, brand);
      if (again.length) { console.error(`  ${store}/${code} attempt ${attempt}: ${again.slice(0, 3).join('; ')}`); hint = `\n\nYour previous answer had these problems, fix them:\n${again.join('\n')}`; continue; }
      writeFileSync(file, JSON.stringify(out) + '\n');
      return out;
    }
    console.error(`  ${store}/${code} attempt ${attempt}: ${hard.slice(0, 3).join('; ')}`);
    if (process.env.DEBUG_STORE) console.error(JSON.stringify(out.changelog));
    hint = `\n\nYour previous answer had these problems, fix them:\n${hard.join('\n')}`;
  }
  throw new Error(`${store}/${code}: failed after ${ATTEMPTS} attempts`);
}

async function pool(tasks, n) {
  const results = new Array(tasks.length);
  let next = 0;
  await Promise.all(Array.from({ length: n }, async () => {
    while (next < tasks.length) { const i = next++; results[i] = await tasks[i](); }
  }));
  return results;
}

function readResults() { return existsSync(RESULTS) ? JSON.parse(readFileSync(RESULTS, 'utf8')) : { apple: {}, play: {} }; }

function checkAll(results, src, brandForms) {
  const bad = [];
  for (const [store, byCode] of Object.entries(results)) {
    for (const [code, fields] of Object.entries(byCode)) {
      const p = check(fields, src[store], store === 'apple' ? APPLE_LIMITS : PLAY_LIMITS, brandForms[code]);
      for (const x of p) bad.push(`${store}/${code} ${x}`);
    }
  }
  return bad;
}

function write(results) {
  const cfg = JSON.parse(readFileSync(CONFIG, 'utf8'));
  const en = cfg.apple.info['en-US'];
  const info = { ...cfg.apple.info };
  for (const [code, f] of Object.entries(results.apple)) {
    const loc = APPLE_LOCALES[code];
    if (cfg.apple.info[loc]) { console.error(`apple ${loc} exists, left alone`); continue; }
    info[loc] = { title: f.title, subtitle: f.subtitle, promoText: f.promoText, description: f.description, keywords: f.keywords, releaseNotes: f.releaseNotes, ...Object.fromEntries(APPLE_KEEP.map((k) => [k, en[k]])) };
  }
  // existing keys are alphabetical already, so sorting only places the new ones
  cfg.apple.info = Object.fromEntries(Object.keys(info).sort().map((k) => [k, info[k]]));
  writeFileSync(CONFIG, JSON.stringify(cfg, null, 2) + '\n');
  const video = readFileSync(join(ANDROID, 'en-US/video.txt'), 'utf8');
  for (const [code, f] of Object.entries(results.play)) {
    const dir = join(ANDROID, PLAY_LOCALES[code]);
    if (existsSync(dir)) { console.error(`play ${PLAY_LOCALES[code]} exists, left alone`); continue; }
    mkdirSync(join(dir, 'changelogs'), { recursive: true });
    writeFileSync(join(dir, 'title.txt'), f.title + '\n');
    writeFileSync(join(dir, 'short_description.txt'), f.short + '\n');
    writeFileSync(join(dir, 'full_description.txt'), f.full + '\n');
    writeFileSync(join(dir, 'changelogs/default.txt'), f.changelog + '\n');
    writeFileSync(join(dir, 'video.txt'), video);
  }
}

// Reviewer fixes: {"store":{"apple":{"<storeLocale>":{"<field>":v}},"play":{"<playLocale>":{"<file>":v}}}}.
// Patches results.json, store.config.json and the Play files in place, then runs the checker.
const PLAY_FILES = { 'title.txt': 'title', 'short_description.txt': 'short', 'full_description.txt': 'full', 'changelogs/default.txt': 'changelog' };
function applyFixes(files, brandForms, src) {
  const results = readResults();
  const cfg = JSON.parse(readFileSync(CONFIG, 'utf8'));
  let n = 0;
  for (const file of files) {
    const { store } = JSON.parse(readFileSync(file, 'utf8'));
    for (const [loc, fields] of Object.entries(store?.apple ?? {})) {
      const code = Object.keys(APPLE_LOCALES).find((c) => APPLE_LOCALES[c] === loc);
      if (!code || !cfg.apple.info[loc]) throw new Error(`apple ${loc}: unknown or absent`);
      for (const [f, v] of Object.entries(fields)) {
        if (!(f in cfg.apple.info[loc])) throw new Error(`apple ${loc}.${f}: no such field`);
        cfg.apple.info[loc][f] = v; results.apple[code][f] = v; n += 1;
      }
    }
    for (const [loc, fields] of Object.entries(store?.play ?? {})) {
      const code = Object.keys(PLAY_LOCALES).find((c) => PLAY_LOCALES[c] === loc);
      if (!code || !existsSync(join(ANDROID, loc))) throw new Error(`play ${loc}: unknown or absent`);
      for (const [f, v] of Object.entries(fields)) {
        if (!PLAY_FILES[f]) throw new Error(`play ${loc}/${f}: no such file`);
        writeFileSync(join(ANDROID, loc, f), v.replace(/\n*$/, '') + '\n');
        results.play[code][PLAY_FILES[f]] = v.replace(/\n*$/, ''); n += 1;
      }
    }
  }
  const bad = checkAll(results, src, brandForms);
  if (bad.length) { console.error(bad.join('\n')); process.exit(1); }
  writeFileSync(CONFIG, JSON.stringify(cfg, null, 2) + '\n');
  writeFileSync(RESULTS, JSON.stringify(results, null, 1) + '\n');
  console.log(`applied ${n} store fields; checker: all clear`);
}

async function main() {
  const arg = (n) => { const i = process.argv.indexOf(n); return i > 0 ? process.argv[i + 1] : null; };
  mkdirSync(CACHE_DIR, { recursive: true });
  const src = loadSources();
  const brandForms = brands();
  const sk = skipped();
  console.log(`skipped Apple (${sk.apple.length}): ${sk.apple.join(' ')}\nskipped Play (${sk.play.length}): ${sk.play.join(' ')}`);
  if (process.argv.includes('--apply-fixes')) return applyFixes(process.argv.slice(process.argv.indexOf('--apply-fixes') + 1), brandForms, src);
  if (process.argv.includes('--check')) {
    const bad = checkAll(readResults(), src, brandForms);
    console.log(bad.length ? bad.join('\n') : 'checker: all clear');
    process.exit(bad.length ? 1 : 0);
  }
  const only = arg('--locales')?.split(',') ?? APP_CODES;
  const stores = arg('--stores')?.split(',') ?? ['apple', 'play'];
  const tasks = [];
  for (const store of stores) {
    const map = store === 'apple' ? APPLE_LOCALES : PLAY_LOCALES;
    for (const code of only) if (map[code]) tasks.push({ store, code });
  }
  const results = readResults();
  const failures = [];
  await pool(tasks.map((t) => async () => {
    try { results[t.store][t.code] = await translate(t.store, t.code, src[t.store], brandForms[t.code]); }
    catch (e) { failures.push(e.message); console.error(e.message); }
  }), CONCURRENCY);
  writeFileSync(RESULTS, JSON.stringify(results, null, 1) + '\n');
  const bad = checkAll(results, src, brandForms);
  console.log(`calls ${usage.calls}, cached ${usage.cached}, input tokens ${usage.input}, output tokens ${usage.output}`);
  if (failures.length || bad.length) { console.error([...failures, ...bad].join('\n')); process.exit(1); }
  write(results);
  console.log(`wrote apple ${Object.keys(results.apple).length}, play ${Object.keys(results.play).length}; checker: all clear`);
}

if (process.argv[1] && fileURLToPath(import.meta.url) === process.argv[1]) main().catch((e) => { console.error(e.message); process.exit(1); });
