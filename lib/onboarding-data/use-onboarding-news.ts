// The onboarding news area: the saved answers, the Feed's own rows and the two headline pages, joined
// and handed to the pure builder (news-groups.ts). Nothing is stored: a resume rebuilds the same groups.
//
// The clock lives here because the builder is pure: while a group is loading, the builder re-runs
// about once a second so its "nothing yet" cap moves without timers in the builder.
import { useEffect, useMemo, useState } from 'react';
import { combineLatest } from 'rxjs';

import type LocationModel from '@/lib/database/models/Location';
import { observeFacts } from '@/lib/database/services/fact-service';
import { observeAll as observeLocations } from '@/lib/database/services/location-service';
import { observeActive as observeActiveStories } from '@/lib/database/services/tracked-story-service';
import type { Fact } from '@/lib/mera-protocol-toolkit/types';
import { useSchedulerStore } from '@/lib/scheduler/scheduler-store';
import { useForYouStore } from '@/lib/stores/for-you-store';

import { useHeadlineGroup } from './news-fetch';
import { buildOnboardingNewsGroups, titleOf, type NewsGroupInput, type OnboardingNewsGroup } from './news-groups';
import { isCountryRow, isCountryStepFact } from './progress';

const TICK_MS = 1_000;
const FEED_SYNC = 'feed-sync';

type Answers = Pick<NewsGroupInput, 'facts' | 'stories'> & {
    country: { code: string; createdAt: number } | null;
    /** When this read landed. */
    at: number;
};

const NO_ANSWERS: Answers = { country: null, facts: [], stories: [], at: 0 };

function countryOf(locations: readonly LocationModel[]): Answers['country'] {
    const row = locations.find(isCountryRow) ?? locations.find((l) => l.role === 'home');
    return row ? { code: row.countryCode.toUpperCase(), createdAt: row.createdAt.getTime() } : null;
}

function useAnswers(): Answers {
    const [answers, setAnswers] = useState<Answers>(NO_ANSWERS);
    useEffect(() => {
        const sub = combineLatest([observeLocations(), observeFacts(), observeActiveStories()]).subscribe(
            ([locations, facts, stories]) => {
                const country = countryOf(locations);
                setAnswers({
                    country,
                    // The country step's fact is the country group already.
                    facts: facts.filter((f) => !isCountryStepFact(f, country?.code ?? null)).map((f) => ({
                        id: f.id,
                        statement: f.statement,
                        createdAt: Date.parse(f.createdAt),
                        topicsReadyAt: topicsReadyAt(f),
                    })),
                    stories: stories.map((s) => ({
                        id: s.id,
                        label: s.llmHeadline || s.topicText || s.fallbackTitle,
                        topicId: s.topicId,
                        memberIds: s.memberArticleIds ?? [],
                        createdAt: s.createdAt.getTime(),
                    })),
                    at: Date.now(),
                });
            },
        );
        return () => sub.unsubscribe();
    }, []);
    return answers;
}

/** When a fact's topics landed: what a sync searches with. A failed run counts as landed, with nothing to find. */
function topicsReadyAt(f: Fact): number | null {
    if (f.topicsStatus === 'done') return Date.parse(f.topicsUpdatedAt ?? f.createdAt);
    if (f.topicsStatus === 'error') return Date.parse(f.createdAt);
    return null;
}

/**
 * When the newest feed sync seen to finish here had started, or null until one finishes. Derived during
 * render from the scheduler store: the start is noted while the task runs, and taken once `lastRun`
 * moves (a finished run that did something). A run that finished before mount never counts.
 */
function useSyncedFrom(): number | null {
    const runningSince = useSchedulerStore((st) => st.taskStartedAt[FEED_SYNC] ?? null);
    const lastRun = useSchedulerStore((st) => st.taskLastRun[FEED_SYNC] ?? null);
    const [seen, setSeen] = useState(() => ({ start: runningSince, lastRun, syncedFrom: null as number | null }));
    if (runningSince !== null && runningSince !== seen.start) setSeen({ ...seen, start: runningSince });
    else if (lastRun !== seen.lastRun) setSeen({ start: seen.start, lastRun, syncedFrom: seen.start });
    return seen.syncedFrom;
}

/** Whether the builder must re-run as time passes. */
const isMoving = (groups: readonly OnboardingNewsGroup[]) => groups.some((g) => g.status === 'loading');

export function useOnboardingNews(): {
    groups: OnboardingNewsGroup[];
    anyLoading: boolean;
    shownHeadlineTitles: (kind?: 'world' | 'country') => string[];
} {
    const answers = useAnswers();
    const suggestions = useForYouStore((s) => s.suggestions);
    // shortcut: the preview list and hot topics fetch the same first page twice; share it if onboarding load time matters
    const world = useHeadlineGroup(null);
    const country = useHeadlineGroup(answers.country?.code ?? null, answers.country !== null);
    const [clock, setClock] = useState(() => Date.now());
    const syncedFrom = useSyncedFrom();
    // An answer saved since the last tick must not read as being in the future.
    const now = Math.max(clock, answers.at);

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
                now,
                syncedFrom,
            }),
        [world.status, world.articles, country.status, country.articles, answers, suggestions, now, syncedFrom],
    );

    const moving = isMoving(groups);
    useEffect(() => {
        if (!moving) return;
        const id = setInterval(() => setClock(Date.now()), TICK_MS);
        return () => clearInterval(id);
    }, [moving]);

    const shownHeadlineTitles = useMemo(
        () => (kind?: 'world' | 'country') =>
            groups
                .filter((g) => (kind ? g.kind === kind : g.kind === 'world' || g.kind === 'country'))
                .flatMap((g) => g.cards.flatMap((c) => (c.kind === 'headline' ? [titleOf(c.article)] : [])))
                .filter((t): t is string => !!t),
        [groups],
    );

    return { groups, anyLoading: moving, shownHeadlineTitles };
}
