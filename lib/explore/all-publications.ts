// The news of all the reader's publications as one list, newest first, put together on the phone from the
// per-publication lists. A request names one publication, never the reader's list of them; the server can
// still see that one phone asked for them in the same moment. Never more than two stories in a row from one
// publication while another has any left.
//
// The first stories wait for every publication's first page, and a publication whose loaded stories have run
// out is asked for its next page before the list goes on: a story that came later would else belong above
// one already shown. Neither wait is longer than ROUND_LIMIT_MS.
import type { PublisherArticlesPage } from '@/lib/article-service';
import type { NewsArticle } from '@/lib/generated/graphql-types';

/** Publications asked at the same time. */
export const PUBLICATIONS_AT_ONCE = 4;
/** Stories asked of a publication at a time. */
export const STORIES_PER_PUBLICATION = 10;
/** The longest a page waits for all its requests together. */
export const ROUND_LIMIT_MS = 8000;
/** How long what was loaded is shown again without asking. */
export const FRESH_MS = 5 * 60_000;
const IN_A_ROW = 2;

type FetchNewest = (publisherId: string, after: string | undefined, first: number) => Promise<PublisherArticlesPage>;

/** One publication's stories not in the list yet. */
interface Source {
    readonly id: string;
    rows: NewsArticle[];
    after: string | undefined;
    more: boolean;
}

const time = (a: NewsArticle): number => Date.parse(a.pubDate) || 0;

/** A `fetchPage` over all of them. Its cursor is a place in the list it has built, so a page can be asked
 *  again. `back`: the reader came back to the list, so a fresh one is shown as it is. */
export function allPublicationsPages(publisherIds: readonly string[], fetchNewest: FetchNewest) {
    const start = () => {
        const sources: Source[] = publisherIds.map((id) => ({ id, rows: [], after: undefined, more: true }));
        const seen = new Set<string>();
        const list: { article: NewsArticle; from: Source }[] = [];
        let failure: unknown;

        /** The next page of each, a few at a time, until `until`. Returns the ones that failed or were late. */
        const round = async (due: readonly Source[], until: number): Promise<Source[]> => {
            const missing = new Set(due);
            let over = until <= Date.now();
            let next = 0;
            const worker = async () => {
                while (!over && next < due.length) {
                    const source = due[next++];
                    try {
                        const page = await fetchNewest(source.id, source.after, STORIES_PER_PUBLICATION);
                        if (over) return;
                        source.after = page.pageInfo?.endCursor ?? undefined;
                        source.more = !!page.pageInfo?.hasNextPage && !!source.after;
                        const fresh = (page.articles ?? []).filter((a) => a?._id && !seen.has(a._id));
                        for (const a of fresh) seen.add(a._id);
                        source.rows.push(...fresh.sort((a, b) => time(b) - time(a)));
                        missing.delete(source);
                    } catch (error) {
                        failure = error;
                    }
                }
            };
            let timer: ReturnType<typeof setTimeout> | undefined;
            const limit = new Promise<void>((resolve) => {
                timer = setTimeout(resolve, Math.max(0, until - Date.now()));
            });
            await Promise.race([Promise.all(Array.from({ length: PUBLICATIONS_AT_ONCE }, worker)), limit]);
            clearTimeout(timer);
            over = true;
            return [...missing];
        };

        /** Stories `at` to `length`, if there are that many. A next page that fails is asked again next time. */
        const extend = async (at: number, length: number, until: number) => {
            let missing: Source[] = [];
            // One that is late is asked again for the next page, so its stories come further down.
            if (at === 0 && list.length === 0) missing = await round(sources, until);
            while (list.length < length) {
                const dry = sources.filter((s) => s.rows.length === 0 && s.more && !missing.includes(s));
                if (dry.length > 0) {
                    missing.push(...(await round(dry, until)));
                    continue;
                }
                const left = sources.filter((s) => s.rows.length > 0);
                if (left.length === 0) break;
                const last = list.slice(-IN_A_ROW);
                const repeated = last.length === IN_A_ROW && last.every((r) => r.from === last[0].from) ? last[0].from : null;
                const others = left.filter((s) => s !== repeated);
                const from = (others.length > 0 ? others : left).reduce((a, b) => (time(b.rows[0]) > time(a.rows[0]) ? b : a));
                list.push({ article: from.rows.shift()!, from });
            }
            // Nothing to show and someone did not answer: that is no empty list.
            if (list.length <= at && missing.length > 0) throw failure ?? new Error('no publication answered in time');
        };

        // One at a time: two pages asked together would both load the same stories.
        let queue: Promise<unknown> = Promise.resolve();
        const page = (at: number, first: number): Promise<PublisherArticlesPage> => {
            const work = queue.then(() => extend(at, at + first, Date.now() + ROUND_LIMIT_MS));
            queue = work.catch(() => undefined);
            return work.then(() => ({
                articles: list.slice(at, at + first).map((r) => r.article),
                pageInfo: {
                    endCursor: String(Math.min(at + first, list.length)),
                    hasNextPage: list.length > at + first || sources.some((s) => s.rows.length > 0 || s.more),
                    pageSize: first,
                },
                itemCursors: [],
                orderApplied: true,
            }));
        };
        return { page };
    };

    let run: ReturnType<typeof start> | null = null;
    let latest: ReturnType<typeof start> | null = null;
    let loadedAt = 0;
    let opening: Promise<PublisherArticlesPage> | null = null;
    const open = async (first: number) => {
        const next = start();
        latest = next;
        const page = await next.page(0, first);
        // A refresh that failed keeps the list on screen, so its next page must still come from it. A load
        // that a refresh has overtaken never takes its place.
        if (latest === next) {
            run = next;
            loadedAt = Date.now();
        }
        return page;
    };
    return async (after: string | undefined, first: number, back = false): Promise<PublisherArticlesPage> => {
        if (after !== undefined && run) return run.page(Number(after), first);
        if (back && opening) return opening;
        if (back && run && Date.now() - loadedAt < FRESH_MS) return run.page(0, first);
        const work = open(first);
        opening = work;
        try {
            return await work;
        } finally {
            if (opening === work) opening = null;
        }
    };
}

let kept: { readonly key: string; readonly fetchPage: ReturnType<typeof allPublicationsPages> } | null = null;

/** The same, kept in memory while the reader's publications stay the same: switching sides unmounts the list. */
export function keptAllPublicationsPages(publisherIds: readonly string[], fetchNewest: FetchNewest) {
    const key = [...publisherIds].sort().join();
    if (kept?.key !== key) kept = { key, fetchPage: allPublicationsPages(publisherIds, fetchNewest) };
    return kept.fetchPage;
}

export function forgetAllPublications(): void {
    kept = null;
}
