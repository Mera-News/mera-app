// The stories to follow (owner): asked once per country, as soon as the country's headlines are in. The
// client mixes big stories the world follows, checked against Mera's news, with today's from those headlines. Mounted in the flow so the
// answer survives page changes. With no country, or none of its headlines, she is asked with the world's alone. When
// she gives nothing, or is slow, the country's stories of the year stand in; with none of those there are no rows and
// the reader types. A story is offered only with news behind it, so never a built-in example. Rows once shown stay
// for that country and language, so a late answer never swaps them under the reader.
import { useEffect, useMemo, useState } from 'react';

import { HOT_HEADLINES, hotHeadlines, trendingStories } from '@/lib/onboarding-data/hot-topics';
import { MAX_TODAY_HEADLINES } from '@/lib/onboarding-ai/prompts';
import { useHeadlineGroup } from '@/lib/onboarding-data/news-fetch';
import { trendingThisYear, type TrendingYearStory } from '@/lib/onboarding-data/trending-year';
import { pageGroup, type HeadlinePage } from '@/lib/onboarding-data/news-groups';
import { useAppLanguage } from '@/lib/stores/app-language-store';
import { useIsConnected } from '@/lib/stores/network-store';

import { countryEnglish } from './country-name';
import {
    suggestFollowIdeas,
    suggestHotStories,
    useOnboardingSuggest,
    warmWorldStories,
    type FollowIdea,
    type OnboardingCountry,
    type OnboardingNews,
} from './deps';

export interface HotTopics {
    /** null while waiting (the headlines, Mera); then the stories to offer, maybe empty. */
    rows: FollowIdea[] | null;
    loading: boolean;
    /** Half an answer (the news check was late, or one ask failed), or the year's stories: good to show, not to keep. */
    partial?: boolean;
}

type HotInput = { country: OnboardingCountry; headlines: string[]; world: string[] };
/** Rows once on screen, per country and language. */
type Shown = { key: string; rows: FollowIdea[]; partial?: boolean };

/** How long Mera has before the stories of the year take the rows. */
export const FOLLOW_WAIT_MS = 8000;

// shortcut: per process, so the app's rows stay until a restart; upgrade if trending must refresh within a day.
const appHot = new Map<string, { rows: FollowIdea[] }>();

/** `enabled` false names nothing ahead (the sheet that already has its rows). `picking`: the reader may still
 *  choose a country, so with none nothing is asked yet. */
export function useHotTopics(
    countryCode: string | null,
    groups: OnboardingNews['groups'],
    { enabled = true, picking = false }: { enabled?: boolean; picking?: boolean } = {},
): HotTopics {
    const lang = useAppLanguage();
    // The world's stories need no country, so they are named and checked while the reader is still picking one.
    useEffect(() => {
        if (enabled) warmWorldStories(lang);
    }, [enabled, lang]);
    // Rows on screen stay for their country and language: never swapped under the reader's finger.
    const [shown, setShown] = useState<Shown | null>(null);
    const key = `${countryCode ?? ''}|${lang}`;
    const mine = shown?.key === key ? shown : null;

    // Latched per country: a later headline refresh must not abort or repeat the call.
    const [input, setInput] = useState<HotInput | null>(null);
    const current = input !== null && input.country.code === (countryCode ?? '');
    const headlines = useMemo(() => (countryCode ? hotHeadlines(groups, 'country', MAX_TODAY_HEADLINES) : []), [countryCode, groups]);
    const world = useMemo(() => hotHeadlines(groups, 'world'), [groups]);
    const countryStatus = countryCode ? pageGroup(groups, 'country')?.status : undefined;
    // The country's list is in, or there is none to wait for.
    const countryIn = countryCode ? !!countryStatus && countryStatus !== 'loading' : !picking;
    const settled = !!mine;
    const due = headlines.length > 0 || (countryIn && world.length > 0);
    useEffect(() => {
        if (settled || current || !due) return;
        setInput({
            country: { code: countryCode ?? '', name: countryCode ? countryEnglish(countryCode) : '' },
            headlines: headlines.map((h) => h.title),
            world: world.map((h) => h.title),
        });
    }, [countryCode, settled, current, due, headlines, world]);

    // Another country's input asks nothing, and its answer is never read as this country's.
    const hot = useOnboardingSuggest(suggestFollowIdeas, current ? input : null, { debounceMs: 0 });
    // Both lists are in, and there is no headline to ask from.
    const noHeadlines = !current && !due && countryIn && pageGroup(groups, 'world')?.status !== 'loading';
    const answer = useMemo(() => (current && hot.data?.rows.length ? { rows: hot.data.rows, ...(hot.data.complete ? {} : { partial: true }) } : null), [current, hot.data]);
    // The first render after the latch has neither data nor a skip yet: still asking.
    const unanswered = current && (hot.skipped || hot.data?.rows.length === 0);

    // Kept even when it is too late to show here: the next opening has it at once.
    useEffect(() => {
        if (answer && !answer.partial) appHot.set(key, { rows: answer.rows });
    }, [answer, key]);

    const year = useTrendingThisYear(enabled ? countryCode : null);
    const [lateKey, setLateKey] = useState<string | null>(null);
    useEffect(() => {
        if (!enabled) return undefined;
        const timer = setTimeout(() => setLateKey(key), FOLLOW_WAIT_MS);
        return () => clearTimeout(timer);
    }, [enabled, key]);
    const none = noHeadlines || unanswered;
    const standIn = useMemo(
        () => ((none || lateKey === key) && year.length ? { rows: year.map((s) => ({ label: s.name, search: s.searchText })), partial: true } : null),
        [none, lateKey, key, year],
    );
    const offer = answer ?? standIn;

    useEffect(() => {
        if (mine || !offer) return;
        setShown({ key, ...offer });
    }, [mine, offer, key]);
    if (mine) {
        const { key: _key, ...rest } = mine;
        return { ...rest, loading: false };
    }
    if (offer) return { ...offer, loading: false };
    // Not kept: headlines that arrive later are still asked about.
    return none ? { rows: [], loading: false } : { rows: null, loading: true };
}

