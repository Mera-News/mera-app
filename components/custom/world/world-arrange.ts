// The country list and its search, as pure functions (the fact sheet's
// country picker). RN-free and i18n-free so each rule is tested on its own.

import countries from 'i18n-iso-countries';

import type { ArrangeCountryOption } from '@/components/custom/nav/types';
import { localizedCountryName, searchSourceCountries } from '@/components/custom/publication-preferences/country-search';
import { getCountryName } from '@/lib/algorithms/country-utils';

/** A country page's pill name in the app language. The scope's own label is the English name
 *  it was derived with, kept only when the scope carries no alpha-3. */
export function countryPillLabel(scope: { countryCodeAlpha3?: string | null; label: string }, appLanguage: string): string {
    return scope.countryCodeAlpha3 ? localizedCountryName(scope.countryCodeAlpha3, appLanguage, true) : scope.label;
}

/**
 * Options from alpha-3 codes. The `GLOBAL` sentinel and any code with no
 * alpha-2 (World pages are keyed by alpha-2) are dropped. Names are English:
 * `lib/algorithms/country-utils` registers `en` only, a known limit shared with Sources'
 * country search.
 */
export function toCountryOptions(alpha3s: readonly string[]): ArrangeCountryOption[] {
    const out: ArrangeCountryOption[] = [];
    const seen = new Set<string>();
    for (const raw of alpha3s) {
        const a3 = raw.trim().toUpperCase();
        if (!a3 || a3 === 'GLOBAL') continue;
        const a2 = countries.alpha3ToAlpha2(a3);
        if (!a2 || seen.has(a2)) continue;
        seen.add(a2);
        out.push({ alpha2: a2, name: getCountryName(a3) });
    }
    return out;
}

let allOptions: ArrangeCountryOption[] | null = null;

/**
 * Every country the add field can offer: the ISO list on this phone, so the
 * field works offline and while Mera is unreachable (the server's list came
 * back empty then, and every search said "No country found").
 * ponytail: offers countries with no Mera sources too; their page shows the
 * honest empty state. Filter by the server's list if that proves confusing.
 */
export function allCountryOptions(): readonly ArrangeCountryOption[] {
    return (allOptions ??= toCountryOptions(Object.keys(countries.getAlpha3Codes())));
}

/**
 * Matches for the add field, in the app language: the shared country search (app-language and
 * English names anywhere, other languages from the start), names shown in the app language.
 *
 * Every country, saved pages included, and no limit: the overlay drops what
 * is still in its draft (`filterAddable`) and only then cuts the list.
 * Excluding SAVED pages here made a country × 'd in the same draft impossible
 * to find again, and a limit applied first let drafted countries eat the
 * slots.
 */
export function searchCountryOptions(query: string, appLanguage: string): ArrangeCountryOption[] {
    return searchSourceCountries(query, appLanguage, Infinity).map((h) => ({ alpha2: h.alpha2, name: h.name }));
}
