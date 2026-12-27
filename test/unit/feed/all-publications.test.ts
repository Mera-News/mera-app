// The Publications side's All list, put together from one list per publication (lib/explore/all-publications).
import { allPublicationsPages, FRESH_MS, PUBLICATIONS_AT_ONCE, ROUND_LIMIT_MS, STORIES_PER_PUBLICATION } from '@/lib/explore/all-publications';

/** Stories of one publication, newest first; the number is hours since midnight. */
type Shelf = Record<string, readonly number[]>;
const article = (id: string, hour: number) => ({ _id: `${id}${hour}`, pubDate: new Date(Date.UTC(2026, 11, 27) + hour * 60_000).toISOString() });

const over = (shelf: Shelf, takes = 1) => {
    const asked: string[] = [];
    let running = 0;
    let most = 0;
    const down = new Set<string>();
    const slow = new Set<string>();
    const late = { ms: ROUND_LIMIT_MS + 1000 };
    const fetchPage = allPublicationsPages(Object.keys(shelf), async (id, after, first) => {
        asked.push(id);
        most = Math.max(most, ++running);
        const stories = shelf[id];
        await new Promise((r) => setTimeout(r, slow.has(id) ? late.ms : takes));
        running -= 1;
        if (down.has(id)) throw new Error('down');
        const at = Number(after ?? 0);
        const rows = stories.slice(at, at + first);
        return {
            articles: rows.map((h) => article(id, h)) as never,
            pageInfo: { endCursor: String(at + first), hasNextPage: stories.length > at + first, pageSize: first },
            itemCursors: [],
            orderApplied: true,
        };
    });
    const ids = async (after: string | undefined, first: number, back = false) => {
        const page = await fetchPage(after, first, back);
        return { ids: page.articles.map((a) => a._id), after: page.pageInfo.endCursor ?? undefined, more: page.pageInfo.hasNextPage };
    };
    return { ids, asked, down, slow, late, most: () => most };
};
const hours = (from: number, count: number) => Array.from({ length: count }, (_, i) => from - i);

it('newest first, and never more than two in a row from one while another has any left', async () => {
    const { ids } = over({ a: [90, 80, 70, 60], b: [50], c: [40, 30, 20] });
    const page = await ids(undefined, 20);
    // The last of c has nobody left to stand beside.
    expect(page.ids).toEqual(['a90', 'a80', 'b50', 'a70', 'a60', 'c40', 'c30', 'c20']);
    expect(page.more).toBe(false);
});

it('asks thirty publications a few at a time, each once for the first screen', async () => {
    const shelf = Object.fromEntries(Array.from({ length: 30 }, (_, i) => [`p${i}-`, hours(900 - i, 40)]));
    const all = over(shelf);
    const first = await all.ids(undefined, 20);
    expect(first.ids).toHaveLength(20);
    expect(all.asked).toHaveLength(30);
    expect(all.most()).toBe(PUBLICATIONS_AT_ONCE);
});

it('asks a publication for more only once its stories run out, so nothing lands above a story shown before', async () => {
    const all = over({ busy: hours(500, 25), slow: hours(480, 12) });
    const seen: string[] = [];
    let after: string | undefined;
    for (let more = true; more; ) {
        const page = await all.ids(after, 10);
        seen.push(...page.ids);
        after = page.after;
        more = page.more;
    }
    expect(new Set(seen).size).toBe(37);
    const of = (id: string) => seen.filter((x) => x.startsWith(id));
    expect(of('busy')).toEqual(hours(500, 25).map((h) => `busy${h}`));
    expect(of('slow')).toEqual(hours(480, 12).map((h) => `slow${h}`));
    expect(all.asked.filter((id) => id === 'busy')).toHaveLength(Math.ceil(25 / STORIES_PER_PUBLICATION));
});

it('a publication that fails at first is left out; all of them failing is a failure', async () => {
    const all = over({ a: [9], b: [8] });
    all.down.add('a');
    expect((await all.ids(undefined, 20)).ids).toEqual(['b8']);
    all.down.add('b');
    await expect(all.ids(undefined, 20)).rejects.toThrow('down');
    // The failed refresh leaves the list it was refreshing as it was.
    expect((await all.ids('0', 20)).ids).toEqual(['b8']);
});

it('some failing and the rest having none is a failure, not an empty list', async () => {
    const all = over({ a: [9], b: [] });
    all.down.add('a');
    await expect(all.ids(undefined, 20)).rejects.toThrow('down');
    all.down.delete('a');
    expect((await all.ids(undefined, 20)).ids).toEqual(['a9']);
});

