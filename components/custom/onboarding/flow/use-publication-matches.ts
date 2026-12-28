// Publications for what was typed, or the country's own with nothing typed: setup's "I read" and Explore's add
// field. Nothing typed is stored or logged.
import { useEffect, useState } from 'react';

import { normalizePrefName } from '@/lib/algorithms/publication-pref-level';
import logger from '@/lib/logger';
import SourceService from '@/lib/source-service';
import { usePublicationDisplayStore } from '@/lib/stores/publication-display-store';

import { useOutlets, type Outlet } from './use-outlets';

/** The server rejects a shorter query. */
const MIN_SERVER_QUERY = 2;
const PAUSE_MS = 300;
const ROWS = 20;

/** `country`: whose publications are listed with nothing typed ('' none). `skip`: left out of that list only. */
export function usePublicationMatches(typed: string, country: string, skip: (o: Outlet) => boolean) {
    const { outlets, all, loading, failed: listFailed, retry: retryList } = useOutlets(country);
    const [attempt, setAttempt] = useState(0);
    // The newest search only: the query it answers, and its hits (null when it failed).
    const [answer, setAnswer] = useState<{ query: string; hits: Outlet[] | null } | null>(null);
    const query = typed.trim();

    useEffect(() => {
        if (query.length < MIN_SERVER_QUERY) return undefined;
        let current = true;
        const timer = setTimeout(() => {
            SourceService.searchPublishers({ query, first: ROWS })
                .then((res) => {
                    if (current) setAnswer({ query, hits: res.publishers.map((h) => ({ id: h._id, name: h.name, countryCode: h.country_code })) });
                })
                .catch(() => {
                    // No error text: it could carry what was typed.
                    logger.warn('[publications] search failed');
                    if (current) setAnswer({ query, hits: null });
                });
        }, PAUSE_MS);
        return () => {
            current = false;
            clearTimeout(timer);
        };
    }, [query, attempt]);

    // Typed words match the stored name or the one on screen, so the whole list needs its shown names.
    const names = usePublicationDisplayStore((s) => s.names);
    useEffect(() => {
        if (query) for (const o of all) usePublicationDisplayStore.getState().request(o.name);
    }, [query, all]);
    const shownName = (o: Outlet) => names[o.name] ?? o.name;
    const isNamed = (o: Outlet) => [o.name, shownName(o)].some((n) => normalizePrefName(n) === normalizePrefName(query));

    const current = answer && answer.query === query ? answer : null;
    const lower = query.toLowerCase();
    const local = query ? all.filter((o) => [o.name, shownName(o)].some((n) => n.toLowerCase().includes(lower))) : [];
    const known = new Set(local.flatMap((o) => [o.id, normalizePrefName(o.name)]));
    const found = [...local, ...(current?.hits ?? []).filter((o) => !known.has(o.id) && !known.has(normalizePrefName(o.name)))];
    // Nothing typed: the picked ones first and in their order, then the rest of the country's list.
    const shownIds = new Set(outlets.map((o) => o.id));
    const browse = [...outlets, ...all.filter((o) => !shownIds.has(o.id))].filter((o) => !skip(o));
    const rows = (query ? found : browse).slice(0, ROWS);
    return {
        query,
        outlets,
        rows,
        shownName,
        isNamed,
        waiting: query ? query.length >= MIN_SERVER_QUERY && !current : !!country && loading,
        // With nothing typed it is the country's own list that may have failed.
        failed: query ? current?.hits === null : listFailed,
        none: !!current?.hits && rows.length === 0 && current.hits.length === 0,
        retry: () => {
            if (!query) return retryList();
            setAnswer(null);
            setAttempt((n) => n + 1);
        },
    };
}
