// Countries and towns for what was typed: setup's first page and Explore's add field. What is typed goes to the
// place search and nowhere else.
import { getLocales } from 'expo-localization';
import countries from 'i18n-iso-countries';
import { useEffect, useState } from 'react';

import { localizedCountryName, searchSourceCountries, type SourceCountryHit } from '@/components/custom/publication-preferences/country-search';
import type { ExplorePlace } from '@/lib/explore/browse-places';
import { foldedName, searchTownsResult } from '@/lib/explore/place-pages';
import { useDebouncedValue } from '@/lib/hooks/use-debounced-value';
import { useAppLanguage } from '@/lib/stores/app-language-store';

import { useOnReconnect } from './use-on-reconnect';

const TOWN_CAP = 5;
/** The server rejects a shorter place query. */
const MIN_TOWN_QUERY = 2;
/** A town search still out after this counts as failed. */
const TOWN_WAIT_MS = 4000;

/** The phone's region as a suggestion; null when it reports none or an unknown one. */
function phoneCountry(language: string): SourceCountryHit | null {
    const alpha2 = (getLocales()[0]?.regionCode ?? '').trim().toUpperCase();
    const alpha3 = alpha2 ? countries.alpha2ToAlpha3(alpha2) : undefined;
    return alpha3 ? { alpha2, alpha3, name: localizedCountryName(alpha3, language) } : null;
}

/** `asking`: false sends no town search. */
export function usePlaceMatches(typed: string, asking: boolean) {
    const language = useAppLanguage();
    const query = typed.trim();
    const found = searchSourceCountries(query, language);
    const lead = phoneCountry(language);
    const ranked = lead ? [...found.filter((h) => h.alpha2 === lead.alpha2), ...found.filter((h) => h.alpha2 !== lead.alpha2)] : found;
    const typedTown = useDebouncedValue(query, 300);
    // Null towns: the search failed or never answered.
    const [search, setSearch] = useState<{ query: string; towns: ExplorePlace[] | null } | null>(null);
    const [attempt, setAttempt] = useState(0);
    useEffect(() => {
        if (!asking || typedTown.length < MIN_TOWN_QUERY) return undefined;
        let cancelled = false;
        let timer: ReturnType<typeof setTimeout> | undefined;
        const limit = new Promise<null>((resolve) => (timer = setTimeout(() => resolve(null), TOWN_WAIT_MS)));
        void Promise.race([searchTownsResult(typedTown), limit]).then((towns) => {
            clearTimeout(timer);
            if (!cancelled) setSearch({ query: typedTown, towns });
        });
        return () => {
            cancelled = true;
            clearTimeout(timer);
        };
    }, [typedTown, asking, attempt]);
    const answeredNow = search?.query === query;
    const failed = answeredNow && search.towns === null;
    const retry = () => {
        setSearch(null);
        setAttempt((n) => n + 1);
    };
    useOnReconnect(failed, retry);
    const name = foldedName(query);
    const namesOf = (place: ExplorePlace) => [place.city, place.normalized].map(foldedName);
    const starts = (place: ExplorePlace, words: string) => namesOf(place).some((n) => n.startsWith(words));
    // Until the new answer lands, the last rows that still fit the words stay. A row the server found by a
    // name the phone does not hold (another script, a later word) stays while the words only extend.
    const asked = foldedName(search?.query ?? '');
    const stillFits = (place: ExplorePlace) => starts(place, name) || (name.startsWith(asked) && !starts(place, asked));
    const towns =
        query.length < MIN_TOWN_QUERY || !search?.towns
            ? []
            : (answeredNow ? search.towns : search.towns.filter(stillFits)).slice(0, TOWN_CAP);
    const searching = asking && query.length >= MIN_TOWN_QUERY && !answeredNow;
    // "Not found" only after a real empty answer.
    const noMatch = !!query && found.length === 0 && !towns.length && (query.length < MIN_TOWN_QUERY || (answeredNow && !failed));
    // A country named in full, in the app's language or English.
    const inFull = (hit: SourceCountryHit) =>
        [hit.name, ...(countries.getName(hit.alpha2, 'en', { select: 'all' }) ?? [])].some((n) => n.toLowerCase() === query.toLowerCase());
    /** What was named in full: the country, or the one town of that name. A name in the reader's language is
     *  not one the phone holds, so there it is the one town answered. */
    const named = (): SourceCountryHit | ExplorePlace | undefined => {
        const answer = answeredNow ? (search.towns ?? []) : [];
        const exact = answer.filter((p) => namesOf(p).includes(name));
        // foldedName wraps the words in a place id: without the wrapper, part of a later word is found too.
        const bare = foldedName('').length;
        const foreign = !ranked.length && answer.length === 1 && !namesOf(answer[0]).some((n) => n.slice(bare).includes(name.slice(bare)));
        return (query ? ranked.find(inFull) : undefined) ?? (exact.length === 1 ? exact[0] : foreign ? answer[0] : undefined);
    };
    return { query, lead, countries: ranked, towns, searching, failed, noMatch, retry, named };
}
