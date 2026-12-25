// About you's numbers: one pass over the Feed's selector for all facts, only while the page is open,
// and what was read is read again each time it opens. Real store, database and settings.
import { factStats } from '@/components/custom/facts/fact-stats';
import { useFactRows, type FactRows } from '@/components/custom/facts/use-fact-rows';
import { addFact } from '@/lib/database/services/fact-service';
import { setSetting } from '@/lib/database/services/setting-service';
import { createTopics, stampTopicSignals } from '@/lib/database/services/topic-service';
import { buildFactRows } from '@/lib/stores/fact-rows-selector';
import { loadSectionSnapshots } from '@/lib/stores/section-snapshots';
import { FEED_CARD_STATE_SETTING_KEY } from '@/lib/stores/feed-order-store';
import { useForYouStore, type ForYouSuggestion } from '@/lib/stores/for-you-store';
import { renderHookInScreen } from '@/test/helpers';
import { act, waitFor } from '@testing-library/react-native';

jest.mock('@/lib/stores/fact-rows-selector', () => {
  const actual = jest.requireActual('@/lib/stores/fact-rows-selector');
  return { ...actual, buildFactRows: jest.fn(actual.buildFactRows) };
});

jest.mock('@/lib/stores/section-snapshots', () => {
  const actual = jest.requireActual('@/lib/stores/section-snapshots');
  return { ...actual, loadSectionSnapshots: jest.fn(actual.loadSectionSnapshots) };
});

const passes = jest.mocked(buildFactRows);
const personaReads = jest.mocked(loadSectionSnapshots);

const TITLES: Record<string, string> = {
  a: 'Mayor opens new cycle bridge',
  b: 'Harbour strike halts container ships',
};
const story = (id: string, topicId: string, extra: Partial<ForYouSuggestion> = {}) =>
  ({
    _id: id,
    articleId: id,
    status: 'complete',
    relevance: 0.9,
    reason: 'because',
    // Distinct words, or the selector folds the rows into one story.
    title_en: TITLES[id] ?? `Story${id} about${id} item${id}`,
    title_original: null,
    language_code: 'en',
    country_code: null,
    publication_name: `Paper ${id}`,
    image_url: null,
    clusters: [],
    userTopicIds: [],
    matchedTopics: [{ topicId, text: 'cycling' }],
    firstPubDate: new Date(Date.now() - 60_000).toISOString(),
    createdAt: new Date(Date.now() - 60_000).toISOString(),
    ...extra,
  }) as unknown as ForYouSuggestion;

const addFactWithTopic = async (statement: string, text: string) => {
  const fact = await addFact(statement);
  const [topic] = await createTopics([{ factId: fact.id, text, weight: 1 }]);
  return { factId: fact.id, topicId: topic.id };
};
const setRows = (suggestions: ForYouSuggestion[]) => act(async () => useForYouStore.setState({ suggestions }));
const open = () =>
  renderHookInScreen((p: { active: boolean }) => useFactRows('s1', p.active), { initialProps: { active: true } });
const unread = (rows: FactRows | null, factId: string) =>
  rows && factStats(rows.rows.get(factId), rows.read, rows.topics.get(factId))?.unread;
const settle = () => act(async () => void (await new Promise((r) => setTimeout(r, 50))));

afterEach(async () => {
  await setRows([]);
});

it('counts fewer after a story was read while the page was closed', async () => {
  const { factId, topicId } = await addFactWithTopic('I cycle to work', 'cycling');
  await createTopics([{ factId, text: 'bike lanes', weight: 0 }]);
  const signal = Date.now() - 5 * 86_400_000;
  await stampTopicSignals(new Map([['cycling', signal]]), new Set(['llm', 'user', 'combo', 'migration', 'feedback', 'tracked']));
  await setRows([story('a', topicId), story('b', topicId)]);

  const { result, rerender } = await open();
  await waitFor(() => expect(unread(result.current, factId)).toBe(2));
  expect(result.current?.topics.get(factId)).toEqual({ count: 1, lastSignalMs: signal });

  await rerender({ active: false });
  await act(() => setSetting(FEED_CARD_STATE_SETTING_KEY, JSON.stringify({ states: { a: ['v', Date.now()] } })));
  expect(unread(result.current, factId)).toBe(2);
  await rerender({ active: true });
  await waitFor(() => expect(unread(result.current, factId)).toBe(1));
});

it('makes no pass while closed, and none before it was ever opened', async () => {
  const { factId, topicId } = await addFactWithTopic('I sail at weekends', 'sailing');
  await setRows([story('a', topicId)]);
  const { result, rerender } = await renderHookInScreen((p: { active: boolean }) => useFactRows('s1', p.active), {
    initialProps: { active: false },
  });
  await settle();
  expect(result.current).toBeNull();
  expect(passes).not.toHaveBeenCalled();

  await rerender({ active: true });
  await waitFor(() => expect(unread(result.current, factId)).toBe(1));
  await rerender({ active: false });
  passes.mockClear();
  await setRows([story('a', topicId), story('b', topicId)]);
  await settle();
  expect(passes).not.toHaveBeenCalled();
  expect(unread(result.current, factId)).toBe(1);
});

it('reads nothing while the page is hidden, once when it opens, and again on the way back', async () => {
  const { factId, topicId } = await addFactWithTopic('I row on the Amstel', 'rowing');
  await setRows([story('a', topicId)]);
  const { result, rerender } = await renderHookInScreen((p: { active: boolean }) => useFactRows('s1', p.active), {
    initialProps: { active: false },
  });
  await settle();
  expect(personaReads).not.toHaveBeenCalled();

  await rerender({ active: true });
  await waitFor(() => expect(result.current?.topics.get(factId)?.count).toBe(1));
  await settle();
  expect(personaReads).toHaveBeenCalledTimes(1);

  await rerender({ active: false });
  await act(() => createTopics([{ factId, text: 'regatta', weight: 1 }]));
  await settle();
  expect(personaReads).toHaveBeenCalledTimes(1);
  await rerender({ active: true });
  await waitFor(() => expect(result.current?.topics.get(factId)?.count).toBe(2));
  expect(personaReads).toHaveBeenCalledTimes(2);
});

it('drops the low stories of a fact whose level was raised', async () => {
  const { factId, topicId } = await addFactWithTopic('I cycle to work', 'cycling');
  await setRows([story('a', topicId), story('low', topicId, { relevance: 0.45 })]);
  const { result } = await open();
  await waitFor(() => expect(unread(result.current, factId)).toBe(2));
  await setRows([story('a', topicId, { factLevelFloor: 0.6 }), story('low', topicId, { relevance: 0.45, factLevelFloor: 0.6 })]);
  await waitFor(() => expect(unread(result.current, factId)).toBe(1));
});

it('takes one pass for 100 facts and 1,800 rows', async () => {
  const facts: { factId: string; topicId: string }[] = [];
  for (let i = 0; i < 100; i++) facts.push(await addFactWithTopic(`Fact ${i}`, `topic ${i}`));
  await setRows(Array.from({ length: 1800 }, (_, i) => story(`r${i}`, facts[i % 100].topicId)));
  const { result } = await open();
  await waitFor(() => expect(result.current?.rows.size).toBe(100), { timeout: 30_000 });
  await settle();
  expect(passes).toHaveBeenCalledTimes(1);
}, 60_000);
