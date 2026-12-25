// The headline titles link: the server's answer names the articles without a title, and the phone
// asks for exactly that list.
import { gql } from '@apollo/client';
import {
    getHeadlineTitle,
    isHeadlineExpected,
    resetHeadlineTitles,
    setHeadlineTitles,
} from '@/lib/headline-titles/headline-title-store';
import { askHeadlineTitles } from '@/lib/headline-titles/headline-titles-link';
import { useNetworkStore } from '@/lib/stores/network-store';
import { useForYouStore } from '@/lib/stores/for-you-store';
import { useAppLanguageStore } from '@/lib/stores/app-language-store';
import { advanceUntil, advanceUntilDone, http, HttpResponse, server, useFakeClock } from '@/test/helpers';
import { client, recordRequests, resetLinkState, spyLogger } from './kit';

const A = 'a0000000000000000000000a';
const B = 'b0000000000000000000000b';
const C = 'c0000000000000000000000c';

const PAGE = gql`
    query LinkProbe {
        probe
    }
`;

type Titles = { articleId: string; title: string | null }[];
let asked: string[][];
let answer: (ids: string[]) => Response | Promise<Response>;
let extension: unknown;

const rows = (list: Titles) => HttpResponse.json({ data: { headlineTitles: list.map((r) => ({ __typename: 'HeadlineTitle', ...r })) } });

beforeEach(() => {
    resetLinkState();
    resetHeadlineTitles();
    useAppLanguageStore.setState({ appLanguage: 'de' });
    useFakeClock('2026-12-25T12:00:00.000Z');
    asked = [];
    answer = () => rows([]);
    extension = { language: 'de', titles: {}, missing: [C, A, B] };
    server.use(
        http.post('*/graphql', async ({ request }) => {
            const body = (await request.clone().json()) as { operationName: string; variables: { articleIds: string[] } };
            if (body.operationName === 'LinkProbe') {
                return HttpResponse.json({ data: { probe: 'ok' }, extensions: { headlineTitles: extension } });
            }
            if (body.operationName !== 'HeadlineTitles') return undefined;
            asked.push(body.variables.articleIds);
            return answer(body.variables.articleIds);
        }),
    );
});

const page = () => client.query({ query: PAGE, fetchPolicy: 'no-cache' });
const settle = async () => {
    for (let i = 0; i < 20; i++) await jest.advanceTimersByTimeAsync(0);
};
const pass = async (ms: number) => {
    await jest.advanceTimersByTimeAsync(ms);
    await settle();
};

it('asks for exactly the missing list, in the server order, whatever the phone did with those articles', async () => {
    // Held already: the list is the server's, never filtered by what the phone has or hid.
    setHeadlineTitles('de', { [A]: 'schon da' });

    await page();
    await advanceUntil(() => asked.length === 1);

    expect(asked[0]).toEqual([C, A, B]);
});

it('stores the ready titles and hands over the first result before the ask is answered', async () => {
    extension = { language: 'de', titles: { [A]: 'Brücke offen' }, missing: [B] };
    let release!: () => void;
    const held = new Promise<void>((resolve) => (release = resolve));
    answer = async () => {
        await held;
        return rows([{ articleId: B, title: 'Tram fährt' }]);
    };

    const result = await page();

    expect(result.data).toEqual({ probe: 'ok' });
    expect(getHeadlineTitle(A)).toBe('Brücke offen');
    expect(getHeadlineTitle(B)).toBeUndefined();

    release();
    await advanceUntil(() => getHeadlineTitle(B) === 'Tram fährt');
});

it('marks the missing ids as expected until the server answers or gives up', async () => {
    answer = () => rows([{ articleId: B, title: 'Tram' }]);

    await page();
    await advanceUntil(() => getHeadlineTitle(B) === 'Tram');
    expect([A, B, C].map(isHeadlineExpected)).toEqual([true, false, true]);

    await pass(16_000);
    await advanceUntil(() => asked.length === 2);
    await settle();
    expect([A, B, C].map(isHeadlineExpected)).toEqual([false, false, false]);
});

it('asks once more after 15 s for the ids still open, never a third time, and not after a null title', async () => {
    answer = () => rows([{ articleId: A, title: null }, { articleId: B, title: 'Tram' }]);

    await page();
    await advanceUntil(() => getHeadlineTitle(B) === 'Tram');
    await pass(14_000);
    expect(asked).toHaveLength(1);

    await pass(2_000);
    await advanceUntil(() => asked.length === 2);
    expect(asked[1]).toEqual([C]);

    await pass(120_000);
    expect(asked).toHaveLength(2);
});

