// The onboarding headline groups (World, and the reader's country): the top five stories of the
// edition, in the reader's language. No sign-in is needed and nothing is stored, so a resumed flow
// just fetches again. The follow, fact and sources groups read the Feed's own rows instead and never
// come through here (never `getArticlesForStories`: that is feed-sync's quota partition).
import { useCallback, useEffect, useRef, useState } from 'react';

import { ArticleService } from '@/lib/article-service';
import { alpha2ToAlpha3 } from '@/lib/explore/scopes';
import type { NewsArticle } from '@/lib/generated/graphql-types';
import logger from '@/lib/logger';
import { useAppLanguage } from '@/lib/stores/app-language-store';
import { useIsConnected } from '@/lib/stores/network-store';

import type { HeadlinePage } from './news-groups';

export const HEADLINES_PER_GROUP = 5;

type Settled = { key: string; status: 'ready' | 'empty' | 'error'; articles: readonly NewsArticle[] };

/** The server keys countries by alpha-3 (as World does); the saved answer is alpha-2. */
const serverCountry = (code: string | null): string | null =>
    code && code.length === 2 ? (alpha2ToAlpha3(code) ?? code) : code;

/**
 * `countryCode` null is World. `retry()` refetches; a connection that returns refetches by itself.
 * `enabled` false sends nothing (the country group before step 1 is answered) and reads as loading.
 */
export function useHeadlineGroup(countryCode: string | null, enabled = true): HeadlinePage & { retry: () => void } {
    const isConnected = useIsConnected();
    const language = useAppLanguage();
    const country = serverCountry(countryCode);
    const key = `${country ?? 'GLOBAL'}:${language}`;

    const [settled, setSettled] = useState<Settled | null>(null);
    const [attempt, setAttempt] = useState(0);
    // The key that already answered with headlines, so a reconnect does not refetch a good page.
    const doneKey = useRef<string | null>(null);

    useEffect(() => {
        if (!enabled || !isConnected || doneKey.current === key) return;
        let live = true;
        ArticleService.getWorldHeadlines(country, { first: HEADLINES_PER_GROUP, language })
            .then((page) => {
                if (!live) return;
                const articles = page.headlines.map((h) => h.article).slice(0, HEADLINES_PER_GROUP);
                doneKey.current = key;
                setSettled({ key, status: articles.length ? 'ready' : 'empty', articles });
            })
            .catch((error: unknown) => {
                if (!live) return;
                logger.warn('[onboarding] headlines not loaded', { error: String(error) });
                setSettled({ key, status: 'error', articles: [] });
            });
        return () => {
            live = false;
        };
    }, [key, country, language, isConnected, attempt, enabled]);

    const retry = useCallback(() => {
        doneKey.current = null;
        setSettled(null);
        setAttempt((n) => n + 1);
    }, []);

    const mine = settled?.key === key ? settled : null;
    if (mine && mine.status !== 'error') return { status: mine.status, articles: mine.articles, retry };
    // Nothing usable for this key: say why. A failure that landed while offline reads as offline.
    if (!isConnected) return { status: 'offline', articles: [], retry };
    return { status: mine ? 'error' : 'loading', articles: [], retry };
}
