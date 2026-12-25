// Pull to refresh on a list with nothing on the phone to fall back on (a country's Latest, a town):
// the rows on screen stay until a refresh succeeds, and never carry over to another list.
import { act, waitFor } from '@testing-library/react-native';

import type { NewsArticle } from '@/lib/generated/graphql-types';
import { makeUsePublicationArticles } from '@/lib/hooks/use-publication-articles';
import { renderHookInScreen } from '@/test/helpers';

let offline = false;
let answer: 'ok' | 'fail' = 'ok';
let version = 1;

const useList = makeUsePublicationArticles({
  fetchPage: async (id) => {
    if (offline || answer === 'fail') throw new Error('no answer');
    return {
      articles: [{ _id: `${id}-${version}` } as NewsArticle],
      pageInfo: { endCursor: null, hasNextPage: false, pageSize: 20 },
      itemCursors: [],
      orderApplied: true,
    };
  },
  loadLocal: async () => [],
  isOffline: () => offline,
  onReconnect: () => () => {},
});

const open = (id = 'NLD') =>
  renderHookInScreen((p: { id: string }) => useList(p.id, 'NEWEST'), { initialProps: { id } });
type Opened = Awaited<ReturnType<typeof open>>;
const ids = (r: Opened) => r.result.current.articles.map((a) => a._id);
const pull = (r: Opened) => act(() => r.result.current.refresh());

beforeEach(() => {
  offline = false;
  answer = 'ok';
  version = 1;
});

it('offline refresh keeps the rows, and a later one replaces them', async () => {
  const r = await open();
  await waitFor(() => expect(ids(r)).toEqual(['NLD-1']));
  offline = true;
  await pull(r);
  expect(ids(r)).toEqual(['NLD-1']);
  expect(r.result.current.state).toBe('ready');
  offline = false;
  version = 2;
  await pull(r);
  expect(ids(r)).toEqual(['NLD-2']);
});

it('a failed refresh keeps the rows', async () => {
  const r = await open();
  await waitFor(() => expect(ids(r)).toEqual(['NLD-1']));
  answer = 'fail';
  await pull(r);
  expect(ids(r)).toEqual(['NLD-1']);
  expect(r.result.current.refreshing).toBe(false);
});

it('a first load that fails shows its error', async () => {
  answer = 'fail';
  const r = await open();
  await waitFor(() => expect(r.result.current.state).toBe('error'));
  expect(ids(r)).toEqual([]);
});

it.each([
  ['offline', 'offline'],
  ['failing', 'error'],
] as const)('another list never shows the last one rows (%s)', async (how, state) => {
  const r = await open();
  await waitFor(() => expect(ids(r)).toEqual(['NLD-1']));
  if (how === 'offline') offline = true;
  else answer = 'fail';
  await r.rerender({ id: 'DEU' });
  await waitFor(() => expect(r.result.current.state).toBe(state));
  expect(ids(r)).toEqual([]);
});