function headlineGroupOf(kind: 'world' | 'country', page: HeadlinePage): OnboardingNews['groups'][number] {
    const cards = page.articles.map((article) => ({
        kind: 'headline' as const,
        key: `headline:${article._id}`,
        article,
        publisherCount: page.publisherCounts?.[article._id],
    }));
    return { key: kind, kind, status: page.status, cards, createdAt: 0 } as OnboardingNews['groups'][number];
}

/**
 * The same stories outside onboarding (the Follow a story sheet): the world's
 * and the country's headlines fetched here, then the same ask. A whole answer is kept per country and
 * language for the process, so each open does not spend a model call. `picking` as in `useHotTopics`.
 */
export function useAppHotTopics(countryCode: string | null, picking = false): HotTopics {
    const lang = useAppLanguage();
    const cached = appHot.get(`${countryCode ?? ''}|${lang}`);
    const world = useHeadlineGroup(null, !cached, HOT_HEADLINES);
    const country = useHeadlineGroup(countryCode, !cached && !!countryCode, MAX_TODAY_HEADLINES);
    // The hook returns a fresh object each render; its status and articles are what change.
    const { status: ws, articles: wa, publisherCounts: wp } = world;
    const { status: cs, articles: ca, publisherCounts: cp } = country;
    const groups = useMemo(
        () => [
            headlineGroupOf('world', { status: ws, articles: wa, publisherCounts: wp }),
            ...(countryCode ? [headlineGroupOf('country', { status: cs, articles: ca, publisherCounts: cp })] : []),
        ],
        [ws, wa, wp, cs, ca, cp, countryCode],
    );
    const hot = useHotTopics(countryCode, groups, { enabled: !cached, picking });
    // Rows already up win over an answer that came in after them.
    return cached && !hot.rows?.length ? { ...cached, loading: false } : hot;
}

/** How long Trending waits for the second list before it asks with the one it has. */
export const TRENDING_WAIT_MS = 8000;

/** The pause before an empty, failed or one-list answer is asked again on a later open. */
export const TRENDING_RETRY_MS = 10 * 60 * 1000;

/** The last ask per country and language: its rows, how many lists it had, and when it answered. */
const appTrending = new Map<string, { rows: string[]; lists: number; at: number }>();

/**
 * Stories' Trending: only Mera's stories built on a real headline, most covered first; never places or
 * examples. Asked from whichever of the two lists has headlines (a reader with no country still has the
 * world's), and from both when both settle in time. The server orders each list by how widely a story is
 * covered, so the top `HOT_HEADLINES` of each are ranked here.
 * `settled` turns true once rows are there or none are coming, and stays true: what sits below waits for it.
 */
