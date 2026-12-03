// The "Did you subscribe to X?" prompt fires when the in-app browser closes, and the AppState path
// stays for the fallback browser. The browser module and open-site are the faked edges.
import { act, renderHook, waitFor } from '@testing-library/react-native';
import { useSubscribeFlow } from '@/components/custom/publication-preferences/use-subscribe-flow';
import { __resetAppRestartForTests } from '@/lib/app-restart';
import { MIN_AWAY_MS } from '@/lib/subscriptions/subscribe-flow';
import { setAppState, useFakeClock } from '@/test/helpers';

let mockInApp = true;
let mockClose: () => void = () => {};
const mockOpenSite = jest.fn((_options: unknown) => new Promise<void>((resolve) => (mockClose = resolve)));
jest.mock('mera-news-browser', () => ({ isBrowserAvailable: () => mockInApp }));
jest.mock('../../../../lib/browser/open-site', () => ({ openPublisherSite: (o: unknown) => mockOpenSite(o) }), { virtual: true });

const chosen = { publisherId: 'p1', publisherName: 'Example Times', countryCode: 'NL', subscriptionUri: 'https://example.com/sub' };

beforeEach(() => {
  useFakeClock(Date.UTC(2026, 9, 9, 12, 0, 0), { advanceTimers: true });
  __resetAppRestartForTests();
  setAppState('active');
  mockOpenSite.mockClear();
});

it('asks when the in-app browser closes, with no AppState trip', async () => {
  const { result } = await renderHook(() => useSubscribeFlow());
  await act(async () => {
    await result.current.begin(chosen);
  });
  expect(mockOpenSite).toHaveBeenCalledWith(
    expect.objectContaining({ url: chosen.subscriptionUri, medium: 'subscription', purpose: 'subscribe', publicationName: 'Example Times' }),
  );
  expect(result.current.confirming).toBeNull();
  await act(async () => mockClose());
  await waitFor(() => expect(result.current.confirming).toEqual(chosen));
});

it('keeps the AppState prompt when the fallback browser opened', async () => {
  mockInApp = false;
  const { result } = await renderHook(() => useSubscribeFlow());
  await act(async () => {
    await result.current.begin(chosen);
  });
  await act(async () => mockClose());
  expect(result.current.confirming).toBeNull();
  await act(async () => {
    setAppState('background');
    jest.advanceTimersByTime(MIN_AWAY_MS + 1);
    setAppState('active');
  });
  await waitFor(() => expect(result.current.confirming).toEqual(chosen));
  mockInApp = true;
});
