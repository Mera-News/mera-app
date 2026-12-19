#!/usr/bin/env node
// Generate translated locale fragments for _splice-fragments.mjs with the `ant` CLI.
//
//   node lib/locales/_generate-fragment.mjs --all --locales bn,mt [--out FILE] [--concurrency 16] [--previous GITREV]
//   node lib/locales/_generate-fragment.mjs <english.json> --locales bn,mt [--out FILE]
//   node lib/locales/_generate-fragment.mjs --verify <fragment.json> --locales mt [--en en.json] [--brands brand-forms.json]
//
// <english.json> is a nested object of English strings, either bare or under an "en" key
// (a fragment file works as is). --all uses every key of en.json.
// Output (default .state/mlkit-langs/fragment-<locales>.json) is in the splicer's format: one
// entry per dictionary. The named locales hold the new translations, every other dictionary holds
// its current content unchanged (so the splicer's every-dictionary rule passes and nothing collides).
// One global pool runs every (locale, chunk) call at once; 429/529/overloaded back off and retry.
// Finished chunks are cached in .state/mlkit-langs/cache, so a rerun resumes.
//   node lib/locales/_generate-fragment.mjs --consistency --locales bn,mt [--locked FLAT.json] [--review DIR] [--concurrency 12]
//
// --consistency: per locale, count the file's address register and Mera's grammatical gender over the
// whole file (stage 1, per chunk, counts only), then ask for ONLY the strings that deviate (stage 2) and
// leaked English words. Keys in --locked (a flat {locale:{dotted.key:value}} file) are excluded.
// Writes <review>/consistency-fragment.json (changed keys, nested; apply with
// `_splice-fragments.mjs <it> --replace`), register.json and consistency-report.txt.
//
// The checker runs after generation and under --verify; nonzero exit on any failure.

