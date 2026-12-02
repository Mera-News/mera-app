// The onboarding news area, derived: one group per saved answer, from data the app already holds.
// Pure (no React, no I/O): the hook feeds it headline pages, the feed's stored rows and the answers,
// and re-runs it as they change. Nothing here is stored, so a resume rebuilds the same groups.
//
// Groups come newest answer first, world last, at most 5 cards each (PLAN decisions 1 and 8).
// Each news page shows one of them, picked by `pageGroup`.
import type { NewsArticle } from '@/lib/generated/graphql-types';
import { bandOf } from '@/lib/news-harness/feed-select/ownership';
import type { ForYouSuggestion } from '@/lib/stores/for-you-store';

export const GROUP_CARD_CAP = 5;
/** After this long on screen with no note, the shimmer stops and the headline shows alone. */
export const WHY_TIMEOUT_MS = 20_000;
/**
 * A follow or fact group with no rows keeps looking until a feed sync that started after its answer was
 * ready has finished (that sync asked the server and found nothing), and at most this long after the
 * answer, then says "nothing yet". A fixed 30 s once fired before the first sync had even finished.
 */
export const NOTHING_YET_MAX_MS = 120_000;
/** A fact's news is the feed's own window. */
const FACT_WINDOW_MS = 48 * 60 * 60 * 1000;
/** Mirrors `REASON_RELEVANCE_THRESHOLD`: under it a read row is discarded and gets no note. */
const GATE = 0.4;

export type WhyState = 'reading' | 'writing' | 'done' | 'timedOut';

export type OnboardingCard =
    | { kind: 'headline'; key: string; article: NewsArticle }
    | { kind: 'row'; key: string; suggestion: ForYouSuggestion }
    | { kind: 'fact'; key: string; suggestion: ForYouSuggestion; why: WhyState; leaving?: true };

export type OnboardingGroupKind = 'world' | 'country' | 'follow' | 'fact';
export type OnboardingGroupStatus = 'loading' | 'ready' | 'empty' | 'offline' | 'error';

export type OnboardingNewsGroup = {
    key: string;
    kind: OnboardingGroupKind;
    subject?: string;
    /** Follow groups: the followed story's id. */
    storyId?: string;
    status: OnboardingGroupStatus;
    cards: OnboardingCard[];
    createdAt: number;
};

export type HeadlinePage = { status: OnboardingGroupStatus; articles: readonly NewsArticle[] };

/** Group key -> card key -> epoch ms the card was first shown. */
export type ShownLedger = Readonly<Record<string, Readonly<Record<string, number>>>>;

export type NewsGroupInput = {
    world: HeadlinePage;
    /** Null until the country step is answered. */
    country: (HeadlinePage & { createdAt: number; subject?: string }) | null;
    suggestions: readonly ForYouSuggestion[];
    /** `topicsReadyAt`: when the fact's topics landed (what a sync searches with); null while they are being made. */
    facts: readonly { id: string; statement: string; createdAt: number; topicsReadyAt: number | null }[];
    /** Active followed stories; `topicId` null for a legacy story that has only member ids. */
    stories: readonly { id: string; label: string; topicId: string | null; memberIds: readonly string[]; createdAt: number }[];
    now: number;
    shown: ShownLedger;
    /** When the newest feed sync seen to finish had STARTED; null until one finishes. */
    syncedFrom: number | null;
};

const isTerminal = (s: ForYouSuggestion) => s.status === 'excluded' || s.status === 'already_read';
const publishedMs = (s: ForYouSuggestion) => Date.parse(s.firstPubDate || s.createdAt) || 0;
const newestFirst = (a: ForYouSuggestion, b: ForYouSuggestion) => publishedMs(b) - publishedMs(a);
const hasNote = (s: ForYouSuggestion) => s.status === 'complete' && s.reason.trim() !== '';
/** Mera left it out: under the gate with no note, or its note failed for good (Discarded on the Feed). */
const isDiscarded = (s: ForYouSuggestion) =>
    s.status === 'reason_skipped' || (s.status === 'complete' && s.relevance < GATE && !hasNote(s));
