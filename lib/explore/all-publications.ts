// The news of all the reader's publications as one list, newest first, put together on the phone from the
// per-publication lists: one ordinary request per publication, so no request ever says which ones belong
// together. Never more than two stories in a row from one publication while another has any left.
//
// The first stories wait for every publication's first page, and a publication whose loaded stories have run
// out is asked for its next page before the list goes on: a story that came later would else belong above
// one already shown.
import type { PublisherArticlesPage } from '@/lib/article-service';
import type { NewsArticle } from '@/lib/generated/graphql-types';

/** Publications asked at the same time. */
export const PUBLICATIONS_AT_ONCE = 4;
/** Stories asked of a publication at a time. */
export const STORIES_PER_PUBLICATION = 10;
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

/** Runs `job` for each item, a few at a time. */
async function fewAtOnce<T>(items: readonly T[], job: (item: T) => Promise<void>): Promise<void> {
    let next = 0;
    const worker = async () => {
        while (next < items.length) await job(items[next++]);
    };
    await Promise.all(Array.from({ length: PUBLICATIONS_AT_ONCE }, worker));
}

/** A `fetchPage` over all of them. Its cursor is a place in the list it has built, so a page can be asked again. */
export function allPublicationsPages(publisherIds: readonly string[], fetchNewest: FetchNewest) {
    const start = () => {
        const sources: Source[] = publisherIds.map((id) => ({ id, rows: [], after: undefined, more: true }));
        const seen = new Set<string>();
        const list: { article: NewsArticle; from: Source }[] = [];

        const load = async (source: Source) => {
            const page = await fetchNewest(source.id, source.after, STORIES_PER_PUBLICATION);
            source.after = page.pageInfo?.endCursor ?? undefined;
            source.more = !!page.pageInfo?.hasNextPage && !!source.after;
            const fresh = (page.articles ?? []).filter((a) => a?._id && !seen.has(a._id));
            for (const a of fresh) seen.add(a._id);
            source.rows.push(...fresh.sort((a, b) => time(b) - time(a)));
        };

        /** Every publication's first page. One that fails is left out until the next refresh. */
        const open = async () => {
            let failure: unknown;
            let failed = 0;
            await fewAtOnce(sources, async (source) => {
                try {
                    await load(source);
                } catch (error) {
                    failure = error;
                    failed += 1;
                    source.more = false;
                }
            });
            if (failed === sources.length && failed > 0) throw failure;
        };

        /** The list, at least `length` long if there is that much. A page that fails is asked again next time. */
        const extend = async (length: number) => {
            while (list.length < length) {
                const dry = sources.filter((s) => s.rows.length === 0 && s.more);
                if (dry.length > 0) {
                    await fewAtOnce(dry, load);
                    continue;
                }
                const left = sources.filter((s) => s.rows.length > 0);
                if (left.length === 0) return;
                const last = list.slice(-IN_A_ROW);
                const repeated = last.length === IN_A_ROW && last.every((r) => r.from === last[0].from) ? last[0].from : null;
                const others = left.filter((s) => s !== repeated);
                const from = (others.length > 0 ? others : left).reduce((a, b) => (time(b.rows[0]) > time(a.rows[0]) ? b : a));
                list.push({ article: from.rows.shift()!, from });
            }
        };

        // One at a time: two pages asked together would both load the same stories.
        let queue: Promise<unknown> = open();
        const page = (at: number, first: number): Promise<PublisherArticlesPage> => {
            const work = queue.then(() => extend(at + first));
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
    return async (after: string | undefined, first: number): Promise<PublisherArticlesPage> => {
        if (after !== undefined && run) return run.page(Number(after), first);
        const next = start();
        const page = await next.page(0, first);
        // A refresh that failed keeps the list on screen, so its next page must still come from it.
        run = next;
        return page;
    };
}
