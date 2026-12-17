// The hottest stories to follow (owner): asked once per country, as soon as the country's headlines are in,
// from those headlines and the world's, so the Follow page's rows are today's news. Mounted in the flow so the
// answer survives page changes. With no answer (no country, offline, no model, a refusal) the rows are the vetted
// English examples, translated; an untranslatable set shows no rows. Rows once shown stay for that country and
// language, so a late answer never swaps them under the reader (an offline start keeps the examples).
import { useEffect, useMemo, useState } from 'react';

import { sampleStories } from '@/components/custom/floating-chat/chat-samples';
import { useHeadlineGroup } from '@/lib/onboarding-data/news-fetch';
import { pageGroup, titleOf, type HeadlinePage } from '@/lib/onboarding-data/news-groups';
import { useAppLanguage } from '@/lib/stores/app-language-store';
import { translateText } from '@/lib/translation-service';

import { countryEnglish } from './country-name';
import { suggestFollowHints, useOnboardingSuggest, type OnboardingCountry, type OnboardingNews } from './deps';

/** Headlines sent per list, the client's cap. */
const HEADLINES = 12;

export interface HotTopics {
    /** null while waiting (the headlines, Mera, a translation); then the stories to offer, maybe empty. */
    rows: string[] | null;
    loading: boolean;
    /** The rows are Mera's answer; the vetted examples are not (screen readers hear "Suggested by Mera"). */
    fromMera: boolean;
}

type HotInput = { country: OnboardingCountry; headlines: string[]; world: string[] };
/** Rows once on screen, per country and language. */
type Shown = { key: string; rows: string[]; fromMera: boolean };

function titles(groups: OnboardingNews['groups'], kind: 'world' | 'country'): string[] {
    const cards = pageGroup(groups, kind)?.cards ?? [];
    return cards.flatMap((c) => (c.kind === 'headline' ? [titleOf(c.article)] : [])).slice(0, HEADLINES);
}

async function vettedStories(seed: number, lang: string): Promise<string[]> {
    const lines = sampleStories(seed);
    if (lang === 'en') return lines;
    const out = await Promise.all(lines.map((l) => translateText(l, lang, { priority: 50 }).catch(() => null)));
    return out.every((l): l is string => !!l) ? out : [];
}

export function useHotTopics(countryCode: string | null, groups: OnboardingNews['groups']): HotTopics {
    const lang = useAppLanguage();
    // One example set per mount, so a second fallback never draws different rows.
    const [seed] = useState(() => Date.now() % 100000);
    // Rows on screen stay for their country and language: never swapped under the reader's finger.
    const [shown, setShown] = useState<Shown | null>(null);
    const key = `${countryCode ?? ''}|${lang}`;
    const mine = shown?.key === key ? shown : null;

    // Latched per country: a later headline refresh must not abort or repeat the call.
    const [input, setInput] = useState<HotInput | null>(null);
    const current = input !== null && input.country.code === countryCode;
    const headlines = useMemo(() => (countryCode ? titles(groups, 'country') : []), [countryCode, groups]);
    const settled = !!mine;
    useEffect(() => {
        if (!countryCode || settled || current || headlines.length === 0) return;
        setInput({ country: { code: countryCode, name: countryEnglish(countryCode) }, headlines, world: titles(groups, 'world') });
    }, [countryCode, settled, current, headlines, groups]);

    // Another country's input asks nothing, and its answer is never read as this country's.
    const hot = useOnboardingSuggest(suggestFollowHints, current ? input : null, { debounceMs: 0 });
    const countryStatus = countryCode ? pageGroup(groups, 'country')?.status : undefined;
    // No country (skipped), or one with no headlines to ask from: straight to the examples.
    const noHeadlines = !countryCode || (!current && !!countryStatus && countryStatus !== 'loading' && headlines.length === 0);
    const answer = current && hot.data?.length ? hot.data : null;
    // The first render after the latch has neither data nor a skip yet: still asking.
    const unanswered = current && (hot.skipped || hot.data?.length === 0);
    const wantExamples = !mine && !answer && (noHeadlines || unanswered);

    useEffect(() => {
        if (mine || !answer) return;
        setShown({ key, rows: answer, fromMera: true });
    }, [mine, answer, key]);
    useEffect(() => {
        if (!wantExamples) return undefined;
        let live = true;
        void vettedStories(seed, lang).then((rows) => live && setShown({ key, rows, fromMera: false }));
        return () => {
            live = false;
        };
    }, [wantExamples, seed, lang, key]);

    if (mine) return { rows: mine.rows, loading: false, fromMera: mine.fromMera };
    if (answer) return { rows: answer, loading: false, fromMera: true };
    return { rows: null, loading: true, fromMera: false };
}

// shortcut: per process, so the app's rows stay until a restart; upgrade if trending must refresh within a day.
const appHot = new Map<string, { rows: string[]; fromMera: true }>();

function headlineGroupOf(kind: 'world' | 'country', page: HeadlinePage): OnboardingNews['groups'][number] {
    const cards = page.articles.map((article) => ({ kind: 'headline' as const, key: `headline:${article._id}`, article }));
    return { key: kind, kind, status: page.status, cards, createdAt: 0 } as OnboardingNews['groups'][number];
}

/**
 * The same hottest stories outside onboarding (the Follow a story sheet, Stories' Trending): the world's
 * and the country's headlines fetched here, then the same ask. Mera's answer is kept per country and
 * language for the process, so each open does not spend a model call.
 */
export function useAppHotTopics(countryCode: string | null): HotTopics {
    const lang = useAppLanguage();
    const cached = appHot.get(`${countryCode ?? ''}|${lang}`);
    const world = useHeadlineGroup(null, !cached);
    const country = useHeadlineGroup(countryCode, !cached && !!countryCode);
    // The hook returns a fresh object each render; its status and articles are what change.
    const { status: ws, articles: wa } = world;
    const { status: cs, articles: ca } = country;
    const groups = useMemo(
        () => [
            headlineGroupOf('world', { status: ws, articles: wa }),
            ...(countryCode ? [headlineGroupOf('country', { status: cs, articles: ca })] : []),
        ],
        [ws, wa, cs, ca, countryCode],
    );
    const hot = useHotTopics(countryCode, groups);
    useEffect(() => {
        if (hot.fromMera && hot.rows?.length) appHot.set(`${countryCode ?? ''}|${lang}`, { rows: hot.rows, fromMera: true });
    }, [hot.fromMera, hot.rows, countryCode, lang]);
    return cached ? { rows: cached.rows, loading: false, fromMera: true } : hot;
}

/** Tests: forget the process cache. */
export function resetAppHotTopics(): void {
    appHot.clear();
}