it('repeats the whole list once when the ask failed, reaching neither Sentry nor the sync banner', async () => {
    const { capture } = spyLogger();
    for (const fail of [
        () => HttpResponse.json({ errors: [{ message: 'no', extensions: { code: 'SERVICE_UNAVAILABLE' } }] }),
        () => HttpResponse.error(),
    ]) {
        asked = [];
        answer = fail;

        await page();
        // The transport failure is retried inside the chain first, so count the ids, not the sends.
        await pass(10_000);
        const first = asked.length;
        expect(first).toBeGreaterThan(0);
        await pass(20_000);
        await pass(10_000);
        const second = asked.length;
        expect(second).toBeGreaterThan(first);
        await pass(120_000);
        expect(asked).toHaveLength(second);
        expect(asked.every((ids) => ids.join() === [C, A, B].join())).toBe(true);
    }

    expect(capture).not.toHaveBeenCalled();
    expect(useForYouStore.getState().syncStatusMessage).toBeNull();
});

it.each([
    ['a language change', () => useAppLanguageStore.setState({ appLanguage: 'fr' })],
    ['a reset', () => resetHeadlineTitles()],
])('does not repeat after %s', async (_name, change) => {
    await page();
    await advanceUntil(() => asked.length === 1);
    await settle();

    change();
    await pass(60_000);

    expect(asked).toHaveLength(1);
});

it('drops an answer that lands after a reset', async () => {
    let release!: () => void;
    const held = new Promise<void>((resolve) => (release = resolve));
    answer = async () => {
        await held;
        return rows([{ articleId: B, title: 'Tram' }]);
    };
    await page();
    await advanceUntil(() => asked.length === 1);

    resetHeadlineTitles();
    release();
    await pass(60_000);

    expect(getHeadlineTitle(B)).toBeUndefined();
    expect(asked).toHaveLength(1);
});

it.each([
    ['absent', undefined],
    ['not an object', 'de'],
    ['without a missing list', { language: 'de', titles: { [A]: 'x' } }],
    ['with titles as a list', { language: 'de', titles: ['x'], missing: [A] }],
    ['with a missing entry that is not a string', { language: 'de', titles: {}, missing: [1] }],
    ['for another language', { language: 'fr', titles: { [A]: 'x' }, missing: [B] }],
])('changes nothing when the extension is %s', async (_name, odd) => {
    extension = odd;
    const seen = recordRequests();

    const result = await page();
    await pass(60_000);

    expect(result.data).toEqual({ probe: 'ok' });
    expect(getHeadlineTitle(A)).toBeUndefined();
    expect(asked).toEqual([]);
    expect(seen).toHaveLength(1);
});

it.each([
    ['no answer', () => HttpResponse.error()],
    ['a 503', () => new HttpResponse(null, { status: 503 })],
    ['a server fault', () => HttpResponse.json({ errors: [{ message: 'no', extensions: { code: 'INTERNAL_SERVER_ERROR' } }] })],
])('two title asks that end in %s say nothing about the server and send no event', async (_name, fail) => {
    const { capture, message } = spyLogger();
    answer = fail;

    await advanceUntilDone(askHeadlineTitles(client, [A]), 60_000, 500);
    await advanceUntilDone(askHeadlineTitles(client, [B]), 60_000, 500);

    expect(useNetworkStore.getState().serverReachable).toBe(true);
    expect(capture).not.toHaveBeenCalled();
    expect(message).not.toHaveBeenCalled();
});

it('drops the titles of an answer whose request was sent before a reset', async () => {
    let release!: () => void;
    const held = new Promise<void>((resolve) => (release = resolve));
    let sent = false;
    server.use(
        http.post('*/graphql', async ({ request }) => {
            const body = (await request.clone().json()) as { operationName: string };
            if (body.operationName !== 'LinkProbe') return undefined;
            sent = true;
            await held;
            return HttpResponse.json({
                data: { probe: 'ok' },
                extensions: { headlineTitles: { language: 'de', titles: { [A]: 'alt' }, missing: [B] } },
            });
        }),
    );
    const result = page();
    await advanceUntil(() => sent);

    resetHeadlineTitles();
    release();
    await advanceUntilDone(result, 60_000, 500);
    await settle();

    expect(getHeadlineTitle(A)).toBeUndefined();
    expect(asked).toEqual([]);
});

it('stops asking when the server says too many, for as long as it says or for the session', async () => {
    const { capture } = spyLogger();
    let retryAfterSeconds: number | undefined = 60;
    answer = () =>
        HttpResponse.json({ errors: [{ message: 'no', extensions: { code: 'TOO_MANY_REQUESTS', retryAfterSeconds } }] });

    await page();
    await advanceUntil(() => asked.length === 1);
    await settle();
    expect([A, B, C].map(isHeadlineExpected)).toEqual([false, false, false]);
    await page();
    await pass(30_000);
    expect(asked).toHaveLength(1);

    await pass(31_000);
    retryAfterSeconds = undefined;
    await page();
    await advanceUntil(() => asked.length === 2);
    await pass(86_400_000);
    await page();
    await pass(60_000);

    expect(asked).toHaveLength(2);
    expect([A, B, C].map(isHeadlineExpected)).toEqual([false, false, false]);
    expect(useNetworkStore.getState().serverReachable).toBe(true);
    expect(useForYouStore.getState().syncStatusMessage).toBeNull();
    expect(capture).not.toHaveBeenCalled();
});
