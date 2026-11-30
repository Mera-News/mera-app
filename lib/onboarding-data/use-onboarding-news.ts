// The onboarding news area: the saved answers, the Feed's own rows and the two headline pages, joined
// and handed to the pure builder (news-groups.ts). Nothing is stored: a resume rebuilds the same groups.
//
// Two pieces of screen state live here because the builder is pure:
// - `shown`: when each fact card was first on screen. It starts the 20 s "still reading" clock, and a
//   discarded card that was shown stays (leaving) until the next answer adds a group, then goes.
// - the clock: while anything is loading, reading or writing, the builder re-runs about once a second
//   so the 20 s and 30 s states move without timers in the builder.
import { useEffect, useMemo, useState } from 'react';
import { combineLatest } from 'rxjs';

import type LocationModel from '@/lib/database/models/Location';
import { observeFacts } from '@/lib/database/services/fact-service';
import { observeAll as observeLocations } from '@/lib/database/services/location-service';
import { observeActive as observeActivePrefs } from '@/lib/database/services/publication-preference-service';
import { observeActive as observeActiveStories } from '@/lib/database/services/tracked-story-service';
import type { NewsArticle } from '@/lib/generated/graphql-types';
import { useForYouStore } from '@/lib/stores/for-you-store';

import { useHeadlineGroup } from './news-fetch';
import { buildOnboardingNewsGroups, type NewsGroupInput, type OnboardingNewsGroup, type ShownLedger } from './news-groups';
import { isCountryRow, preferredSourceGroups } from './progress';

const TICK_MS = 1_000;

type Answers = Pick<NewsGroupInput, 'facts' | 'stories' | 'preferredNames'> & {
    country: { code: string; createdAt: number } | null;
};

const NO_ANSWERS: Answers = { country: null, facts: [], stories: [], preferredNames: [] };

function countryOf(locations: readonly LocationModel[]): Answers['country'] {
    const row = locations.find(isCountryRow) ?? locations.find((l) => l.role === 'home');
    return row ? { code: row.countryCode.toUpperCase(), createdAt: row.createdAt.getTime() } : null;
}

function useAnswers(): Answers {
    const [answers, setAnswers] = useState<Answers>(NO_ANSWERS);
    useEffect(() => {
        const sub = combineLatest([observeLocations(), observeFacts(), observeActiveStories(), observeActivePrefs()]).subscribe(
            ([locations, facts, stories, prefs]) =>
                setAnswers({
                    country: countryOf(locations),
                    facts: facts.map((f) => ({ id: f.id, statement: f.statement, createdAt: Date.parse(f.createdAt) })),
                    stories: stories.map((s) => ({
                        id: s.id,
                        label: s.llmHeadline || s.topicText || s.fallbackTitle,
                        topicId: s.topicId,
                        memberIds: s.memberArticleIds ?? [],
                        createdAt: s.createdAt.getTime(),
                    })),
                    preferredNames: preferredSourceGroups(prefs).flatMap((g) => g.names),
                }),
        );
        return () => sub.unsubscribe();
    }, []);
    return answers;
}

const titleOf = (a: NewsArticle) => a.title_en_internal_only || a.title_en || a.title;

/** Whether the builder must re-run as time passes. */
const isMoving = (groups: readonly OnboardingNewsGroup[]) =>
    groups.some((g) => g.status === 'loading' || g.cards.some((c) => c.kind === 'fact' && (c.why === 'reading' || c.why === 'writing')));

export function useOnboardingNews(): {
    groups: OnboardingNewsGroup[];
    anyLoading: boolean;
    retry: () => void;
    shownHeadlineTitles: (kind?: 'world' | 'country') => string[];
} {
    const answers = useAnswers();
    const suggestions = useForYouStore((s) => s.suggestions);
    const world = useHeadlineGroup(null);
    const country = useHeadlineGroup(answers.country?.code ?? null, answers.country !== null);
    const [shown, setShown] = useState<ShownLedger>({});
    const [tick, setTick] = useState(0);

    const groups = useMemo(
        () =>
            buildOnboardingNewsGroups({
                world: { status: world.status, articles: world.articles },
                country: answers.country
                    ? { status: country.status, articles: country.articles, createdAt: answers.country.createdAt, subject: answers.country.code }
                    : null,
                suggestions,
                facts: answers.facts,
                stories: answers.stories,
                preferredNames: answers.preferredNames,
                now: Date.now(),
                shown,
            }),
        // `tick` re-runs the build with a fresh clock.
        // eslint-disable-next-line react-hooks/exhaustive-deps
        [world.status, world.articles, country.status, country.articles, answers, suggestions, shown, tick],
    );

    // First-shown times, and the leaving cards dropped once a newer group arrives.
    const groupKeys = groups.map((g) => g.key).join('|');
    const [seenKeys, setSeenKeys] = useState(groupKeys);
    useEffect(() => {
        const added = groupKeys.split('|').some((k) => !seenKeys.split('|').includes(k));
        const now = Date.now();
        let changed = false;
        const next: Record<string, Record<string, number>> = {};
        for (const g of groups) {
            const ledger = { ...(shown[g.key] ?? {}) };
            for (const c of g.cards) {
                if (c.kind !== 'fact') continue;
                if (added && c.leaving) {
                    delete ledger[c.key];
                    changed = true;
                } else if (ledger[c.key] === undefined) {
                    ledger[c.key] = now;
                    changed = true;
                }
            }
            if (Object.keys(ledger).length) next[g.key] = ledger;
        }
        if (added) setSeenKeys(groupKeys);
        if (changed) setShown(next);
    }, [groups, groupKeys, seenKeys, shown]);

    const moving = isMoving(groups);
    useEffect(() => {
        if (!moving) return;
        const id = setInterval(() => setTick((n) => n + 1), TICK_MS);
        return () => clearInterval(id);
    }, [moving]);

    const retryWorld = world.retry;
    const retryCountry = country.retry;
    const retry = useMemo(
        () => () => {
            retryWorld();
            retryCountry();
        },
        [retryWorld, retryCountry],
    );

    const shownHeadlineTitles = useMemo(
        () => (kind?: 'world' | 'country') =>
            groups
                .filter((g) => (kind ? g.kind === kind : g.kind === 'world' || g.kind === 'country'))
                .flatMap((g) => g.cards.flatMap((c) => (c.kind === 'headline' ? [titleOf(c.article)] : [])))
                .filter((t): t is string => !!t),
        [groups],
    );

    return { groups, anyLoading: moving, retry, shownHeadlineTitles };
}
