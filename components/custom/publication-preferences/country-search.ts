import { getCountryName } from '@/lib/algorithms/country-utils';
import countries from 'i18n-iso-countries';

// Static requires so Metro bundles them; each file registers on first use only. Keyed by the APP language
// code (useAppLanguage: 'pt', 'zh-Hans', 'zh-Hant'), not the dictionary file name ('pt-BR', 'zh-CN', 'zh-TW').
// eo, gu, ht, kn, te and tl have no list in the library: country names stay English there.
// zh-Hant: the library has no Traditional list, so zh-hant-countries.json was generated once from Node's ICU
// (Intl.DisplayNames 'zh-Hant-TW', the library's alpha-2 codes). Regenerate it the same way if codes change.
const LOCALE_FILES: Readonly<Record<string, { file: string; load: () => unknown }>> = {
    af: { file: 'af', load: () => require('i18n-iso-countries/langs/af.json') },
    ar: { file: 'ar', load: () => require('i18n-iso-countries/langs/ar.json') },
    be: { file: 'be', load: () => require('i18n-iso-countries/langs/be.json') },
    bg: { file: 'bg', load: () => require('i18n-iso-countries/langs/bg.json') },
    bn: { file: 'bn', load: () => require('i18n-iso-countries/langs/bn.json') },
    ca: { file: 'ca', load: () => require('i18n-iso-countries/langs/ca.json') },
    cs: { file: 'cs', load: () => require('i18n-iso-countries/langs/cs.json') },
    cy: { file: 'cy', load: () => require('i18n-iso-countries/langs/cy.json') },
    da: { file: 'da', load: () => require('i18n-iso-countries/langs/da.json') },
    de: { file: 'de', load: () => require('i18n-iso-countries/langs/de.json') },
    el: { file: 'el', load: () => require('i18n-iso-countries/langs/el.json') },
    es: { file: 'es', load: () => require('i18n-iso-countries/langs/es.json') },
    et: { file: 'et', load: () => require('i18n-iso-countries/langs/et.json') },
    fa: { file: 'fa', load: () => require('i18n-iso-countries/langs/fa.json') },
    fi: { file: 'fi', load: () => require('i18n-iso-countries/langs/fi.json') },
    fr: { file: 'fr', load: () => require('i18n-iso-countries/langs/fr.json') },
    ga: { file: 'ga', load: () => require('i18n-iso-countries/langs/ga.json') },
    gl: { file: 'gl', load: () => require('i18n-iso-countries/langs/gl.json') },
    he: { file: 'he', load: () => require('i18n-iso-countries/langs/he.json') },
    hi: { file: 'hi', load: () => require('i18n-iso-countries/langs/hi.json') },
    hr: { file: 'hr', load: () => require('i18n-iso-countries/langs/hr.json') },
    hu: { file: 'hu', load: () => require('i18n-iso-countries/langs/hu.json') },
    id: { file: 'id', load: () => require('i18n-iso-countries/langs/id.json') },
    is: { file: 'is', load: () => require('i18n-iso-countries/langs/is.json') },
    it: { file: 'it', load: () => require('i18n-iso-countries/langs/it.json') },
    ja: { file: 'ja', load: () => require('i18n-iso-countries/langs/ja.json') },
    ka: { file: 'ka', load: () => require('i18n-iso-countries/langs/ka.json') },
    ko: { file: 'ko', load: () => require('i18n-iso-countries/langs/ko.json') },
    lt: { file: 'lt', load: () => require('i18n-iso-countries/langs/lt.json') },
    lv: { file: 'lv', load: () => require('i18n-iso-countries/langs/lv.json') },
    mk: { file: 'mk', load: () => require('i18n-iso-countries/langs/mk.json') },
    mr: { file: 'mr', load: () => require('i18n-iso-countries/langs/mr.json') },
    ms: { file: 'ms', load: () => require('i18n-iso-countries/langs/ms.json') },
    mt: { file: 'mt', load: () => require('i18n-iso-countries/langs/mt.json') },
    nl: { file: 'nl', load: () => require('i18n-iso-countries/langs/nl.json') },
    no: { file: 'no', load: () => require('i18n-iso-countries/langs/no.json') },
    pl: { file: 'pl', load: () => require('i18n-iso-countries/langs/pl.json') },
    pt: { file: 'pt', load: () => require('i18n-iso-countries/langs/pt.json') },
    ro: { file: 'ro', load: () => require('i18n-iso-countries/langs/ro.json') },
    ru: { file: 'ru', load: () => require('i18n-iso-countries/langs/ru.json') },
    sk: { file: 'sk', load: () => require('i18n-iso-countries/langs/sk.json') },
    sl: { file: 'sl', load: () => require('i18n-iso-countries/langs/sl.json') },
    sq: { file: 'sq', load: () => require('i18n-iso-countries/langs/sq.json') },
    sv: { file: 'sv', load: () => require('i18n-iso-countries/langs/sv.json') },
    sw: { file: 'sw', load: () => require('i18n-iso-countries/langs/sw.json') },
    ta: { file: 'ta', load: () => require('i18n-iso-countries/langs/ta.json') },
    th: { file: 'th', load: () => require('i18n-iso-countries/langs/th.json') },
    tr: { file: 'tr', load: () => require('i18n-iso-countries/langs/tr.json') },
    uk: { file: 'uk', load: () => require('i18n-iso-countries/langs/uk.json') },
    ur: { file: 'ur', load: () => require('i18n-iso-countries/langs/ur.json') },
    vi: { file: 'vi', load: () => require('i18n-iso-countries/langs/vi.json') },
    'zh-Hans': { file: 'zh', load: () => require('i18n-iso-countries/langs/zh.json') },
    'zh-Hant': { file: 'zh-hant', load: () => require('./zh-hant-countries.json') },
};

