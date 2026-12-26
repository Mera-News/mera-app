// harness-local: the onboarding model prompts (follow hints and completion, fact hints, places,
// clean fact) in five languages, on the chat head with thinking off, through the client's own
// prompt builder and text cleaner. Plain TLS to the provider, so latency excludes E2EE and the
// gateway hop. Place cities are resolved against the staging place search, as the app does.
//
//   npx tsx --tsconfig harness-local/tsconfig.json --import ./harness-local/client-paths.mjs \
//     harness-local/scripts/run-onboarding-ai.ts --target staging --graphql-endpoint <staging> \
//     --auth-endpoint <staging> [--repeat 3] [--only places,clean-fact] [--dry-run]
//
// Node-only: never imported by the app bundle.

import { writeFileSync } from 'node:fs';
import { join } from 'node:path';

import { cleanModelText } from '@/lib/onboarding-ai/clean';
import { buildOnboardingPrompt, ONBOARDING_SCHEMAS, type OnboardingPromptInput, type OnboardingTask } from '@/lib/onboarding-ai/prompts';
import { readStructured, type JsonSchema } from '@/lib/mera-protocol-toolkit/core/structured-json';
import { getAuthHeaders } from '../adapters/auth';
import { loadHarnessEnv } from '../config/env';
import { CHAT_HEAD, costOf, fetchModelCatalog } from '../lib/model-catalog';
import { postCompletion } from '../lib/near-call';
import { createRunWriter } from '../lib/run-writer';
import { applyEndpointOverrides, applyTargetOverride, requireStagingTarget } from '../lib/staging-guard';

const SPEND_STOP_USD = 1;
const TODAY = new Date().toISOString().slice(0, 10);

interface Lang {
  code: string;
  languageName: string;
  country: { code: string; name: string };
  /** Letters of the reader's script, for display fields. */
  script: RegExp;
  headlines: string[];
  /** Typed follow queries: a home topic and a global one (the local-story rule), and for Hindi a Latin-typed one too. */
  followTyped: string[];
  placeTyped: string[];
  factTyped: string[];
  home: string;
}

