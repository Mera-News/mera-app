// Explore for a reader with starred publications: the lists go with the headlines request, the server
// puts their copy in a story's place, and the names are written nowhere. Real: the hook, the stored
// preferences, ArticleService, the app's Apollo links, MSW.
import { inspect } from 'util';
import {
  graphql,
  HttpResponse,
  mockGql,
  mockGqlError,
  renderHookInScreen,
  server,
} from '@/test/helpers';
import { act, waitFor } from '@testing-library/react-native';
import { useScopeArticleList } from '@/components/custom/explore/useScopeArticleList';
import apolloClient from '@/lib/apollo-client';
import { __resetWorldTopicsSupport } from '@/lib/article-service';
import * as preferences from '@/lib/database/services/publication-preference-service';
import { upsertSubscription } from '@/lib/database/services/user-publication-subscription-service';
import type { ExploreScope } from '@/lib/explore/scopes';
import logger from '@/lib/logger';
import { articlesForCountry, newsArticle, stableClusterId } from '@/test/mock-backend/fixtures/articles';

const WORLD: ExploreScope = { id: 'world', kind: 'world', label: '', icon: 'public', countryCodeAlpha3: null };
const NLD: ExploreScope = { id: 'country:NLD', kind: 'country', label: 'Netherlands', icon: 'flag', countryCodeAlpha3: 'NLD' };

const ctx = { origin: 'http://localhost', now: Date.now() };
const LIST = articlesForCountry(null);
const article = (i: number) => newsArticle(LIST[i], ctx);
const row = (story: string | null, i: number) => ({
  __typename: 'TopHeadline',
  stableClusterId: story,
  clusterSize: 3,
  publisherCount: 2,
  article: article(i),
});
const answer = (rows: ReturnType<typeof row>[], endCursor: string | null = null) => ({
  worldHeadlines: {
    __typename: 'WorldHeadlinesResponse',
    headlines: rows,
    pageInfo: { __typename: 'CursorPageInfo', endCursor, hasNextPage: !!endCursor, pageSize: 10 },
    editionBuiltAt: new Date(ctx.now).toISOString(),
    facets: [],
  },
});

/** Every headlines request, with its variables. */
function record() {
  const sent: { op: string; vars: Record<string, any> }[] = [];
  server.use(
    graphql.operation(({ operationName, variables }) => {
      if (operationName.startsWith('GetWorldHeadlines')) sent.push({ op: operationName, vars: variables });
      return undefined;
    }),
  );
  return sent;
}

async function star() {
  await preferences.upsertPreference({ publicationName: '  NRC ', weight: 0.5 });
  await preferences.upsertPreference({ publicationName: 'Daily Spam', weight: -1 });
  await upsertSubscription({ publisherId: 'p-vk', publisherName: 'de Volkskrant', countryCode: 'NLD', sourceNames: ['de Volkskrant'] });
}
const LISTS = { preferredPublications: ['nrc', 'de volkskrant'], subscribedPublications: ['de volkskrant'] };

const render = async (scope: ExploreScope, topicId?: string) => {
  const hook = await renderHookInScreen(() => useScopeArticleList({ scope, enabled: true, topicId }));
  await waitFor(() => expect(hook.result.current.isLoading).toBe(false));
  return hook.result;
};
const shown = (r: { current: { headlines: { stableClusterId?: string | null; article: { _id: string } }[] } }) =>
  r.current.headlines.map((h) => [h.stableClusterId, h.article._id]);

beforeEach(__resetWorldTopicsSupport);

it('with no starred publication the request is today’s', async () => {
  const sent = record();
  await render(WORLD);
  expect(sent.map((s) => s.op)).toEqual(['GetWorldHeadlines']);
  expect(sent[0].vars).not.toHaveProperty('preferredPublications');
  expect(sent[0].vars).not.toHaveProperty('subscribedPublications');
});

it('the first request of World, a country page and a topic filter carries the lists, muted names left out', async () => {
  await star();
  const sent = record();
  await render(WORLD);
  await render(NLD);
  await render(WORLD, 'ct-politics');
  expect(sent.map((s) => s.op)).toEqual(Array(3).fill('GetWorldHeadlinesForPublications'));
  for (const s of sent) expect(s.vars).toMatchObject(LISTS);
  expect(sent[1].vars.countryCode).toBe('NLD');
  expect(sent[2].vars.canonicalTopicIds).toEqual(['ct-politics']);
});