const registered = new Set<string>();

/** The library language for an app language, registered on first use; 'en' when there is none. */
function libLanguage(appLanguage: string): string {
    const entry = LOCALE_FILES[appLanguage];
    if (!entry) return 'en';
    if (!registered.has(entry.file)) {
        countries.registerLocale(entry.load() as Parameters<typeof countries.registerLocale>[0]);
        registered.add(entry.file);
    }
    return entry.file;
}

/** A country's name in the app language (English where the language has no list). `short` takes
 *  the common name where the list holds one ("Duitsland", not "Bondsrepubliek Duitsland"). */
export function localizedCountryName(alpha3: string, appLanguage: string, short = false): string {
    const lang = libLanguage(appLanguage);
    return (lang !== 'en' && countries.getName(alpha3, lang, { select: short ? 'alias' : 'official' })) || getCountryName(alpha3);
}

export interface SourceCountryHit {
    readonly alpha2: string;
    readonly alpha3: string;
    /** In the app language. */
    readonly name: string;
}

const MAX_HITS = 5;

/** Below this a Latin query matches in the app language and English only: three
 *  letters of "Spiegel" would otherwise raise Spitzbergen, in German. */
const FOREIGN_MIN_LATIN = 4;
const NON_LATIN = /[^\u0000-\u024F]/;

let everyName: ReadonlyMap<string, readonly string[]> | null = null;

/** Every name of every country in every language we hold, lowercased, built once
 *  on the first search so a country is found in its own language. */
function namesInEveryLanguage(): ReadonlyMap<string, readonly string[]> {
    if (everyName) return everyName;
    const names = new Map<string, string[]>();
    for (const appLanguage of Object.keys(LOCALE_FILES)) {
        const all = countries.getNames(libLanguage(appLanguage), { select: 'all' }) as unknown as Record<string, readonly string[]>;
        for (const [alpha2, list] of Object.entries(all)) {
            const held = names.get(alpha2) ?? [];
            held.push(...list.map((n) => n.toLowerCase()));
            names.set(alpha2, held);
        }
    }
    everyName = names;
    return names;
}

/**
 * Countries whose name (app language, or any English name or alias) contains the
 * query, or whose name in any other language starts with it. Start-of-name
 * matches in the reader's languages lead, then other languages, then the rest.
 */
export function searchSourceCountries(query: string, appLanguage: string, limit = MAX_HITS): SourceCountryHit[] {
    const q = query.trim().toLowerCase();
    if (!q) return [];
    const lang = libLanguage(appLanguage);
    const foreign = q.length >= FOREIGN_MIN_LATIN || NON_LATIN.test(q) ? namesInEveryLanguage() : null;
    const found: { hit: SourceCountryHit; rank: number }[] = [];
    for (const alpha2 of Object.keys(countries.getAlpha2Codes())) {
        const alpha3 = countries.alpha2ToAlpha3(alpha2);
        if (!alpha3) continue;
        const name = (lang !== 'en' && countries.getName(alpha2, lang)) || getCountryName(alpha3);
        const names = [name, ...(countries.getName(alpha2, 'en', { select: 'all' }) ?? [])].map((n) => n.toLowerCase());
        const rank = names.some((n) => n.startsWith(q))
            ? 0
            : foreign?.get(alpha2)?.some((n) => n.startsWith(q))
              ? 1
              : names.some((n) => n.includes(q))
                ? 2
                : null;
        if (rank === null) continue;
        found.push({ hit: { alpha2, alpha3, name }, rank });
    }
    found.sort((a, b) => a.rank - b.rank || a.hit.name.localeCompare(b.hit.name));
    return found.slice(0, limit).map((f) => f.hit);
}