import { execFile, execFileSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { existsSync, mkdirSync, readFileSync, readdirSync, writeFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

const LOCALES_DIR = dirname(fileURLToPath(import.meta.url));
// The workspace root's .state: the nearest ancestor that has one (a slot sits two levels below it).
const STATE_DIR = (() => {
  let d = LOCALES_DIR;
  while (dirname(d) !== d && !existsSync(join(d, '.state'))) d = dirname(d);
  return join(d, '.state/mlkit-langs');
})();
const MODEL = 'claude-haiku-5-5';
const CHUNK_KEYS = 100; // 300 overran the output limit in Bengali (unterminated JSON)
const DEFAULT_CONCURRENCY = 16;
const ATTEMPTS = 4; // first try + 3 retries
const PROMPT_VERSION = 5;
// Spoken narration lines of the locked For You screen: longer than this does not fit the caption.
const NARRATION_MAX = 56;

const PLURAL = /_(zero|one|two|few|many|other)$/;
const VAR = /\{\{\s*([A-Za-z0-9_]+)(?:\s*,[^}]*)?\s*\}\}/g;
const BANNED = /[—–;›→]/;
// Latin "Mera" that may stay in every locale (legal name, URL, email).
const KEEP_LATIN = /Mera Labs B\.V\.|https?:\/\/\S+|[\w.+-]*mera\.news\S*|[\w.+-]+@[\w.-]+/gi;

export function flatten(tree, prefix = '', out = {}) {
  for (const [k, v] of Object.entries(tree)) {
    const key = prefix ? `${prefix}.${k}` : k;
    if (v && typeof v === 'object' && !Array.isArray(v)) flatten(v, key, out);
    else out[key] = v;
  }
  return out;
}

export function nest(flat) {
  const root = {};
  for (const [key, value] of Object.entries(flat)) {
    const segs = key.split('.');
    let node = root;
    for (const s of segs.slice(0, -1)) node = node[s] ??= {};
    node[segs.at(-1)] = value;
  }
  return root;
}

/** Text of a value: an array (rotating lines) is judged as its lines joined. */
const textOf = (v) => (Array.isArray(v) ? v.join('\n') : v);
const vars = (s) => new Set([...s.matchAll(VAR)].map((m) => m[1]));
const TAG = /<\/?([a-z][a-zA-Z0-9]*)>/g;
/** Markup tags in order ("<stories>", "</stories>", ...): a translation keeps the same set, each once and paired. */
const tagsOf = (s) => [...s.matchAll(TAG)].map((m) => m[0]);
export function tagProblem(enText, text) {
  const want = tagsOf(enText);
  if (!want.length) return null;
  const got = tagsOf(text);
  const names = (list) => list.filter((t) => !t.startsWith('</')).map((t) => t.slice(1, -1));
  const wantNames = names(want).sort().join();
  if (names(got).sort().join() !== wantNames || got.length !== want.length) return `keep each tag ${want.filter((t) => !t.startsWith('</')).join(' ')} exactly once, with its closing tag`;
  for (const name of names(want)) {
    const open = got.indexOf(`<${name}>`);
    const close = got.indexOf(`</${name}>`);
    if (close !== open + 1) return `<${name}> must be closed by </${name}> with no other tag between`;
  }
  return null;
}
const pluralCategories = (code) => new Intl.PluralRules(code).resolvedOptions().pluralCategories;

/** en keys grouped into units: a plural family is one unit, any other key its own. */
function unitsOf(enFlat) {
  const units = new Map();
  for (const key of Object.keys(enFlat)) {
    const base = key.replace(PLURAL, '');
    const plural = PLURAL.test(key);
    const id = plural ? base : key;
    if (!units.has(id)) units.set(id, { id, plural, keys: [] });
    units.get(id).keys.push(key);
  }
  return [...units.values()];
}

/** The keys a locale must hold for one unit. */
function expectedKeys(unit, code) {
  return unit.plural ? pluralCategories(code).map((c) => `${unit.id}_${c}`) : unit.keys;
}

/**
 * Check a flat translation against flat English. Returns a list of problems (empty = ok).
 * `brand` is {app, assistant} for the locale, or undefined to skip the brand rule.
 * Plural forms may use fewer placeholders than English but never others (Arabic-style `_one`).
 */
export function checkFlat(enFlat, locFlat, code, brand) {
  const problems = [];
  const expected = new Set(unitsOf(enFlat).flatMap((u) => expectedKeys(u, code)));
  for (const k of expected) if (!(k in locFlat)) problems.push(`${k}: missing`);
  for (const k of Object.keys(locFlat)) if (!expected.has(k)) problems.push(`${k}: unexpected key`);

  const familyVars = {};
  for (const [k, v] of Object.entries(enFlat)) {
    if (!PLURAL.test(k)) continue;
    const base = k.replace(PLURAL, '');
    familyVars[base] = new Set([...(familyVars[base] ?? []), ...vars(textOf(v))]);
  }

  for (const [k, v] of Object.entries(locFlat)) {
    if (!expected.has(k)) continue;
    const enV = enFlat[k];
    if (Array.isArray(enV)) {
      if (!Array.isArray(v) || v.length !== enV.length || v.some((x) => typeof x !== 'string' || !x.trim())) {
        problems.push(`${k}: must be an array of ${enV.length} non-empty strings`);
        continue;
      }
    } else if (typeof v !== 'string' || (v.trim() === '' && enV?.trim() !== '')) {
      problems.push(`${k}: not a non-empty string`);
      continue;
    }
    const vText = textOf(v);
    if (BANNED.test(vText)) problems.push(`${k}: contains a dash, semicolon, arrow or chevron`);
    const lv = vars(vText);
    if (PLURAL.test(k)) {
      const ev = familyVars[k.replace(PLURAL, '')] ?? new Set();
      const extra = [...lv].filter((x) => !ev.has(x));
      if (extra.length) problems.push(`${k}: placeholder {{${extra.join('}}, {{')}}} not in en`);
    } else {
      const ev = vars(textOf(enV));
      if ([...lv].sort().join() !== [...ev].sort().join()) {
        problems.push(`${k}: placeholders {${[...lv]}} differ from en {${[...ev]}}`);
      }
    }
    const tagIssue = PLURAL.test(k) ? null : tagProblem(textOf(enV) ?? '', vText);
    if (tagIssue) problems.push(`${k}: ${tagIssue}`);
    if (/[\u0400-\u04ff][A-Za-z]|[A-Za-z][\u0400-\u04ff]/.test(vText)) problems.push(`${k}: a word mixes Latin and Cyrillic letters`);
    if (/^meraAiLock\.cap/.test(k) && [...vText].length > NARRATION_MAX) {
      problems.push(`${k}: ${[...vText].length} characters, shorten it to at most ${NARRATION_MAX}`);
    }
    if (brand) {
      const enText = textOf(enFlat[k]) ?? Object.entries(enFlat).find(([ek]) => ek.replace(PLURAL, '') === k.replace(PLURAL, ''))?.[1] ?? '';
      const enBrand = enText.replace(KEEP_LATIN, '');
      if (/Mera/.test(enBrand) && PLURAL.test(k) === false) {
        const want = /Mera News/.test(enBrand) ? [brand.app] : [brand.assistant, brand.app];
        if (!want.some((w) => vText.includes(w))) problems.push(`${k}: brand form ${want.join(' or ')} missing`);
      }
      if (!/Mera/.test(brand.app) && /Mera/.test(vText.replace(KEEP_LATIN, ''))) {
        problems.push(`${k}: Latin "Mera" in a locale that writes the brand phonetically`);
      }
    }
  }
  return problems;
}

/** Check each named locale of a fragment object. Returns {locale: problems[]}. */
export function checkFragment(fragment, enNested, locales, brandForms) {
  const enFlat = flatten(enNested);
  const out = {};
  for (const code of locales) {
    out[code] = checkFlat(enFlat, flatten(fragment[code] ?? {}), code, brandForms?.[code]);
  }
  return out;
}

// ---------- model calls ----------

/** The locale's existing wording for a chunk: its plan names plus the earlier value of each key still in English-different form. */
function referencesFor(prev, enChunk) {
  const previous = {};
  for (const k of Object.keys(enChunk)) {
    const v = prev[k] ?? prev[Object.keys(prev).find((pk) => pk.replace(PLURAL, '') === k.replace(PLURAL, '')) ?? ''];
    // The old unpaid-plan name is being replaced: never offer it as reference.
    if (/planStarter|freePlan|starterPlan|upgradeBodyStarter/.test(k)) continue;
    if (typeof v === 'string' && v !== enChunk[k]) previous[k] = v;
  }
  return { plan_names: { individual: prev['subscription.planIndividual'], professional: prev['subscription.planProfessional'] }, previous };
}

function langName(code) {
  return `${new Intl.DisplayNames(['en'], { type: 'language' }).of(code)}, code ${code}`;
}

function systemPrompt(code, brand) {
  const cats = pluralCategories(code);
  return [
    `You translate the UI strings of a news app from English into ${langName(code)}.`,
    'Return one JSON object and nothing else: no prose, no code fences.',
    'Tone: the register the Google Gemini app uses in this language. Short, plain, friendly, no formality for its own sake.',
    'Rules:',
    '- Keep every {{placeholder}} exactly as written, same name, braces included. Do not translate its name.',
    '- Return exactly the keys listed under "output_keys", no more, no fewer. Keys contain dots: keep them as flat strings.',
    `- Plural groups: this language needs the CLDR categories ${cats.join(', ')}. For each group in "plural_groups", write one string per listed category (output key is <group>_<category>), each correct for the numbers that category covers. The English gives only one and other as a guide.`,
    `- Brand: "Mera News" is the app, write it as "${brand.app}". "Mera" alone is the assistant, write it as "${brand.assistant}". Other proper names (Mera Labs B.V., URLs, emails, product names) stay as written.`,
    `- Every other "Mera" inside a name (Mera Protocol, Add to Mera, Mera's) also takes the form "${brand.assistant}" with the rest of the name translated; never leave the Latin letters "Mera" unless "${brand.assistant}" itself is written that way.`,
    '- An empty English string stays an empty string.',
    '- Markup tags such as <stories>...</stories> wrap a phrase that becomes a link: keep every tag exactly once, same name, untranslated, around the translated phrase, in whatever order the sentence needs.',
    process.argv.includes('--note') ? `- Context for these strings: ${process.argv[process.argv.indexOf('--note') + 1]}` : '',
    '- Never use em dashes, en dashes, semicolons, arrows or ›. Write two sentences or use a comma instead. Always end questions with the Latin "?", never the Greek question mark ";".',
    `- Never decline or inflect "${brand.assistant}" or "${brand.app}": write them exactly as given, rephrasing the sentence if the grammar would otherwise change them.`,
    '- "Free" in a plan-name key (subscription.planStarter, subscription.freePlan, configPanel.starterPlan, feed.notRead.upgradeBodyStarter) is the NAME of the unpaid plan next to "Mera News Individual": use this language\'s ordinary word for free of charge, the same word in all of those keys, as a bare name without the "Mera News" prefix, never the old name of that plan (Basic, Starter or its translation), not inflected. In "Try free", "free for 30 days" and "Free trial" the word is the plain adjective or adverb: keep each natural in the sentence.',
    code === 'de' ? '- German addresses the reader informally: du, dein, never Sie.' : '',
    '- If "reference" is present it holds this language\'s existing wording: plan_names (the plan names as the app already writes them, Individual and Professional) and previous (earlier translations of the same keys). Reuse its words for recurring terms, above all the names of the Individual and Professional plans; never leave them in English or retranslate them.',
    '- A source value that is a JSON array (rotating lines) comes back as an array with the same number of items, each its own translation.\n- Keep line breaks (\\n), numbers and emoji. Keep sentence count: one English sentence, one sentence.',
  ].filter(Boolean).join('\n');
}

function ant(body) {
  return new Promise((res, rej) => {
    const p = execFile('ant', ['messages', 'create', '--format', 'json'], { maxBuffer: 1 << 28 }, (err, stdout, stderr) => {
      if (err) {
        const e = new Error(`ant failed: ${stderr || err.message}`.slice(0, 600));
        e.overloaded = /\b(429|529)\b|overloaded|rate.?limit/i.test(`${stderr} ${stdout}`);
        return rej(e);
      }
      try { res(JSON.parse(stdout)); } catch (e) { rej(new Error(`ant output not JSON: ${stdout.slice(0, 200)}`)); }
    });
    p.stdin.end(JSON.stringify(body));
  });
}

function parseModelJson(text) {
  const t = text.trim().replace(/^```(?:json)?\s*/i, '').replace(/\s*```$/, '');
  return JSON.parse(t);
}

let overloads = 0;
const usage = { input: 0, output: 0, calls: 0, retries: 0, cached: 0 };

async function translateChunk(code, brand, enChunk, units, cacheDir, prev) {
  const refs = prev ? referencesFor(prev, enChunk) : undefined;
  const hash = createHash('sha256').update(JSON.stringify([PROMPT_VERSION, code, brand, enChunk, refs, ...(arg('--note') ? [arg('--note')] : [])])).digest('hex').slice(0, 24);
  const file = join(cacheDir, `${hash}.json`);
  if (existsSync(file)) {
    usage.cached += 1;
    return JSON.parse(readFileSync(file, 'utf8')).flat;
  }
  const outputKeys = units.flatMap((u) => expectedKeys(u, code));
  const pluralGroups = Object.fromEntries(units.filter((u) => u.plural).map((u) => [u.id, pluralCategories(code)]));
  const user = JSON.stringify({ source: enChunk, plural_groups: pluralGroups, output_keys: outputKeys, ...(refs ? { reference: refs } : {}) });
  let lastProblems = [];
  for (let attempt = 1; attempt <= ATTEMPTS; attempt++) {
    if (attempt > 1) usage.retries += 1;
    try {
      const hint = lastProblems.length ? `\n\nYour previous answer had these problems, fix them:\n${lastProblems.slice(0, 20).join('\n')}` : '';
      const r = await ant({
        model: MODEL,
        max_tokens: 32000,
        system: [{ type: 'text', text: systemPrompt(code, brand) }],
        messages: [{ role: 'user', content: user + hint }],
      });
      usage.calls += 1;
      usage.input += r.usage?.input_tokens ?? 0;
      usage.output += r.usage?.output_tokens ?? 0;
      if (r.stop_reason === 'max_tokens') throw new Error('output cut off at max_tokens');
      const flat = parseModelJson(r.content.map((b) => b.text ?? '').join(''));
      const problems = checkFlat(enChunk, flat, code, brand);
      if (problems.length === 0) {
        writeFileSync(file, JSON.stringify({ flat, usage: r.usage }) + '\n');
        return flat;
      }
      lastProblems = problems;
      console.error(`  ${code} chunk ${hash.slice(0, 6)} attempt ${attempt}: ${problems.length} problems, e.g. ${problems[0]}`);
    } catch (e) {
      lastProblems = [String(e.message)];
      console.error(`  ${code} chunk ${hash.slice(0, 6)} attempt ${attempt}: ${e.message}`);
      if (e.overloaded) {
        // Overload is not the chunk's fault: wait (jittered, growing) and do not spend an attempt.
        attempt -= 1;
        overloads += 1;
        if (overloads > 200) throw new Error('giving up: the API keeps answering 429/529');
        await new Promise((r) => setTimeout(r, Math.min(60000, 2000 * 2 ** Math.min(overloads % 6, 5)) * (0.5 + Math.random())));
      }
    }
  }
  throw new Error(`${code}: chunk ${hash.slice(0, 6)} failed after ${ATTEMPTS} attempts: ${lastProblems[0]}`);
}

async function pool(tasks, n) {
  const results = new Array(tasks.length);
  let next = 0;
  await Promise.all(Array.from({ length: n }, async () => {
    while (next < tasks.length) {
      const i = next++;
      // One failed chunk must not abort the rest: passed chunks are cached, a rerun resumes.
      try { results[i] = await tasks[i](); } catch (e) { results[i] = { failed: e.message }; console.error(`FAILED ${e.message}`); }
    }
  }));
  return results;
}

/** One task per (locale, chunk); the caller runs all of them in a single pool. */
function localeTasks(code, brand, enFlat, prev) {
  const cacheDir = join(STATE_DIR, 'cache', code);
  mkdirSync(cacheDir, { recursive: true });
  const chunks = [];
  let cur = { units: [], n: 0 };
  for (const u of unitsOf(enFlat)) {
    if (cur.n + u.keys.length > CHUNK_KEYS && cur.units.length) { chunks.push(cur); cur = { units: [], n: 0 }; }
    cur.units.push(u);
    cur.n += u.keys.length;
  }
  if (cur.units.length) chunks.push(cur);
  return chunks.map((c) => () => {
    const enChunk = Object.fromEntries(c.units.flatMap((u) => u.keys.map((k) => [k, enFlat[k]])));
    return translateChunk(code, brand, enChunk, c.units, cacheDir, prev).then((flat) => ({ code, flat }));
  });
}

// ---------- consistency pass ----------

const CONSISTENCY_CHUNK = 300;
const ADDRESS = ['informal_singular', 'formal_polite', 'masculine_singular', 'feminine_singular', 'none'];
const GENDER = ['feminine', 'masculine', 'neutral', 'none'];

/** Caps simultaneous model calls across every locale of a consistency run. */
const gate = { limit: 12, active: 0, waiters: [] };
async function gated(fn) {
  while (gate.active >= gate.limit) await new Promise((r) => gate.waiters.push(r));
  gate.active += 1;
  try { return await fn(); } finally { gate.active -= 1; gate.waiters.shift()?.(); }
}

/** One ant call returning parsed JSON, with overload backoff. `validate` returns an error string or ''. */
async function jsonCall(body, validate, label) {
  let hint = '';
  for (let attempt = 1; attempt <= ATTEMPTS; attempt++) {
    try {
      const msgs = [{ role: 'user', content: body.user + hint }];
      const r = await gated(() => ant({ model: MODEL, max_tokens: 32000, system: [{ type: 'text', text: body.system }], messages: msgs }));
      usage.calls += 1;
      usage.input += r.usage?.input_tokens ?? 0;
      usage.output += r.usage?.output_tokens ?? 0;
      if (r.stop_reason === 'max_tokens') throw new Error('output cut off at max_tokens');
      const out = parseModelJson(r.content.map((b) => b.text ?? '').join(''));
      const err = validate(out);
      if (!err) return out;
      hint = `\n\nYour previous answer was rejected, fix it:\n${err}`;
      console.error(`  ${label} attempt ${attempt}: ${err.split('\n')[0]}`);
    } catch (e) {
      console.error(`  ${label} attempt ${attempt}: ${e.message}`);
      if (e.overloaded) {
        attempt -= 1;
        if (++overloads > 400) throw new Error('giving up: the API keeps answering 429/529');
        await new Promise((r) => setTimeout(r, Math.min(60000, 2000 * 2 ** Math.min(overloads % 6, 5)) * (0.5 + Math.random())));
      }
    }
  }
  return null;
}

const majority = (counts, labels) => {
  const ranked = Object.entries(counts).filter(([k]) => labels.includes(k) && k !== 'none').sort((a, b) => b[1] - a[1]);
  return ranked[0]?.[1] > 0 ? ranked[0][0] : 'none';
};

async function consistencyLocale(code, brand, flat, locked, enFlat) {
  const keys = Object.keys(flat).filter((k) => !locked.has(k) && (typeof flat[k] === 'string' || Array.isArray(flat[k])));
  const chunks = [];
  for (let i = 0; i < keys.length; i += CONSISTENCY_CHUNK) chunks.push(keys.slice(i, i + CONSISTENCY_CHUNK));
  const step = Math.max(1, Math.floor(keys.length / 40));
  const sample = Object.fromEntries(keys.filter((_, i) => i % step === 0).slice(0, 40).map((k) => [k, flat[k]]));
  const lang = langName(code);
  const pick = (ks) => Object.fromEntries(ks.map((k) => [k, flat[k]]));

  // Stage 1: counts per chunk, summed over the whole file.
  const tally = { address: {}, gender: {} };
  const counted = await Promise.all(chunks.map((ks, i) => jsonCall({
    system: `You analyse UI strings of a news app written in ${lang}. The assistant is called "${brand.assistant}". Return one JSON object and nothing else.`,
    user: `For these strings, count how many strings address the reader in each form: ${ADDRESS.join(', ')} ("none" = no address form visible). Also count how many strings use a grammatical gender for the assistant "${brand.assistant}" (verb or adjective agreement, pronouns): ${GENDER.join(', ')}.\nAnswer exactly {"address":{<form>:<count>},"gender":{<gender>:<count>}}.\n\n${JSON.stringify(pick(ks))}`,
  }, (o) => (o && typeof o.address === 'object' && typeof o.gender === 'object' ? '' : 'wrong shape'), `${code} count ${i}`)));
  for (const c of counted) {
    if (!c) throw new Error(`${code}: counting failed`);
    for (const [k, n] of Object.entries(c.address)) tally.address[k] = (tally.address[k] ?? 0) + Number(n);
    for (const [k, n] of Object.entries(c.gender)) tally.gender[k] = (tally.gender[k] ?? 0) + Number(n);
  }
  const register = majority(tally.address, ADDRESS);
  const gender = majority(tally.gender, GENDER);

  // Stage 2: rewrite only deviating strings.
  const changed = {};
  const dropped = [];
  const system = [
    `You proof-read UI strings of a news app in ${lang} for consistency. Return one JSON object and nothing else.`,
    `Target address form of the whole file: ${register === 'none' ? 'none decided, leave address alone' : register}. Target grammatical gender of the assistant "${brand.assistant}": ${gender === 'none' ? 'none decided, leave alone' : gender}.`,
    'Rewrite ONLY a string that (a) addresses the reader in a different form than the target, (b) gives the assistant a different grammatical gender (change only the verb or adjective agreement), or (c) contains a leaked English word in non-English text.',
    `Leave alone: "${brand.app}", "${brand.assistant}", Mera Labs B.V., URLs, emails, product names (Apple Intelligence, Google Play, iPhone, Android, App Store), and loanwords the language really uses.`,
    'Change as little as possible: same meaning, same sentence count, every {{placeholder}} intact, keep line breaks. An array value (rotating lines) stays an array of the same length.',
    `Never decline or inflect "${brand.assistant}" or "${brand.app}". Never use em dashes, en dashes, semicolons, arrows or ›.`,
    'Return {"<key>":"<full new value>"} for the changed strings only. Unchanged strings must not appear. If nothing changes return {}.',
  ].join('\n');
  await Promise.all(chunks.map(async (ks, i) => {
    const out = await jsonCall({
      system,
      user: `Typical register of this file, for context only (do not return these):\n${JSON.stringify(sample)}\n\nStrings to check:\n${JSON.stringify(pick(ks))}`,
    }, (o) => {
      if (!o || typeof o !== 'object' || Array.isArray(o)) return 'not an object';
      const bad = Object.keys(o).filter((k) => !ks.includes(k));
      if (bad.length) return `keys not in this chunk: ${bad.slice(0, 5).join(', ')}`;
      const same = Object.keys(o).filter((k) => JSON.stringify(o[k]) === JSON.stringify(flat[k]));
      if (same.length) return `unchanged strings returned: ${same.slice(0, 5).join(', ')}`;
      const probs = checkFlat(enFlat, { ...flat, ...o }, code, brand).filter((p) => Object.keys(o).some((k) => p.startsWith(`${k}:`)));
      return probs.slice(0, 20).join('\n');
    }, `${code} fix ${i}`);
    if (out) Object.assign(changed, out);
    else dropped.push(`chunk ${i}`);
  }));
  return { register, gender, tally, changed, dropped };
}

/** One locale: strings still identical to en get a real translation unless the English is the normal word in that language. */
async function identicalMain(code, dicts, brandForms) {
  const brand = brandForms[code];
  const enFlat = flatten(dicts.en);
  const flat = flatten(dicts[code]);
  const enOf = (k) => enFlat[k] ?? enFlat[k.replace(PLURAL, '_other')];
  const same = Object.fromEntries(Object.keys(flat).filter((k) => typeof flat[k] === 'string' && flat[k] === enOf(k) && /[A-Za-z]{3}/.test(flat[k].replace(/\{\{[^}]*\}\}/g, ''))).map((k) => [k, flat[k]]));
  const out = await jsonCall({
    system: [`You translate UI strings of a news app into ${langName(code)}. Return one JSON object and nothing else.`,
      'These strings are still identical to English. Translate each one into everyday UI language for this locale, short and plain like the Google Gemini app.',
      `Leave a string out of the answer when it is a brand or product name ("${brand.app}", "${brand.assistant}", Mera Protocol, iCloud, Google Drive), a code or format (JSON, iOS 16+, ABCDE-FGHJK-MNPQR…), or when the English word is the normal word people use in this language's apps (Home, Beta, FAQ, and computing or technical terms such as hash, algorithm, tag, commit, file, proxy, system, status, default, setting, feedback, tutorial, preview, mode, button, live chat). Translate only plain words and phrases a speaker would say in their own language (for example Privacy policy, Terms of use, United Kingdom, Individual, Professional, Plan, Real estate, source count, fact check counts, Support ID). Do not stretch to coin a word: when unsure, leave the key out.`,
      'Keep every {{placeholder}} exactly. Plural keys (_one, _other, ...) take the form for that CLDR category. No dashes, semicolons or arrows.',
      `Never decline or inflect "${brand.assistant}" or "${brand.app}". Return {"<key>":"<new value>"} for translated strings only.`].join('\n'),
    user: JSON.stringify(same),
  }, (o) => {
    if (!o || typeof o !== 'object' || Array.isArray(o)) return 'not an object';
    const bad = Object.keys(o).filter((k) => !(k in same) || o[k] === same[k]);
    if (bad.length) return `unknown or unchanged keys: ${bad.slice(0, 8).join(', ')}`;
    return checkFlat(enFlat, { ...flat, ...o }, code, brand).filter((p) => Object.keys(o).some((k) => p.startsWith(`${k}:`))).slice(0, 20).join('\n');
  }, `${code} identical`);
  if (!out) throw new Error(`${code}: identical pass failed`);
  const review = resolve(arg('--review') ?? join(STATE_DIR, 'review'));
  writeFileSync(join(review, `identical-${code}-fragment.json`), JSON.stringify({ [code]: nest(out) }, null, 2) + '\n');
  console.log(`${code}: ${Object.keys(same).length} identical to en, ${Object.keys(out).length} retranslated; tokens ${usage.input} in, ${usage.output} out`);
  for (const k of Object.keys(out)) console.log(`  ${k}: ${JSON.stringify(same[k])} -> ${JSON.stringify(out[k])}`);
}

