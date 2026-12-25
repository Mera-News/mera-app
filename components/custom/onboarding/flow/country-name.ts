// The saved country (alpha-2) as words: inside a sentence in the app language ("I live in the
// Netherlands"), and in English for a stored statement (matching runs in English, decision 6).
import countries from 'i18n-iso-countries';
import i18n from 'i18next';

import { localizedCountryName } from '@/components/custom/publication-preferences/country-search';
import { getCountryName } from '@/lib/algorithms/country-utils';
import { takesThe } from '@/lib/home-statement';

/** English name, as the server and the statements spell it. */
export function countryEnglish(alpha2: string): string {
    const alpha3 = countries.alpha2ToAlpha3(alpha2.toUpperCase());
    return alpha3 ? getCountryName(alpha3) : alpha2;
}

/** An English country name as it reads after "in" or "from"; left alone when the app is not in English. */
export function inEnglishSentence(name: string, language: string = i18n.language ?? 'en'): string {
    // shortcut: the island and Congo names the client's list lacks; move into takesThe when it next changes.
    const the = language === 'en' && (takesThe(name) || /\bIslands\b|^Isle |^Congo$/.test(name));
    return the ? `the ${name}` : name;
}

/** The name as it reads after "in": English takes "the" where it should; other languages carry the bare name. */
export function countryInSentence(alpha2: string, language: string): string {
    const alpha3 = countries.alpha2ToAlpha3(alpha2.toUpperCase());
    if (!alpha3) return alpha2;
    if (language !== 'en') return localizedCountryName(alpha3, language);
    return inEnglishSentence(getCountryName(alpha3), 'en');
}
