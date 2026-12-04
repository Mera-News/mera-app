// The reading criteria document: the real Apollo client over MSW. A server or pod without it latches
// the document off for the session; answers are kept per publication for the session; a failed
// request is not kept. Session state is module state, reset in beforeEach.
import { advanceUntilDone, graphql, HttpResponse, mockGql, mockGqlError, renderHookInScreen, server, useFakeClock } from '@/test/helpers';
import { act, waitFor } from '@testing-library/react-native';
import {
  __resetPublicationProfileSession,
  fetchPublicationReadingCriteria,
  usePublicationReadingCriteria,
  type PublicationProfileKey,
  type PublicationReadingCriteriaAnswer,
} from '@/lib/publication-profile-service';
import { useNetworkStore } from '@/lib/stores/network-store';

const OP = 'PublicationReadingCriteria';
const BY_ID: PublicationProfileKey = { publisherId: 'p1' };

/** Counts the document's requests (the next handler still answers). */
function count(): { vars: Record<string, unknown>[] } {
  const sent = { vars: [] as Record<string, unknown>[] };
  server.use(
    graphql.operation(({ operationName, variables }) => {
      if (operationName === OP) sent.vars.push(variables);
      return undefined;
    }),
  );
  return sent;
}

const answer = (translation: number | null) =>
  mockGql(OP, (vars) => ({
    publicationProfile: {
      __typename: 'PublicationProfile',
      newsPublisherId: (vars.newsPublisherId as string) ?? 'p-by-name',
      readingCriteria: { __typename: 'PublicationReadingCriteria', popups: 49.6, ads: null, paywall: 100, structure: 50, translation },
    },
  }));

beforeEach(() => __resetPublicationProfileSession());

describe('fetchPublicationReadingCriteria', () => {
  it('reads the five scores, by publisher id, without a language', async () => {
    server.use(answer(0));
    const sent = count();
    await expect(fetchPublicationReadingCriteria(BY_ID)).resolves.toEqual({
      newsPublisherId: 'p1',
      criteria: { popups: 50, ads: null, paywall: 100, structure: 50, translation: 0 },
    });
    expect(sent.vars).toEqual([{ newsPublisherId: 'p1' }]);
  });

  it.each(['GRAPHQL_VALIDATION_FAILED', 'NOT_ALLOWED'])('%s latches the document off: the next call sends nothing', async (code) => {
    server.use(mockGqlError(OP, code));
    const sent = count();
    await expect(fetchPublicationReadingCriteria(BY_ID)).resolves.toBeNull();
    await expect(fetchPublicationReadingCriteria({ publisherId: 'p2' })).resolves.toBeNull();
    expect(sent.vars).toHaveLength(1);
  });

  it('keeps an answer for the session: the same publication asks once', async () => {
    server.use(answer(40));
    const sent = count();
    const key = { rawName: 'De Tijd', countryCode: 'NLD' };
    await fetchPublicationReadingCriteria(key);
    await expect(fetchPublicationReadingCriteria({ rawName: ' De Tijd ', countryCode: 'NLD' })).resolves.toMatchObject({
      criteria: { translation: 40 },
    });
    expect(sent.vars).toEqual([{ name: 'De Tijd', countryCode: 'NLD' }]);
  });

  it('keeps a not-found answer too', async () => {
    server.use(mockGql(OP, { publicationProfile: null }));
    const sent = count();
    await expect(fetchPublicationReadingCriteria(BY_ID)).resolves.toBeNull();
    await expect(fetchPublicationReadingCriteria(BY_ID)).resolves.toBeNull();
    expect(sent.vars).toHaveLength(1);
  });

  it('does not keep a transport failure: the next open asks again', async () => {
    useFakeClock(Date.now()); // the client retries a dropped connection with a backoff
    server.use(graphql.operation(({ operationName }) => (operationName === OP ? HttpResponse.error() : undefined)));
    await expect(advanceUntilDone(fetchPublicationReadingCriteria(BY_ID))).resolves.toBeNull();
    server.resetHandlers();
    server.use(answer(60));
    const sent = count();
    await expect(advanceUntilDone(fetchPublicationReadingCriteria(BY_ID))).resolves.toMatchObject({ criteria: { translation: 60 } });
    expect(sent.vars).toHaveLength(1);
  });

  it('shares one request between concurrent asks for one publication', async () => {
    server.use(answer(70));
    const sent = count();
    // Spelled differently, so Apollo's own in-flight dedupe (identical variables only) cannot be what shares it.
    const [a, b] = await Promise.all([
      fetchPublicationReadingCriteria({ rawName: 'De Tijd', countryCode: 'NLD' }),
      fetchPublicationReadingCriteria({ rawName: ' De Tijd ', countryCode: 'NLD' }),
    ]);
    expect(a).toEqual(b);
    expect(sent.vars).toHaveLength(1);
  });

  it('a name without a country is no key: nothing is sent', async () => {
    const sent = count();
    await expect(fetchPublicationReadingCriteria({ rawName: 'De Tijd', countryCode: null })).resolves.toBeNull();
    expect(sent.vars).toHaveLength(0);
  });
});

