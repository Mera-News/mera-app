// "By priority" and "Newest first", shared by the Feed and a fact's page.
import { compareStories, type OrderedStory, type StorySort } from '@/components/custom/feed/story-order';

const s = (id: string, relevance: number, pubDateMs: number, unread = false): OrderedStory => ({ id, relevance, pubDateMs, unread });
const order = (sort: StorySort, rows: OrderedStory[]) => [...rows].sort(compareStories(sort)).map((r) => r.id);

it('by priority: High, Medium, Low, unread last; the score inside a band does not count', () => {
  expect(order('priority', [s('unread', 0.9, 9, true), s('low', 0.45, 8), s('med', 0.7, 7), s('highOld', 0.95, 1), s('highNew', 0.81, 2)])).toEqual([
    'highNew',
    'highOld',
    'med',
    'low',
    'unread',
  ]);
});

it('newest first: the date alone', () => {
  expect(order('newest', [s('high', 0.9, 1), s('low', 0.45, 3), s('unread', 0, 2, true)])).toEqual(['low', 'unread', 'high']);
});

it.each(['priority', 'newest'] as const)('%s: equal rows go by id, whichever way they came', (sort) => {
  const rows = [s('b', 0.9, 5), s('a', 0.9, 5), s('c', 0.9, 5)];
  expect(order(sort, rows)).toEqual(['a', 'b', 'c']);
  expect(order(sort, [...rows].reverse())).toEqual(['a', 'b', 'c']);
});