export function useTrendingNow(countryCode: string | null): { rows: string[]; settled: boolean } {
    const lang = useAppLanguage();
    const key = `${countryCode ?? ''}|${lang}`;
    const last = appTrending.get(key);
    // Rows from every list stay for the process. Anything less fetches again, to see if a late list is in.
    const done = !!last?.rows.length && last.lists === (countryCode ? 2 : 1);
    const world = useHeadlineGroup(null, !done, HOT_HEADLINES);
    const country = useHeadlineGroup(countryCode, !done && !!countryCode, HOT_HEADLINES);

    const [lateKey, setLateKey] = useState<string | null>(null);
    useEffect(() => {
        const timer = setTimeout(() => setLateKey(key), TRENDING_WAIT_MS);
        return () => clearTimeout(timer);
    }, [key]);
    const settled = world.status !== 'loading' && (!countryCode || country.status !== 'loading');
    const due = settled || lateKey === key;
    // Both lists are in and there is nothing to ask.
    const [quietKey, setQuietKey] = useState<string | null>(null);

    // Latched per country and language: a later headline refresh asks nothing more.
    const [asked, setAsked] = useState<{ key: string; input: HotInput; country: number[]; world: number[]; lists: number } | null>(null);
    const current = asked?.key === key ? asked : null;
    const { articles: wa, publisherCounts: wp } = world;
    const { articles: ca, publisherCounts: cp } = country;
    useEffect(() => {
        if (done || current || !due) return;
        const here = countryCode ? hotHeadlines([headlineGroupOf('country', { status: 'ready', articles: ca, publisherCounts: cp })], 'country') : [];
        const there = hotHeadlines([headlineGroupOf('world', { status: 'ready', articles: wa, publisherCounts: wp })], 'world');
        const lists = Number(here.length > 0) + Number(there.length > 0);
        // A list the last ask lacked is worth asking for at once; otherwise the pause holds.
        if (lists === 0 || (last && lists <= last.lists && Date.now() - last.at < TRENDING_RETRY_MS)) {
            if (settled) setQuietKey(key);
            return;
        }
        setAsked({
            key,
            lists,
            input: {
                country: { code: countryCode ?? '', name: countryCode ? countryEnglish(countryCode) : '' },
                headlines: here.map((h) => h.title),
                world: there.map((h) => h.title),
            },
            country: here.map((h) => h.publisherCount),
            world: there.map((h) => h.publisherCount),
        });
    }, [done, last, current, due, settled, key, countryCode, ca, cp, wa, wp]);

    const hot = useOnboardingSuggest(suggestHotStories, current?.input ?? null, { debounceMs: 0 });
    const trending = useMemo(
        () => (current && hot.data ? trendingStories(hot.data, current.country, current.world) : []),
        [current, hot.data],
    );
    useEffect(() => {
        // An answer or a failure; a call cut off by leaving the screen records nothing.
        if (!current || (hot.data === null && !hot.skipped)) return;
        const rows = trending.length ? trending : (appTrending.get(key)?.rows ?? []);
        appTrending.set(key, { rows, lists: current.lists, at: Date.now() });
    }, [current, hot.data, hot.skipped, trending, key]);
    const rows = trending.length ? trending : (last?.rows ?? []);
    const answered = !!current && (hot.data !== null || hot.skipped);
    return { rows, settled: rows.length > 0 || done || answered || quietKey === key };
}

/**
 * Stories' Trending this year: kept on the phone and asked at most once a day (lib/onboarding-data).
 * Empty with no country, offline, no list or a failed ask.
 */
export function useTrendingThisYear(countryCode: string | null): TrendingYearStory[] {
    const lang = useAppLanguage();
    const connected = useIsConnected();
    const key = `${countryCode ?? ''}|${lang}`;
    const [got, setGot] = useState<{ key: string; stories: TrendingYearStory[] } | null>(null);
    useEffect(() => {
        if (!countryCode || !connected) return undefined;
        let live = true;
        trendingThisYear(countryCode, lang).then(
            (stories) => live && setGot({ key, stories }),
            () => undefined,
        );
        return () => {
            live = false;
        };
    }, [countryCode, lang, connected, key]);
    return got?.key === key ? got.stories : [];
}

/** Tests: forget the process cache. */
export function resetAppHotTopics(): void {
    appHot.clear();
    appTrending.clear();
}
