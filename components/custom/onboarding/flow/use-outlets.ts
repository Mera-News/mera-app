// The outlets the "I read" step offers as masthead rows: first the publishers already seen during
// onboarding (headlines, follow and fact rows) that publish in the reader's language, then a fill from
// the home country's publishers, at most 12. Nothing is stored; a resume rebuilds it.
import { useEffect, useMemo, useRef, useState } from 'react';

import { normalizePrefName } from '@/lib/algorithms/publication-pref-level';
import { baseLang } from '@/lib/algorithms/geo-language-priority';
import { alpha2ToAlpha3 } from '@/lib/explore/scopes';
import type { NewsPublisher } from '@/lib/generated/graphql-types';
import logger from '@/lib/logger';
import SourceService from '@/lib/source-service';
import { useAppLanguage } from '@/lib/stores/app-language-store';

import type { OnboardingNews } from './deps';

export const OUTLET_CAP = 12;
/** Enough to find 12 in the reader's language after the filter. */
const FILL_PAGE = 40;

export type Outlet = { id: string; name: string; countryCode: string };
type Seed = { name: string; language: string | null };

const outletOf = (p: { _id: string; name: string; country_code: string }): Outlet => ({ id: p._id, name: p.name, countryCode: p.country_code });

/** Publication names on the phone's onboarding cards, first-seen order, in the reader's language only. */
export function seedNames(groups: OnboardingNews['groups'], languageBase: string | null): string[] {
    const seeds: Seed[] = [];
    for (const g of groups) {
        for (const c of g.cards) {
            if (c.kind === 'headline') {
                const name = c.article.publicationSource?.publication_name;
                if (name) seeds.push({ name, language: c.article.original_language_code ?? null });
            } else if (c.suggestion.publication_name) {
                seeds.push({ name: c.suggestion.publication_name, language: c.suggestion.language_code });
            }
        }
    }
    return seeds.filter((s) => baseLang(s.language) === languageBase).map((s) => s.name);
}

const publishesIn = (p: NewsPublisher, languageBase: string | null) =>
    !languageBase || p.publicationSources.some((s) => baseLang(s.feed_language_code ?? s.detected_language_code) === languageBase || baseLang(s.detected_language_code) === languageBase);

/** (1) the seen publishers that resolve to a known publisher, then (2) the country fill, no duplicates, capped. */
export function orderOutlets(names: readonly string[], known: ReadonlyMap<string, Outlet>, fill: readonly NewsPublisher[], languageBase: string | null): Outlet[] {
    const out: Outlet[] = [];
    const ids = new Set<string>();
    const keys = new Set<string>();
    const add = (o: Outlet) => {
        const key = normalizePrefName(o.name);
        if (ids.has(o.id) || keys.has(key)) return;
        ids.add(o.id);
        keys.add(key);
        out.push(o);
    };
    for (const name of names) {
        const o = known.get(normalizePrefName(name));
        if (o) add(o);
    }
    for (const p of fill) if (publishesIn(p, languageBase)) add(outletOf(p));
    return out.slice(0, OUTLET_CAP);
}

export function useOutlets(country: string, news: OnboardingNews): Outlet[] {
    const languageBase = baseLang(useAppLanguage());
    const names = useMemo(() => seedNames(news.groups, languageBase), [news.groups, languageBase]);
    const namesKey = names.join('\n');
    const [fill, setFill] = useState<readonly NewsPublisher[]>([]);
    // Search only what the fill did not have, so wait until the fill has answered (or failed).
    const [filled, setFilled] = useState(!country);
    // A seen name found by search, keyed by its normalized name; a miss is kept as null so it is not asked twice.
    const [found, setFound] = useState<ReadonlyMap<string, Outlet | null>>(new Map());

    useEffect(() => {
        if (!country) return undefined;
        let live = true;
        const code = country.length === 2 ? (alpha2ToAlpha3(country) ?? country) : country;
        SourceService.getNewsPublishers({ countryCode: code, first: FILL_PAGE })
            .then((res) => {
                if (live) setFill(res.newsPublishers);
            })
            .catch((error) => logger.warn('[onboarding] outlets not loaded', { error: String(error) }))
            .finally(() => {
                if (live) setFilled(true);
            });
        return () => {
            live = false;
        };
    }, [country]);

    const mounted = useRef(true);
    useEffect(() => {
        mounted.current = true;
        return () => {
            mounted.current = false;
        };
    }, []);

    useEffect(() => {
        if (!filled) return;
        const inFill = new Set(fill.map((p) => normalizePrefName(p.name)));
        // Each lookup is a server-side text scan: one per distinct name, at most the cap per mount.
        const asked = new Set(found.keys());
        for (const name of namesKey ? namesKey.split('\n') : []) {
            const key = normalizePrefName(name);
            if (inFill.has(key) || asked.has(key) || name.trim().length < 2) continue;
            if (asked.size >= OUTLET_CAP) break;
            asked.add(key);
            // The headline carries a source, not its publisher: ask the search for the publisher by name.
            setFound((m) => new Map(m).set(key, null));
            SourceService.searchPublishers({ query: name.trim(), first: 5 })
                .then((res) => {
                    // A source is often named unlike its publisher ("The Daily Planet" under "Planet Media Group").
                    const hit = res.publishers?.find(
                        (p) => normalizePrefName(p.name) === key || p.matchingSources.some((s) => normalizePrefName(s.publication_name) === key),
                    );
                    if (mounted.current && hit) setFound((m) => new Map(m).set(key, outletOf(hit)));
                })
                .catch((error) => logger.warn('[onboarding] outlet lookup failed', { error: String(error) }));
        }
        // `found` is read for what was already asked; adding it would re-run on every answer.
        // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [namesKey, fill, filled]);

    return useMemo(() => {
        const known = new Map<string, Outlet>();
        for (const p of fill) known.set(normalizePrefName(p.name), outletOf(p));
        for (const [k, o] of found) if (o) known.set(k, o);
        return orderOutlets(names, known, fill, languageBase);
    }, [names, fill, found, languageBase]);
}