describe('usePublicationReadingCriteria', () => {
  it('answers the criteria once they land', async () => {
    server.use(answer(0));
    const { result } = await renderHookInScreen((k: PublicationProfileKey) => usePublicationReadingCriteria(k), {
      initialProps: BY_ID,
    });
    await waitFor(() => expect(result.current.answer?.criteria?.translation).toBe(0));
    expect(result.current.mayAnswer).toBe(true);
  });

  it('a publication already answered this session shows on the first render', async () => {
    server.use(answer(40));
    await fetchPublicationReadingCriteria(BY_ID);
    const seen: (PublicationReadingCriteriaAnswer | null)[] = [];
    await renderHookInScreen(
      (k: PublicationProfileKey) => {
        const r = usePublicationReadingCriteria(k);
        seen.push(r.answer);
        return r;
      },
      { initialProps: BY_ID },
    );
    expect(seen[0]?.criteria?.translation).toBe(40);
  });

  it('a null key asks nothing and may not answer', async () => {
    const sent = count();
    const { result } = await renderHookInScreen(() => usePublicationReadingCriteria(null));
    await new Promise<void>((resolve) => setImmediate(resolve));
    expect(result.current).toEqual({ answer: null, mayAnswer: false });
    expect(sent.vars).toHaveLength(0);
  });

  it('the mount that trips the latch keeps mayAnswer; a later mount may not answer', async () => {
    server.use(mockGqlError(OP, 'GRAPHQL_VALIDATION_FAILED'));
    const sent = count();
    const first = await renderHookInScreen((k: PublicationProfileKey) => usePublicationReadingCriteria(k), {
      initialProps: BY_ID,
    });
    await waitFor(() => expect(sent.vars).toHaveLength(1));
    await act(async () => new Promise<void>((resolve) => setImmediate(resolve)));
    // Its reserve was already drawn, so it stays for this mount.
    expect(first.result.current).toEqual({ answer: null, mayAnswer: true });
    const later = await renderHookInScreen((k: PublicationProfileKey) => usePublicationReadingCriteria(k), {
      initialProps: { publisherId: 'p2' },
    });
    expect(later.result.current).toEqual({ answer: null, mayAnswer: false });
    // A new key on the first mount, seen after the latch, may not answer either.
    await act(async () => first.rerender({ publisherId: 'p3' }));
    expect(first.result.current.mayAnswer).toBe(false);
    expect(sent.vars).toHaveLength(1);
  });

  it('opened offline: asks once the link comes back', async () => {
    server.use(answer(0));
    const sent = count();
    useNetworkStore.getState().setIsConnected(false);
    try {
      const { result } = await renderHookInScreen((k: PublicationProfileKey) => usePublicationReadingCriteria(k), {
        initialProps: BY_ID,
      });
      await new Promise<void>((resolve) => setImmediate(resolve));
      expect(sent.vars).toHaveLength(0);
      await act(async () => useNetworkStore.getState().setIsConnected(true));
      await waitFor(() => expect(result.current.answer?.criteria?.translation).toBe(0));
      expect(sent.vars).toHaveLength(1);
    } finally {
      useNetworkStore.getState().setIsConnected(true);
    }
  });

  it('offline: answers null and sends nothing', async () => {
    server.use(answer(0));
    const sent = count();
    useNetworkStore.getState().setIsConnected(false);
    try {
      const { result } = await renderHookInScreen((k: PublicationProfileKey) => usePublicationReadingCriteria(k), {
        initialProps: BY_ID,
      });
      await new Promise<void>((resolve) => setImmediate(resolve));
      expect(result.current.answer).toBeNull();
      expect(sent.vars).toHaveLength(0);
    } finally {
      useNetworkStore.getState().setIsConnected(true);
    }
  });
});