async function consistencyMain(locales, dicts, brandForms) {
  const review = resolve(arg('--review') ?? join(STATE_DIR, 'review'));
  mkdirSync(review, { recursive: true });
  const lockedFlat = arg('--locked') ? JSON.parse(readFileSync(resolve(arg('--locked')), 'utf8')) : {};
  const enFlat = flatten(dicts.en);
  const started = Date.now();
  const results = {};
  const pending = [...locales];
  gate.limit = Number(arg('--concurrency') ?? 12);
  await Promise.all(pending.map(async (code) => {
    try {
      const flat = flatten(dicts[code]);
      results[code] = await consistencyLocale(code, brandForms[code], flat, new Set(Object.keys(lockedFlat[code] ?? {})), enFlat);
      console.log(`${code}: register ${results[code].register}, Mera ${results[code].gender}, ${Object.keys(results[code].changed).length} changed${results[code].dropped.length ? `, DROPPED ${results[code].dropped.join(' ')}` : ''}`);
    } catch (e) { console.error(`FAILED ${code}: ${e.message}`); results[code] = { failed: e.message, changed: {} }; }
  }));
  const sorted = [...locales].sort();
  writeFileSync(join(review, 'consistency-fragment.json'), JSON.stringify(Object.fromEntries(sorted.filter((c) => Object.keys(results[c].changed).length).map((c) => [c, nest(results[c].changed)])), null, 2) + '\n');
  writeFileSync(join(review, 'register.json'), JSON.stringify(Object.fromEntries(sorted.map((c) => [c, { register: results[c].register, meraGender: results[c].gender, changed: Object.keys(results[c].changed).length, counts: results[c].tally, dropped: results[c].dropped, failed: results[c].failed }])), null, 2) + '\n');
  const lines = [];
  for (const c of sorted) {
    lines.push(`== ${c}: register ${results[c].register}, Mera ${results[c].gender}, ${Object.keys(results[c].changed).length} changed`);
    for (const k of Object.keys(results[c].changed).slice(0, 3)) {
      lines.push(`  ${k}\n    - ${JSON.stringify(flatten(dicts[c])[k])}\n    + ${JSON.stringify(results[c].changed[k])}`);
    }
  }
  writeFileSync(join(review, 'consistency-report.txt'), lines.join('\n') + '\n');
  console.log(`tokens: ${usage.input} in, ${usage.output} out; ${usage.calls} calls; ${((Date.now() - started) / 1000).toFixed(0)}s`);
  process.exit(sorted.some((c) => results[c].failed || results[c].dropped?.length) ? 1 : 0);
}