/** Read and kept. A kept row with no note (Skip reasons on) has nothing more coming. */
const isKept = (s: ForYouSuggestion) => s.status === 'complete' && !isDiscarded(s);
/** One card per story: the Feed shows a story once, so the preview must too. */
const storyGroupKey = (s: ForYouSuggestion): string => {
    if (s.storyKey) return s.storyKey;
    const scid = s.clusters?.find((c) => c.stableClusterId)?.stableClusterId;
    return scid ?? `article:${s._id}`;
};
/** Drop a suggestion whose story is already represented (first wins, so sort before calling). */
function onePerStory(rows: readonly ForYouSuggestion[]): ForYouSuggestion[] {
    const seen = new Set<string>();
    const out: ForYouSuggestion[] = [];
    for (const s of rows) {
        const key = storyGroupKey(s);
        if (seen.has(key)) continue;
        seen.add(key);
        out.push(s);
    }
    return out;
}
/** No rows yet: looking until a sync that started once the answer was ready has finished, or the cap passes. */
const noRowsStatus = (
    readyAt: number | null,
    createdAt: number,
    syncedFrom: number | null,
    now: number,
): OnboardingGroupStatus => {
    const searched = readyAt !== null && syncedFrom !== null && syncedFrom >= readyAt;
    return searched || now - createdAt >= NOTHING_YET_MAX_MS ? 'empty' : 'loading';
};

function headlineGroup(
    key: 'world' | 'country',
    page: HeadlinePage,
    createdAt: number,
    subject?: string,
): OnboardingNewsGroup {
    const cards = page.articles.slice(0, GROUP_CARD_CAP).map((article): OnboardingCard => ({ kind: 'headline', key: `headline:${article._id}`, article }));
    const status = page.status === 'ready' && cards.length === 0 ? 'empty' : page.status;
    return { key, kind: key, status, cards, createdAt, ...(subject ? { subject } : {}) };
}

function followGroup(
    story: NewsGroupInput['stories'][number],
    rows: readonly ForYouSuggestion[],
    now: number,
    syncedFrom: number | null,
): OnboardingNewsGroup {
    const members = new Set(story.memberIds);
    const cards = onePerStory(
        rows
            .filter((s) => !isTerminal(s))
            .filter((s) =>
                story.topicId != null ? s.matchedTopics.some((m) => m.topicId === story.topicId) : members.has(s.articleId),
            )
            .sort(newestFirst),
    )
        .slice(0, GROUP_CARD_CAP)
        .map((suggestion): OnboardingCard => ({ kind: 'row', key: `row:${suggestion._id}`, suggestion }));
    return {
        key: `follow:${story.id}`,
        kind: 'follow',
        storyId: story.id,
        subject: story.label,
        // A follow's topic exists the moment it is saved.
        status: cards.length ? 'ready' : noRowsStatus(story.createdAt, story.createdAt, syncedFrom, now),
        cards,
        createdAt: story.createdAt,
    };
}

function whyOf(s: ForYouSuggestion, shownAt: number | undefined, now: number): WhyState {
    // A discarded card fades with no line: nothing more is coming for it.
    if (isKept(s) || isDiscarded(s)) return 'done';
    if (shownAt !== undefined && now - shownAt >= WHY_TIMEOUT_MS) return 'timedOut';
    return s.status === 'unscored' ? 'reading' : 'writing';
}

