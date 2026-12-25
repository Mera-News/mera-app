// Reader text (notes, facts, topics, search words) must never reach Sentry: not as a breadcrumb
// (a native crash report carries breadcrumbs and skips beforeSend) and not as an event.
import * as Sentry from '@sentry/react-native';
import { gql } from '@apollo/client';
import { graphql, HttpResponse } from 'msw';
import apolloClient from '@/lib/apollo-client';
import logger from '@/lib/logger';
import { keepBreadcrumb } from '@/lib/sentry-init';
import { __resetTranslationStateForTests, probeTranslationLanguage, translateTextDetailed } from '@/lib/translation-service';
import { server } from '@/test/helpers';

// A device that can translate.
jest.mock('expo-device', () => ({ __esModule: true, ...jest.requireActual('expo-device'), isDevice: true }));

const MARKER = 'zebra';
const TEXT = `${MARKER} is in my note about my daughter`;
const mockNative: jest.Mock = jest.requireMock('expo-translate-text').onTranslateTask;

/** Everything handed to Sentry, error messages included (JSON drops them from Error objects). */
const sentToSentry = () =>
    JSON.stringify(
        [Sentry.addBreadcrumb, Sentry.captureException, Sentry.captureMessage].map((fn) =>
            jest.mocked(fn as (...args: unknown[]) => unknown).mock.calls,
        ),
        (_key, value) => (value instanceof Error ? `${value.message}\n${value.stack}` : value),
    );

beforeEach(() => __resetTranslationStateForTests());

describe('no reader text reaches Sentry', () => {
    it.each([
        ['the translator fails', () => Promise.reject(new Error('model failed'))],
        ['the call is cancelled', () => Promise.reject(new Error('The operation was cancelled.'))],
        ['nothing comes back', () => Promise.resolve({ translatedTexts: null })],
    ])('a phone translation where %s', async (_name, native) => {
        jest.useFakeTimers();
        // One good probe opens the language, as on a phone.
        mockNative.mockResolvedValueOnce({ translatedTexts: 'ok' });
        const probe = probeTranslationLanguage('fr');
        await jest.runAllTimersAsync();
        await probe;
        jest.clearAllMocks();
        mockNative.mockReset();
        mockNative.mockImplementation(native);

        const result = translateTextDetailed(TEXT, 'fr', { source: 'en' });
        await jest.advanceTimersByTimeAsync(60_000);
        await result;

        expect(mockNative).toHaveBeenCalled();
        expect(jest.mocked(Sentry.addBreadcrumb).mock.calls.length
            + jest.mocked(Sentry.captureException).mock.calls.length).toBeGreaterThan(0);
        expect(sentToSentry()).not.toContain(MARKER);
    });

    it('a GraphQL error that quotes the variables sent', async () => {
        server.use(
            graphql.query('Probe', () =>
                HttpResponse.json({
                    errors: [{ message: `Variable "$q" got invalid value "${TEXT}"`, extensions: { code: 'BAD_USER_INPUT' } }],
                }),
            ),
        );

        const error = await apolloClient
            .query({ query: gql`query Probe($q: String) { probe(q: $q) }`, variables: { q: TEXT } })
            .catch((err: unknown) => err);
        logger.captureException(error);

        expect(Sentry.captureException).toHaveBeenCalledTimes(2);
        expect(sentToSentry()).not.toContain(MARKER);
    });

    it('a JSON parse error, which quotes its input', () => {
        logger.captureException(new SyntaxError(`Unexpected token in "${TEXT}"`));

        expect(Sentry.captureException).toHaveBeenCalledTimes(1);
        expect(sentToSentry()).not.toContain(MARKER);
    });

    it('a future slip is dropped when the breadcrumb is recorded, and the caller keeps its object', () => {
        const data = { textPreview: TEXT, nested: { topicTexts: [TEXT] }, options: { query: TEXT }, chars: 3 };

        const crumb = keepBreadcrumb({ category: 'warning', message: 'x', data });

        expect(JSON.stringify(crumb)).not.toContain(MARKER);
        expect(crumb?.data?.chars).toBe(3);
        expect(data.textPreview).toBe(TEXT);
    });
});