it('a star added later is sent by the next pull, and reloads nothing on its own', async () => {
  const sent = record();
  const result = await render(WORLD);
  await act(async () => {
    await star();
    await new Promise((resolve) => setTimeout(resolve, 100));
  });
  expect(sent.map((s) => s.op)).toEqual(['GetWorldHeadlines']);
  await act(async () => {
    await result.current.onRefresh();
  });
  expect(sent.map((s) => s.op)).toEqual(['GetWorldHeadlines', 'GetWorldHeadlinesForPublications']);
});

it('loads without the lists when they cannot be read', async () => {
  await star();
  const read = jest.spyOn(preferences, 'getActive').mockRejectedValue(new Error('unreadable'));
  const sent = record();
  const result = await render(WORLD);
  read.mockRestore();
  expect(sent.map((s) => s.op)).toEqual(['GetWorldHeadlines']);
  expect(result.current.headlines.length).toBeGreaterThan(0);
});

it('page 2 after an edition rebuild neither repeats nor loses a story', async () => {
  server.use(
    mockGql('GetWorldHeadlines', (v) =>
      v.after
        ? answer([
            row('story-a', 5), // page 1's story again, under another publication's copy
            row('story-c', 0), // another story, resolved to an article page 1 already shows
            row('story-d', 6),
            row(null, 7), // no story id: never matched by it
            row(null, 8),
          ])
        : answer([row('story-a', 0), row('story-b', 1)], 'next'),
    ),
  );
  const result = await render(WORLD);
  await act(async () => {
    await result.current.loadMore();
  });
  expect(shown(result)).toEqual([
    ['story-a', article(0)._id],
    ['story-b', article(1)._id],
    ['story-d', article(6)._id],
    [null, article(7)._id],
    [null, article(8)._id],
  ]);
});

it('one story listed twice on a page is one card', async () => {
  server.use(mockGql('GetWorldHeadlines', () => answer([row(stableClusterId(LIST[0]), 0), row(stableClusterId(LIST[0]), 5)])));
  const result = await render(WORLD);
  expect(shown(result)).toEqual([[stableClusterId(LIST[0]), article(0)._id]]);
});

it('writes no publication name to a log, a breadcrumb, an error report or the Apollo cache', async () => {
  await star();
  const written: unknown[] = [];
  const spies = [
    ...(['captureException', 'addBreadcrumb', 'info', 'warn', 'error', 'debug'] as const).map((name) =>
      jest.spyOn(logger, name).mockImplementation((...args: unknown[]) => void written.push(args)),
    ),
    ...(['log', 'info', 'warn', 'error', 'debug'] as const).map((name) =>
      jest.spyOn(console, name).mockImplementation((...args: unknown[]) => void written.push(args)),
    ),
  ];
  // Each way the request can fail, checked to have carried the names.
  const sentNames = async (handler: Parameters<typeof server.use>[0]) => {
    server.use(handler);
    const sent = record();
    const result = await render(WORLD);
    expect(sent[0].vars).toMatchObject(LISTS);
    return result;
  };
  try {
    // A server error that quotes what was sent.
    const quoted = mockGqlError('GetWorldHeadlinesForPublications', 'INTERNAL_SERVER_ERROR', {
      message: 'failed for nrc, de volkskrant',
    });
    expect((await sentNames(quoted)).current.loadFailed).toBe(true);
    // A transport error.
    const refused = graphql.operation(({ operationName }) =>
      operationName === 'GetWorldHeadlinesForPublications' ? new HttpResponse(null, { status: 400 }) : undefined,
    );
    expect((await sentNames(refused)).current.loadFailed).toBe(true);
    // A server from before the lists.
    const older = mockGqlError('GetWorldHeadlinesForPublications', 'GRAPHQL_VALIDATION_FAILED', {
      message: 'Unknown argument',
    });
    expect((await sentNames(older)).current.headlines.length).toBeGreaterThan(0);
  } finally {
    spies.forEach((spy) => spy.mockRestore());
  }
  expect(written.length).toBeGreaterThan(0);
  const everything = inspect([written, apolloClient.extract()], { depth: 10, maxArrayLength: null, maxStringLength: null });
  expect(everything).not.toMatch(/nrc|volkskrant/i);
});