function factGroup(
    fact: NewsGroupInput['facts'][number],
    rows: readonly ForYouSuggestion[],
    shown: Readonly<Record<string, number>>,
    now: number,
    syncedFrom: number | null,
): OnboardingNewsGroup {
    const key = `fact:${fact.id}`;
    const mine = rows.filter(
        (s) => !isTerminal(s) && (s.factIds ?? []).includes(fact.id) && now - publishedMs(s) <= FACT_WINDOW_MS,
    );
    // A sample shows only once scored at Medium or above. Once shown it stays, in first-shown order,
    // whatever its score does next; new ones queue behind it, best score first. A discarded card that is
    // on screen goes last and fades out, the rest never appear.
    const discarded = mine.filter(isDiscarded);
    const shownAt = (s: ForYouSuggestion) => shown[`fact:${s._id}`];
    const kept = mine.filter((s) => !isDiscarded(s));
    const stay = kept.filter((s) => shownAt(s) !== undefined).sort((a, b) => shownAt(a)! - shownAt(b)! || b.relevance - a.relevance || newestFirst(a, b));
    const fresh = kept
        .filter((s) => shownAt(s) === undefined && s.status !== 'unscored' && !['SUB_GATE', 'LOW'].includes(bandOf(s.relevance)))
        .sort((a, b) => b.relevance - a.relevance || newestFirst(a, b));
    const live = onePerStory([...stay, ...fresh]).slice(0, GROUP_CARD_CAP);
    const leaving = discarded.filter((s) => shown[`fact:${s._id}`] !== undefined).sort(newestFirst);
    const toCard = (s: ForYouSuggestion, gone?: true): OnboardingCard => ({
        kind: 'fact',
        key: `fact:${s._id}`,
        suggestion: s,
        why: whyOf(s, shown[`fact:${s._id}`], now),
        ...(gone ? { leaving: gone } : {}),
    });
    const cards = [...live.map((s) => toCard(s)), ...leaving.map((s) => toCard(s, true))];
    // Rows that were all discarded: nothing for this fact. No rows at all: topics and the sync may still be coming.
    const status = live.length
        ? 'ready'
        : mine.length
          ? kept.some((s) => s.status === 'unscored') && now - fact.createdAt < NOTHING_YET_MAX_MS
              ? 'loading' // still being scored
              : 'empty'
          : noRowsStatus(fact.topicsReadyAt, fact.createdAt, syncedFrom, now);
    return { key, kind: 'fact', subject: fact.statement, status, cards, createdAt: fact.createdAt };
}

export function buildOnboardingNewsGroups(input: NewsGroupInput): OnboardingNewsGroup[] {
    const groups: OnboardingNewsGroup[] = [
        ...input.stories.map((s) => followGroup(s, input.suggestions, input.now, input.syncedFrom)),
        ...input.facts.map((f) =>
            factGroup(f, input.suggestions, input.shown[`fact:${f.id}`] ?? {}, input.now, input.syncedFrom),
        ),
    ];
    if (input.country) groups.push(headlineGroup('country', input.country, input.country.createdAt, input.country.subject));
    groups.sort((a, b) => b.createdAt - a.createdAt);
    groups.push(headlineGroup('world', input.world, 0));
    return groups;
}

/** The group a news page shows: world or country by kind; follow or fact the nth oldest (1 or 2). */
export function pageGroup(
    groups: readonly OnboardingNewsGroup[],
    kind: 'world' | 'country' | 'follow' | 'fact',
    nth: 1 | 2 = 1,
    /** The saved pick this page holds (its slot), when known: a replaced pick keeps its page. */
    id?: string,
): OnboardingNewsGroup | undefined {
    const ofKind = groups.filter((g) => g.kind === kind);
    if (kind === 'world' || kind === 'country') return ofKind[0];
    const held = id ? ofKind.find((g) => (g.kind === 'follow' ? g.storyId === id : g.key === `fact:${id}`)) : undefined;
    return held ?? [...ofKind].sort((a, b) => a.createdAt - b.createdAt)[nth - 1];
}

/** What the screen remembers between builds: when each fact card was first shown, and which groups it has seen. */
export type ShownState = { readonly shown: ShownLedger; readonly groupKeys: readonly string[] };

/**
 * The next screen memory after a build, or `prev` itself when nothing changed. A fact card gets its
 * first-shown time once; when a group the screen had not seen appears, leaving cards are forgotten,
 * so the next build drops them.
 */
export function nextShownState(prev: ShownState, groups: readonly OnboardingNewsGroup[], now: number): ShownState {
    const keys = groups.map((g) => g.key);
    const added = keys.some((k) => !prev.groupKeys.includes(k));
    let changed = added;
    const shown: Record<string, Record<string, number>> = {};
    for (const g of groups) {
        const ledger: Record<string, number> = { ...(prev.shown[g.key] ?? {}) };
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
        if (Object.keys(ledger).length) shown[g.key] = ledger;
    }
    return changed ? { shown, groupKeys: keys } : prev;
}
