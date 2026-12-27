// The Publications side's All list, put together from one list per publication (lib/explore/all-publications).
import { allPublicationsPages, PUBLICATIONS_AT_ONCE, STORIES_PER_PUBLICATION } from '@/lib/explore/all-publications';

/** Stories of one publication, newest first; the number is hours since midnight. */
type Shelf = Record<string, readonly number[]>;
const article = (id: string, hour: number) => ({ _id: `${id}${hour}`, pubDate: new Date(Date.UTC(2026, 11, 27) + hour * 60_000).toISOString() });

const over = (shelf: Shelf) => {
    const asked: string[] = [];
    let running = 0;
    let most = 0;
    const down = new Set<string>();
    const fetchPage = allPublicationsPages(Object.keys(shelf), async (id, after, first) => {
        asked.push(id);
        most = Math.max(most, ++running);
        await new Promise((r) => setTimeout(r, 1));
        running -= 1;
        if (down.has(id)) throw new Error('down');
        const at = Number(after ?? 0);
        const rows = shelf[id].slice(at, at + first);
        return {
            articles: rows.map((h) => article(id, h)) as never,
            pageInfo: { endCursor: String(at + first), hasNextPage: shelf[id].length > at + first, pageSize: first },
            itemCursors: [],
            orderApplied: true,
        };
    });
    const ids = async (after: string | undefined, first: number) => {
        const page = await fetchPage(after, first);
        return { ids: page.articles.map((a) => a._id), after: page.pageInfo.endCursor ?? undefined, more: page.pageInfo.hasNextPage };
    };
    return { ids, asked, down, most: () => most };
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

it('a next page that fails is asked again and loses no story', async () => {
    const all = over({ a: hours(50, 15), b: hours(40, 2) });
    const first = await all.ids(undefined, 6);
    all.down.add('a');
    await expect(all.ids(first.after, 10)).rejects.toThrow('down');
    all.down.delete('a');
    const next = await all.ids(first.after, 20);
    expect([...first.ids, ...next.ids].sort()).toEqual([...hours(50, 15).map((h) => `a${h}`), ...hours(40, 2).map((h) => `b${h}`)].sort());
});
