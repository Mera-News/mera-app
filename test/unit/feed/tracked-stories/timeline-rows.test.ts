// buildTimelineRows: day headings and check-gap rows placed among a story's entries, newest first.
import {
    buildTimelineRows,
    type TimelineEntry,
    type TimelineRow,
} from '@/components/custom/tracked-stories/merge-timeline';

const DAY = 86_400_000;
const T = Date.UTC(2026, 11, 10, 12);
const entry = (articleId: string, pubDateMs: number): TimelineEntry =>
    ({ head: { articleId, title: articleId, pubDateMs }, copies: [] }) as unknown as TimelineEntry;
const label = (ms: number) => `d${Math.floor((T - ms) / DAY)}`;
const shape = (rows: TimelineRow[]) =>
    rows.map((r) => (r.kind === 'card' ? r.entry.head.articleId : r.kind === 'day' ? r.label : `gap:${r.key}`));

describe('buildTimelineRows', () => {
    it('with no gaps: one heading per day, then its cards', () => {
        const rows = buildTimelineRows([entry('a', T), entry('b', T - 1000), entry('c', T - 2 * DAY)], [], label);
        expect(shape(rows)).toEqual(['d0', 'a', 'b', 'd2', 'c']);
    });

    it('puts a gap before the first story published before it ended, ahead of that story\'s heading', () => {
        const gap = { fromMs: T - 6 * DAY, toMs: T - 3 * DAY };
        const rows = buildTimelineRows([entry('a', T), entry('c', T - 5 * DAY)], [gap], label);
        expect(shape(rows)).toEqual(['d0', 'a', `gap:gap-${gap.fromMs}-${gap.toMs}`, 'd5', 'c']);
        expect(rows[2]).toEqual({ kind: 'gap', key: `gap-${gap.fromMs}-${gap.toMs}`, fromMs: gap.fromMs, toMs: gap.toMs });
    });

    it('orders several gaps newest first, puts one newer than every story on top and one older last', () => {
        const newer = { fromMs: T - DAY, toMs: T + DAY };
        const mid = { fromMs: T - 4 * DAY, toMs: T - 3 * DAY };
        const older = { fromMs: T - 20 * DAY, toMs: T - 10 * DAY };
        const rows = buildTimelineRows([entry('a', T), entry('c', T - 5 * DAY)], [older, newer, mid], label);
        const g = (x: { fromMs: number; toMs: number }) => `gap:gap-${x.fromMs}-${x.toMs}`;
        expect(shape(rows)).toEqual([g(newer), 'd0', 'a', g(mid), 'd5', 'c', g(older)]);
    });

    it('a story with no date places no gap and takes no heading; the gap still shows, last', () => {
        const gap = { fromMs: T - 6 * DAY, toMs: T - 3 * DAY };
        expect(shape(buildTimelineRows([entry('seed', 0)], [gap], label))).toEqual(['seed', `gap:gap-${gap.fromMs}-${gap.toMs}`]);
    });

    it('gaps alone, with no stories, are still listed', () => {
        const gap = { fromMs: 1, toMs: 2 };
        expect(shape(buildTimelineRows([], [gap], label))).toEqual(['gap:gap-1-2']);
    });
});