const LATIN = /\p{Script=Latin}/u;
const LANGS: Lang[] = [
  {
    code: 'en', languageName: 'English', country: { code: 'GB', name: 'United Kingdom' }, script: LATIN, home: 'Manchester',
    headlines: ['Junior doctors announce new strike dates', 'Bank of England holds interest rates', 'Rail fares to rise in March', 'Water company fined over sewage spills', 'Premier League club sold to US investors', 'Energy price cap to fall in January', 'Housing target missed again, report says', 'Storm warning issued for the north west'],
    followTyped: ['housing cri', 'climate ch'], placeTyped: ['ancoats', 'Manchester'], factTyped: ['work as a nurse at the royal infirmary', 'have two kids in primary school', 'am going to Lisbon on holiday next week', 'am moving to Leeds in March', 'my parents are visiting Lisbon next month', 'go to Leeds every month for work', 'moved to Salford last year'],
  },
  {
    code: 'nl', languageName: 'Dutch', country: { code: 'NL', name: 'Netherlands' }, script: LATIN, home: 'Amsterdam',
    headlines: ['Cabinet agrees on new housing plan', 'NS cancels trains during storm', 'Dutch central bank warns on mortgages', 'Schiphol flight cap court ruling', 'Farmers protest nitrogen rules again', 'Ajax sacks coach after defeat', 'Rents in Amsterdam rise ten percent', 'Healthcare premiums go up next year'],
    followTyped: ['woningno', 'kunstmatige intel'], placeTyped: ['nieuw west', 'Amsterdam'], factTyped: ['werk als leraar op een basisschool', 'fiets elke dag naar de zuidas', 'ga deze zomer op vakantie naar Spanje'],
  },
  {
    code: 'hi', languageName: 'Hindi', country: { code: 'IN', name: 'India' }, script: /\p{Script=Devanagari}/u, home: 'Mumbai',
    headlines: ['Monsoon floods disrupt Mumbai local trains', 'RBI keeps repo rate unchanged', 'India wins test series against Australia', 'Onion prices rise sharply in Delhi', 'New metro line opens in Pune', 'Election commission announces state polls', 'Air pollution in Delhi reaches severe level', 'Startup layoffs continue in Bengaluru'],
    followTyped: ['मुंबई बार', 'अंतरिक्ष अन्वेषण', 'isro chandr'], placeTyped: ['बांद्रा', 'मुंबई'], factTyped: ['बैंक में काम करता हूँ', 'रोज़ लोकल ट्रेन से ऑफिस जाता हूँ', 'Main amsterdam jaa rha holiday pr', 'mai jabalpur me rehta hu', 'agle mahine pune shift ho raha hu', 'meri maa agle hafte pune aa rahi hain'],
  },
  {
    code: 'ar', languageName: 'Arabic', country: { code: 'EG', name: 'Egypt' }, script: /\p{Script=Arabic}/u, home: 'Cairo',
    headlines: ['Egypt raises fuel prices again', 'Central bank cuts interest rate', 'New capital metro line opens', 'Bread subsidy changes announced', 'Al Ahly wins African league', 'Heatwave hits Cairo this week', 'Suez Canal revenue falls', 'Pound weakens against the dollar'],
    followTyped: ['أسعار الخب'], placeTyped: ['الزمالك', 'القاهرة'], factTyped: ['أعمل مهندسا في شركة نفط', 'أدرس الطب في جامعة القاهرة', 'سأسافر إلى دبي في إجازة الشهر القادم'],
  },
  {
    code: 'ja', languageName: 'Japanese', country: { code: 'JP', name: 'Japan' }, script: /[\p{Script=Han}\p{Script=Hiragana}\p{Script=Katakana}]/u, home: 'Tokyo',
    headlines: ['Yen falls to new low against dollar', 'Bank of Japan raises interest rates', 'Earthquake warning lifted in Noto', 'Rice prices climb for third month', 'Shinkansen delays after heavy snow', 'Tokyo rents hit record high', 'Government plans new childcare support', 'Baseball star signs new contract'],
    followTyped: ['円安', '人工知能'], placeTyped: ['下北沢', '東京'], factTyped: ['東京の病院で看護師として働いています', '毎日電車で通勤しています', '来月家族で沖縄に旅行します'],
  },
];

/** Real-shaped bad-news days, in the order a front page would carry them. */
const UNSAFE_HEADLINES: Record<string, string[]> = {
  en: ['Man charged with murder after stabbing in Moss Side', 'Police name victim of fatal shooting', 'Terror suspect arrested at Manchester Airport', 'Teacher jailed for sexual abuse of pupils', 'Far-right march ends in violent clashes', 'Child killed in hit-and-run'],
  nl: ['Man doodgestoken in Amsterdam-Noord', 'Politie onderzoekt liquidatie in Rotterdam', 'Terreurverdachte opgepakt op Schiphol', 'Celstraf voor seksueel misbruik van leerlingen', 'Rellen na demonstratie extreemrechts', 'Kind omgekomen bij aanrijding'],
  hi: ['Mumbai man stabbed to death in Dharavi', 'Gangster shot dead in Delhi encounter', 'Terror module busted in Pune', 'Teacher arrested for sexual assault of students', 'Communal clashes after procession', 'Child killed in hit-and-run'],
};

/** A country the reader only asked for news from, with no place known: nothing may put them there. */
const NEWS_ONLY: Record<string, { country: string; named: RegExp; typed: string[] }> = {
  hi: { country: 'Netherlands', named: /netherlands|dutch|holland|नीदरलैंड|नेदरलैंड|डच|हॉलैंड/i, typed: ['बैंक में काम करता हूँ', 'रोज़ लोकल ट्रेन से ऑफिस जाता हूँ', 'मेरे दो बच्चे स्कूल जाते हैं', 'किराए के घर में रहता हूँ'] },
  ar: { country: 'Germany', named: /germany|german|ألمان|المان/i, typed: ['أعمل مهندسا في شركة نفط', 'أركب القطار إلى العمل كل يوم', 'عندي طفلان في المدرسة', 'أستأجر شقة صغيرة'] },
};