it('a next page that fails shows what is loaded, then is asked again and loses no story', async () => {
    const all = over({ a: hours(50, 15), b: hours(40, 12) });
    const first = await all.ids(undefined, 6);
    all.down.add('a');
    const loaded = await all.ids(first.after, 20);
    expect(loaded.ids.length).toBeGreaterThan(0);
    expect(loaded.more).toBe(true);
    // Nothing loaded is left: now it is an error, with its Try again.
    await expect(all.ids(loaded.after, 20)).rejects.toThrow('down');
    all.down.delete('a');
    const next = await all.ids(loaded.after, 20);
    expect([...first.ids, ...loaded.ids, ...next.ids].sort()).toEqual([...hours(50, 15).map((h) => `a${h}`), ...hours(40, 12).map((h) => `b${h}`)].sort());
});

describe('on the clock', () => {
    beforeEach(() => jest.useFakeTimers());
    afterEach(() => jest.useRealTimers());
    const after = async <T,>(ms: number, work: Promise<T>): Promise<T> => {
        work.catch(() => undefined);
        await jest.advanceTimersByTimeAsync(ms);
        return Promise.race([work, Promise.reject(new Error('still waiting'))]);
    };

    it('the first screen has one limit: what has come is shown, and what is late comes further down', async () => {
        const all = over({ a: [9], b: [8], c: [7] });
        all.slow.add('b');
        const page = await after(ROUND_LIMIT_MS, all.ids(undefined, 20));
        expect(page).toEqual({ ids: ['a9', 'c7'], after: '2', more: true });
        // Its late answer changes nothing on screen.
        await jest.advanceTimersByTimeAsync(5000);
        all.slow.delete('b');
        expect(await after(5, all.ids(page.after, 20))).toEqual({ ids: ['b8'], after: '3', more: false });
        expect((await after(5, all.ids('0', 20))).ids).toEqual(['a9', 'c7', 'b8']);
    });

    it('on a slow connection the end of the list holds every publication', async () => {
        const shelf = Object.fromEntries(Array.from({ length: 20 }, (_, i) => [`p${i}-`, [900 - i]]));
        const all = over(shelf, 3000);
        const seen: string[] = [];
        let page = await after(ROUND_LIMIT_MS, all.ids(undefined, 20));
        for (seen.push(...page.ids); page.more; seen.push(...page.ids)) page = await after(ROUND_LIMIT_MS, all.ids(page.after, 20));
        expect(new Set(seen).size).toBe(20);
    });

    it('a refresh during the first load wins, whichever ends last', async () => {
        const shelf = { a: hours(50, 15) };
        const all = over(shelf);
        all.late.ms = 3000;
        all.slow.add('a');
        void all.ids(undefined, 10);
        await jest.advanceTimersByTimeAsync(0);
        all.slow.delete('a');
        shelf.a = hours(51, 16);
        const page = await after(5, all.ids(undefined, 10));
        expect(page.ids[0]).toBe('a51');
        await jest.advanceTimersByTimeAsync(3000);
        expect((await after(5, all.ids(page.after, 10))).ids).toEqual(hours(41, 6).map((h) => `a${h}`));
    });

    it('the limit is for the whole first screen, a second page of one publication included', async () => {
        const all = over({ a: hours(50, 15) });
        const work = all.ids(undefined, 20);
        await jest.advanceTimersByTimeAsync(0);
        all.slow.add('a');
        const page = await after(ROUND_LIMIT_MS, work);
        expect(page.ids).toHaveLength(10);
        expect(page.more).toBe(true);
    });

    it('nothing in time is a failure', async () => {
        const all = over({ a: [9] });
        all.slow.add('a');
        await expect(after(ROUND_LIMIT_MS, all.ids(undefined, 20))).rejects.toThrow('in time');
    });

    it('coming back shows what is loaded while it is fresh; a refresh always asks', async () => {
        const all = over({ a: [9], b: [8] });
        // Left and opened again before it had loaded.
        const both = [all.ids(undefined, 20, true), all.ids(undefined, 20, true)];
        expect((await after(5, Promise.all(both)))[1].ids).toEqual(['a9', 'b8']);
        await after(FRESH_MS - 10, all.ids(undefined, 20, true));
        expect(all.asked).toHaveLength(2);
        await after(5, all.ids(undefined, 20));
        expect(all.asked).toHaveLength(4);
        await jest.advanceTimersByTimeAsync(FRESH_MS);
        await after(5, all.ids(undefined, 20, true));
        expect(all.asked).toHaveLength(6);
    });
});