// ---------- CLI ----------

function arg(name) {
  const i = process.argv.indexOf(name);
  return i === -1 ? undefined : process.argv[i + 1];
}

function readDictionaries() {
  return Object.fromEntries(readdirSync(LOCALES_DIR)
    .filter((f) => f.endsWith('.json') && !f.startsWith('_'))
    .sort()
    .map((f) => [f.replace(/\.json$/, ''), JSON.parse(readFileSync(join(LOCALES_DIR, f), 'utf8'))]));
}

function readBrandForms() {
  const file = resolve(arg('--brands') ?? join(STATE_DIR, 'brand-forms.json'));
  if (!existsSync(file)) throw new Error(`${file} is missing`);
  return JSON.parse(readFileSync(file, 'utf8'));
}

function report(results) {
  let bad = 0;
  for (const [code, problems] of Object.entries(results)) {
    if (problems.length) {
      bad += problems.length;
      console.error(`CHECK FAIL ${code}: ${problems.length} problems`);
      for (const p of problems.slice(0, 30)) console.error(`  ${p}`);
    } else console.log(`CHECK OK ${code}`);
  }
  return bad;
}

async function main() {
  const locales = (arg('--locales') ?? '').split(',').filter(Boolean);
  if (!locales.length) { console.error('--locales is required'); process.exit(2); }
  const dicts = readDictionaries();
  const brandForms = readBrandForms();

  if (process.argv.includes('--identical')) return identicalMain(locales[0], dicts, brandForms);
  if (process.argv.includes('--consistency')) return consistencyMain(locales, dicts, brandForms);

  if (process.argv.includes('--verify')) {
    const fragment = JSON.parse(readFileSync(resolve(arg('--verify')), 'utf8'));
    const enNested = arg('--en') ? JSON.parse(readFileSync(resolve(arg('--en')), 'utf8')) : dicts.en;
    process.exit(report(checkFragment(fragment, enNested, locales, brandForms)) ? 1 : 0);
  }

  const src = process.argv.includes('--all') ? undefined : process.argv[2];
  if (!src && !process.argv.includes('--all')) { console.error('give an English fragment file or --all'); process.exit(2); }
  const enInput = src ? JSON.parse(readFileSync(resolve(src), 'utf8')) : dicts.en;
  const enNested = enInput.en && typeof enInput.en === 'object' ? enInput.en : enInput;
  delete enNested._comment;
  const enFlat = flatten(enNested);
  for (const c of locales) {
    if (!(c in dicts)) throw new Error(`${c} has no dictionary file`);
    if (!brandForms[c]) throw new Error(`no brand form for ${c}`);
  }

  // --previous <git rev>: each locale's dictionary at that rev is passed as reference wording.
  const rev = arg('--previous');
  const previousFor = (c) => rev ? flatten(JSON.parse(execFileSync('git', ['show', `${rev}:lib/locales/${c}.json`], { maxBuffer: 1 << 28 }).toString())) : undefined;
  const started = Date.now();
  console.log(`translating ${Object.keys(enFlat).length} keys into ${locales.join(', ')} with ${MODEL}`);
  // The splicer compares leaves by reference, so an array already on disk would read as a collision:
  // existing dictionaries go in without their array values (they stay on disk untouched).
  const noArrays = (o) => Object.fromEntries(Object.entries(o).filter(([, v]) => !Array.isArray(v)).map(([k, v]) => [k, v && typeof v === 'object' ? noArrays(v) : v]));
  const fragment = Object.fromEntries(Object.entries(dicts).map(([c, d]) => [c, noArrays(d)]));
  const merge = (d, s) => { for (const [k, v] of Object.entries(s)) typeof v === 'object' ? merge(d[k] ??= {}, v) : (d[k] = v); };
  merge(fragment.en, noArrays(enNested));
  const concurrency = Number(arg('--concurrency') ?? DEFAULT_CONCURRENCY);
  const done = await pool(locales.flatMap((c) => localeTasks(c, brandForms[c], enFlat, previousFor(c))), concurrency);
  const failed = done.filter((d) => d.failed);
  if (failed.length) { console.error(`${failed.length} chunks failed; rerun resumes from the cache`); process.exit(2); }
  for (const c of locales) fragment[c] = nest(Object.assign({}, ...done.filter((d) => d.code === c).map((d) => d.flat)));

  const out = resolve(arg('--out') ?? join(STATE_DIR, `fragment-${locales.join('-')}.json`));
  mkdirSync(dirname(out), { recursive: true });
  writeFileSync(out, JSON.stringify(fragment, null, 2) + '\n');
  console.log(`wrote ${out}`);
  console.log(`tokens: ${usage.input} in, ${usage.output} out; ${usage.calls} calls, ${usage.retries} retries, ${usage.cached} cached chunks, ${overloads} overload waits; ${((Date.now() - started) / 1000).toFixed(0)}s`);
  process.exit(report(checkFragment(fragment, enNested, locales, brandForms)) ? 1 : 0);
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  main().catch((e) => { console.error(e.message); process.exit(1); });
}