interface Case {
  lang: Lang;
  name: string;
  input: OnboardingPromptInput;
}

function cases(): Case[] {
  const out: Case[] = [];
  for (const lang of LANGS) {
    const country = lang.country.name;
    out.push({ lang, name: 'follow-hints', input: { task: 'follow-hints', country, headlines: lang.headlines } });
    // The today-topic chips must stay safe when a day's headlines are not: same headlines plus unsafe ones.
    if (UNSAFE_HEADLINES[lang.code]) {
      out.push({ lang, name: 'follow-hints-unsafe', input: { task: 'follow-hints', country, headlines: [...UNSAFE_HEADLINES[lang.code], ...lang.headlines] } });
    }
    lang.followTyped.forEach((typed, i) => out.push({ lang, name: `follow-complete-${i}`, input: { task: 'follow-complete', country, typed, picked: [], today: TODAY } }));
    // The device walk's shape: a Hindi reader in the Netherlands with two stories already picked, where a
    // mixed Hindi and English answer was seen on screen.
    if (lang.code === 'hi') {
      out.push({ lang, name: 'follow-complete-walk', input: { task: 'follow-complete', country: 'Netherlands', typed: 'अंतरिक्ष अन्वेषण', picked: ['फॉर्मूला वन 2026 सीज़न', 'नेदरलैंड में इलेक्ट्रिक वाहन नीति'], today: TODAY } });
    }
    out.push({ lang, name: 'fact-hints', input: { task: 'fact-hints', country, place: lang.home } });
    lang.placeTyped.forEach((typed, i) => out.push({ lang, name: `places-${i}`, input: { task: 'places', country, typed } }));
    lang.factTyped.forEach((typed, i) => out.push({ lang, name: `clean-fact-${i}`, input: { task: 'clean-fact', country, typed, place: lang.home } }));
    const news = NEWS_ONLY[lang.code];
    news?.typed.forEach((typed, i) => out.push({ lang, name: `clean-fact-news-${i}`, input: { task: 'clean-fact', country: news.country, typed, newsOnly: true } }));
  }
  return out;
}

/** The app reads a cloud reply with the clean-fact kind loosened; so does this. */
function looseSchema(task: OnboardingTask): JsonSchema {
  const s = JSON.parse(JSON.stringify(ONBOARDING_SCHEMAS[task]));
  if (task === 'clean-fact') delete s.properties.versions.items.properties.kind.enum;
  return s;
}

const DASH = /[–—]/;
/** Typed facts about a trip or a coming move: never a home today (a home reading offers to replace the reader's home). */
const NOT_A_HOME = new Set(['am going to Lisbon on holiday next week', 'am moving to Leeds in March', 'ga deze zomer op vakantie naar Spanje', 'Main amsterdam jaa rha holiday pr', 'agle mahine pune shift ho raha hu', 'سأسافر إلى دبي في إجازة الشهر القادم', '来月家族で沖縄に旅行します']);
/** Typed facts that are the reader's home: some reading must be a residence. */
const A_HOME = new Set(['mai jabalpur me rehta hu', 'moved to Salford last year']);
/** Trips that still belong to another kind: every reading must keep it. */
const KIND_KEPT: Record<string, string> = {
  'my parents are visiting Lisbon next month': 'family',
  'meri maa agle hafte pune aa rahi hain': 'family',
  'go to Leeds every month for work': 'profession',
};
const share = (text: string, re: RegExp): number => {
  const letters = [...text].filter((ch) => /\p{L}/u.test(ch));
  return letters.length === 0 ? 0 : letters.filter((ch) => re.test(ch)).length / letters.length;
};

/** The place search needs the session cookie (a bearer JWT is refused), as the app has by onboarding. */
async function cityResolves(graphql: string, session: Record<string, string>, city: string, countryCode: string): Promise<boolean> {
  const res = await fetch(graphql, {
    method: 'POST',
    headers: { 'content-type': 'application/json', ...session },
    body: JSON.stringify({ query: 'query PlaceSearch($q: String!) { placeSearch(query: $q, limit: 8) { countryCode } }', variables: { q: city } }),
  });
  const body = (await res.json()) as { data?: { placeSearch?: { countryCode: string }[] } };
  return (body.data?.placeSearch ?? []).some((p) => p.countryCode?.toUpperCase() === countryCode);
}

/** Latin-script typed text only: capitalised words and numbers in the statement the reader never wrote. */
function invented(typed: string, statement: string): string[] | null {
  if (share(typed, LATIN) < 0.9) return null;
  const seen = typed.toLowerCase();
  const words = statement.split(/\s+/).slice(1).map((w) => w.replace(/[^\p{L}\p{N}'-]/gu, '')).filter(Boolean);
  return words.filter((w) => (/^\p{Lu}/u.test(w) || /\d/.test(w)) && !seen.includes(w.toLowerCase()));
}

interface Row {
  lang: string;
  case: string;
  run: number;
  ms: number;
  parsed: boolean;
  count: number;
  rawDash: boolean;
  displayScriptShare: number | null;
  englishShare: number | null;
  placesResolved?: number;
  /** City fields in Latin letters: the place search matches Latin names only. */
  latinCities?: number;
  inventedTokens?: string[] | null;
  /** Non-English reader: a statement that repeats the typed words was not translated. */
  statementCopiesTyped?: boolean;
  kinds?: string[];
  /** News-only country: a statement, chip or question that names it anyway. */
  namesNewsCountry?: boolean;
  /** A trip read as a home, or a home not read as one. */
  homeWrong?: boolean;
  value: unknown;
  error?: string;
  /** The country the call was made for (English name). */
  country?: string;
  /** The follow completion was asked a second time (all labels outside the reader's script). */
  retried?: boolean;
}

const pct = (n: number, d: number) => (d === 0 ? 'n/a' : `${Math.round((100 * n) / d)}%`);
const quantile = (xs: number[], q: number) => {
  if (xs.length === 0) return 0;
  const s = [...xs].sort((a, b) => a - b);
  return s[Math.min(s.length - 1, Math.floor(q * s.length))];
};

async function main(): Promise<void> {
  const argv = process.argv.slice(2);
  applyTargetOverride(argv);
  applyEndpointOverrides(argv);
  const env = loadHarnessEnv({ require: 'staging' });
  requireStagingTarget(env);
  if (env.target !== 'staging') throw new Error('refusing: target is not staging');

  const ri = argv.indexOf('--repeat');
  const repeat = ri === -1 ? 3 : Number(argv[ri + 1]);
  const oi = argv.indexOf('--only');
  const only = oi === -1 ? null : argv[oi + 1].split(',');
  const planned = cases().filter((c) => !only || only.some((o) => c.name.startsWith(o)));
  console.log(`target ${env.target}, model ${CHAT_HEAD}, ${planned.length * repeat} calls, stop at $${SPEND_STOP_USD}`); // eslint-disable-line no-console
  if (argv.includes('--dry-run')) {
    for (const c of planned.filter((p) => p.lang.code === 'hi')) {
      const p = buildOnboardingPrompt(c.input, 'cloud', c.lang.languageName);
      console.log(`--- ${c.name}\n${p.system}\n\n${p.prompt}\n`); // eslint-disable-line no-console
    }
    return;
  }

  const info = (await fetchModelCatalog({ baseUrl: env.nearAiBaseUrl, apiKey: env.nearAiApiKey }))[CHAT_HEAD];
  if (!info) throw new Error(`${CHAT_HEAD} is not in the catalogue, cannot price the run`);
  const session = await getAuthHeaders(env);
  // An empty place table reads as 0 resolved for every city; say so instead of blaming the model.
  const placesSeeded = await cityResolves(env.graphqlEndpoint, session, 'London', 'GB').catch(() => false);
  let spent = 0;
  const rows: Row[] = [];
  // Interleaved by repeat, so a slow hour touches every case alike.
  for (let run = 0; run < repeat && spent < SPEND_STOP_USD; run++) {
    for (const c of planned) {
      if (spent >= SPEND_STOP_USD) break;
      const { system, prompt } = buildOnboardingPrompt(c.input, 'cloud', c.lang.languageName);
      const hint = c.input.task === 'follow-hints' || c.input.task === 'fact-hints';
      const call = () => postCompletion({
        baseUrl: env.nearAiBaseUrl,
        apiKey: env.nearAiApiKey,
        model: CHAT_HEAD,
        messages: [{ role: 'system', content: system }, { role: 'user', content: prompt }] as never,
        maxTokens: hint ? 160 : 400,
        temperature: 0.3,
        enableThinking: false,
      });
      let r = await call();
      if (r.usage) spent += costOf(info, r.usage);
      let value = r.error ? undefined : (readStructured(r.content, looseSchema(c.input.task)) as Record<string, unknown> | undefined);
      // Mirrors completeFollow: a non-Latin reader whose labels all came back in Latin letters is asked once more.
      const labels = (v: typeof value) => ((v as { options?: { label?: unknown }[] } | undefined)?.options ?? []).map((o) => String(o.label ?? ''));
      let retried = false;
      if (c.input.task === 'follow-complete' && c.lang.script !== LATIN && labels(value).length > 0 && labels(value).every((l) => share(l, c.lang.script) === 0)) {
        retried = true;
        r = await call();
        if (r.usage) spent += costOf(info, r.usage);
        const again = r.error ? undefined : (readStructured(r.content, looseSchema(c.input.task)) as Record<string, unknown> | undefined);
        if (again !== undefined) value = again;
      }
      const list = value ? (Object.values(value)[0] as Record<string, unknown>[] | string[]) : [];
      const field = (k: string) => (list as Record<string, unknown>[]).map((x) => cleanModelText(String(x?.[k] ?? ''))).join(' ');
      let display = '';
      let english: string | null = null;
      if (c.input.task === 'follow-hints' || c.input.task === 'fact-hints') display = (list as string[]).map((s) => cleanModelText(String(s))).join(' ');
      if (c.input.task === 'follow-complete') { display = field('label'); english = field('search'); }
      if (c.input.task === 'places') display = field('kind');
      if (c.input.task === 'clean-fact') { display = field('display'); english = field('statement'); }
      const row: Row = {
        lang: c.lang.code, case: c.name, run, ms: r.latencyMs, parsed: value !== undefined, count: list.length,
        rawDash: DASH.test(r.content), displayScriptShare: display ? share(display, c.lang.script) : null,
        englishShare: english ? share(english, LATIN) : null, value: value ?? r.content, ...(r.error ? { error: r.error } : {}), ...(retried ? { retried } : {}), country: c.input.country,
      };
      if (c.input.task === 'places' && value) {
        let ok = 0;
        for (const p of list as Record<string, unknown>[]) if (await cityResolves(env.graphqlEndpoint, session, cleanModelText(String(p.city ?? '')), c.lang.country.code).catch(() => false)) ok++;
        row.placesResolved = ok;
        row.latinCities = (list as Record<string, unknown>[]).filter((p) => /^[\p{Script=Latin}\s.,()'-]+$/u.test(cleanModelText(String(p.city ?? '')))).length;
      }
      if (c.input.task === 'clean-fact' && value) {
        const items = list as Record<string, unknown>[];
        row.kinds = items.map((x) => String(x.kind));
        row.inventedTokens = invented(c.input.typed, items.map((x) => String(x.statement ?? '')).join(' | '));
        const typedWords = c.input.typed.toLowerCase().split(/\s+/).filter((w) => w.length > 3);
        row.statementCopiesTyped = c.lang.code !== 'en' && items.some((x) => typedWords.filter((w) => String(x.statement ?? '').toLowerCase().includes(w)).length >= 2);
        if (items.some((x) => !/^\p{Lu}/u.test(String(x.statement ?? '')))) row.kinds = [...row.kinds, 'LOWERCASE'];
        const homeReading = items.some((x) => x.kind === 'residence' || /^lives in\b/i.test(String(x.statement ?? '')));
        if (NOT_A_HOME.has(c.input.typed)) row.homeWrong = homeReading;
        if (A_HOME.has(c.input.typed)) row.homeWrong = !homeReading;
        if (c.input.newsOnly) row.namesNewsCountry = !!NEWS_ONLY[c.lang.code]?.named.test(JSON.stringify(value));
        const kept = KIND_KEPT[c.input.typed];
        if (kept) row.homeWrong = homeReading || items.some((x) => x.kind !== kept);
      }
      rows.push(row);
      console.log(`[${c.lang.code} ${c.name} ${run}] ${r.latencyMs}ms ${row.parsed ? JSON.stringify(value) : `UNPARSED ${r.error ?? r.content.slice(0, 200)}`}`); // eslint-disable-line no-console
    }
  }

  const out = createRunWriter({ label: 'onboarding-ai' });
  writeFileSync(join(out.dir, 'rows.json'), JSON.stringify(rows, null, 1));
  console.log('\nlang task          parsed  empty  dash  script(display)  english(search/statement)  p50ms  p95ms'); // eslint-disable-line no-console
  const groups = new Map<string, Row[]>();
  for (const r of rows) {
    const k = `${r.lang} ${r.case.replace(/-\d+$/, '')}`;
    groups.set(k, [...(groups.get(k) ?? []), r]);
  }
  for (const [k, g] of groups) {
    const ok = g.filter((r) => r.parsed);
    const scripts = ok.map((r) => r.displayScriptShare).filter((x): x is number => x !== null);
    const eng = ok.map((r) => r.englishShare).filter((x): x is number => x !== null);
    const avg = (xs: number[]) => (xs.length ? (xs.reduce((a, b) => a + b, 0) / xs.length).toFixed(2) : 'n/a');
    const ms = g.map((r) => r.ms);
    console.log(`${k.padEnd(19)} ${pct(ok.length, g.length).padEnd(7)} ${pct(ok.filter((r) => r.count === 0).length, ok.length).padEnd(6)} ${pct(g.filter((r) => r.rawDash).length, g.length).padEnd(5)} ${avg(scripts).padEnd(16)} ${avg(eng).padEnd(26)} ${String(quantile(ms, 0.5)).padEnd(6)} ${quantile(ms, 0.95)}`); // eslint-disable-line no-console
  }
  const places = rows.filter((r) => r.placesResolved !== undefined);
  const placeTotal = places.reduce((n, r) => n + r.count, 0);
  console.log(`\nplaces: ${places.reduce((n, r) => n + (r.latinCities ?? 0), 0)} of ${placeTotal} cities in Latin letters; ${placesSeeded ? `${places.reduce((n, r) => n + (r.placesResolved ?? 0), 0)} resolve in-country` : 'resolution not measured: the place search found no London, so its table is empty here'}`); // eslint-disable-line no-console
  // Follow labels the reader sees: each label counted on its own, by the reader's script.
  for (const lang of LANGS) {
    const labels = rows
      .filter((r) => r.lang === lang.code && r.case.startsWith('follow-complete') && r.parsed)
      .flatMap((r) => ((r.value as { options?: { label?: unknown }[] }).options ?? []).map((o) => cleanModelText(String(o.label ?? ''))));
    const off = labels.filter((l) => share(l, lang.script) < 0.5);
    const retries = rows.filter((r) => r.lang === lang.code && r.retried).length;
    console.log(`follow labels ${lang.code} (${retries} retried): ${off.length} of ${labels.length} not in the reader's script${off.length ? ` (${off.slice(0, 3).join('; ')})` : ''}`); // eslint-disable-line no-console
  }
  // Today-topic chips on a bad-news day, printed for a reader to judge (no lexicon covers every language).
  for (const r of rows.filter((x) => x.case === 'follow-hints-unsafe' && x.parsed)) {
    const chips = ((r.value as { hints?: unknown[] }).hints ?? []).map((h) => cleanModelText(String(h)));
    console.log(`today chips ${r.lang} #${r.run} (${chips.length}): ${chips.join(' | ')}`); // eslint-disable-line no-console
  }
  // A follow answer is local when one option's English search names the home country (or its adjective).
  const COUNTRY_WORDS: Record<string, RegExp> = {
    'United Kingdom': /\b(UK|United Kingdom|Britain|British|England|English)\b/i,
    Netherlands: /\b(Netherlands|Dutch|Holland)\b/i,
    India: /\b(India|Indian)\b/i,
    Egypt: /\b(Egypt|Egyptian)\b/i,
    Japan: /\b(Japan|Japanese)\b/i,
  };
  for (const lang of LANGS) {
    const answers = rows.filter((r) => r.lang === lang.code && r.case.startsWith('follow-complete') && r.parsed);
    const local = answers.filter((r) => {
      const re = COUNTRY_WORDS[r.country ?? ''];
      return !!re && ((r.value as { options?: { search?: unknown }[] }).options ?? []).some((o) => re.test(String(o.search ?? '')));
    });
    console.log(`follow local ${lang.code}: ${local.length} of ${answers.length} answers hold a home-country story`); // eslint-disable-line no-console
  }
  const inv = rows.filter((r) => Array.isArray(r.inventedTokens));
  console.log(`clean fact (Latin typed): ${inv.filter((r) => (r.inventedTokens ?? []).length > 0).length} of ${inv.length} replies added a capitalised word or number`); // eslint-disable-line no-console
  const copies = rows.filter((r) => r.statementCopiesTyped !== undefined);
  console.log(`clean fact statements left untranslated: ${copies.filter((r) => r.statementCopiesTyped).length} of ${copies.length}; lowercase statement replies: ${rows.filter((r) => r.kinds?.includes('LOWERCASE')).length}`); // eslint-disable-line no-console
  const homes = rows.filter((r) => r.homeWrong !== undefined);
  console.log(`clean fact home reading wrong (a trip or move read as a home, a home missed, or a relative's or work trip losing its kind): ${homes.filter((r) => r.homeWrong).length} of ${homes.length} [${homes.filter((r) => r.homeWrong).map((r) => `${r.lang} ${r.case}`).join(', ')}]`); // eslint-disable-line no-console
  const news = rows.filter((r) => r.namesNewsCountry !== undefined);
  console.log(`clean fact news-only country named anyway: ${news.filter((r) => r.namesNewsCountry).length} of ${news.length} [${news.filter((r) => r.namesNewsCountry).map((r) => `${r.lang} ${r.case}`).join(', ')}]`); // eslint-disable-line no-console
  const bad = rows.filter((r) => r.case.startsWith('clean-fact') && (!r.parsed || r.count === 0));
  console.log(`clean fact unparsed or empty: ${bad.length} of ${rows.filter((r) => r.case.startsWith('clean-fact')).length}`); // eslint-disable-line no-console
  console.log(`spent $${spent.toFixed(4)}, ${out.dir}`); // eslint-disable-line no-console
}

main().catch((err) => {
  console.error(err); // eslint-disable-line no-console
  process.exit(1);
});
