// The rows under the follow blank (setup's story sheet), through the real step and the real client: every story offered has a
// headline on the phone behind it, before the reader types and while they do. Only the gateway's model and
// the news server are scripted.
import React from 'react';
import { GestureHandlerRootView } from 'react-native-gesture-handler';
import { act, fireEvent, render, screen, waitFor } from '@testing-library/react-native';

import { ContinueContext } from '@/components/custom/onboarding/flow/continue';
import type { OnboardingNews } from '@/components/custom/onboarding/flow/deps';
import { useHotTopics } from '@/components/custom/onboarding/flow/hot-topics';
import FollowStep from '@/components/custom/onboarding/steps/FollowStep';
import { resetFollowPool } from '@/lib/onboarding-ai/follow-pool';
import { gatewayCalls, graphql, HttpResponse, initI18nEn, mockGateway, mockGql, server, signInFixtureAccount } from '@/test/helpers';

jest.mock('@/components/custom/MeraLogo', () => ({ __esModule: true, default: () => null }));
let mockKeyboard = 0;
jest.mock('@/components/custom/onboarding/flow/use-keyboard-up', () => ({ useKeyboardHeight: () => mockKeyboard }));

const asked: Record<string, unknown>[] = [];
/** The headlines the server has, country and world alike; null leaves it failing. */
const news = (titles: string[] | null) =>
    mockGql('GetHeadlineTitles', (v) => {
        asked.push(v);
        if (!titles) throw new Error('down');
        return { worldHeadlines: { headlines: titles.map((t) => ({ article: { title: t, title_en_internal_only: t, original_language_code: 'en' } })) } };
    });
const model = (value: unknown) => mockGateway(() => ({ chunks: [JSON.stringify(value)] }));

const group = (status: string, titles: string[]) => ({
    key: 'country', kind: 'country', status, createdAt: 0,
    cards: titles.map((t) => ({ kind: 'headline', key: t, article: { _id: t, title: t, title_en_internal_only: t } })),
});
function Page({ groups }: { groups: OnboardingNews['groups'] }) {
    const hotTopics = useHotTopics('GB', groups);
    return (
        <FollowStep counts={{ country: 'GB', follows: 0, facts: 0, sources: 0 }} hotTopics={hotTopics} onDone={jest.fn()} closeOnFollow />
    );
}
const open = async (country = group('empty', [])) => {
    await render(
        <GestureHandlerRootView>
            <ContinueContext.Provider value={{ set: () => undefined }}>
                <Page groups={[country] as unknown as OnboardingNews['groups']} />
            </ContinueContext.Provider>
        </GestureHandlerRootView>,
    );
    return screen.findByTestId('onboarding-follow-field-input');
};
const type = async (words: string) => {
    const field = await open();
    // The headlines are in before a reader has typed three letters.
    await waitFor(() => expect(asked).toHaveLength(2));
    await act(async () => void (await new Promise((r) => setTimeout(r, 20))));
    await fireEvent(field, 'focus');
    await act(async () => void fireEvent.changeText(field, words));
};
const labels = (id: RegExp) => screen.queryAllByTestId(id).map((r) => String(r.props.accessibilityLabel).replace(', suggested by Mera', '').replace(/, Suggested by Mera$/, ''));
const typedRows = () => labels(/^onboarding-follow-pick-(own|\d+)$/);
const hotRows = () => labels(/^onboarding-follow-hot-\d+$/);
const typedAsks = () => gatewayCalls('chat').filter((c) => String(c.messages[1].content).includes('Typed so far'));
const loading = (id: string) => screen.queryByTestId(`${id}-loading`);

const HINT = 'Follow an election, a team or a storm, and new articles about it gather in one place.';

jest.setTimeout(30_000);
beforeAll(initI18nEn);
beforeEach(async () => {
    asked.length = 0;
    mockKeyboard = 0;
    resetFollowPool();
    await signInFixtureAccount();
    server.use(news(['Supermoon rises over Glastonbury Tor', 'Rents rise again']));
});

describe('before anything is typed', () => {
    it.each([
        ['Mera does not answer', group('ready', ['Rents rise again', 'Rail strike ends'])],
        ['there are no headlines at all', group('offline', [])],
    ])('offers no story when %s', async (_, country) => {
        server.use(...model('no'));
        const field = await open(country);
        await waitFor(() => expect(loading('onboarding-follow-hot')).toBeNull(), { timeout: 10_000 });
        await act(async () => void (await new Promise((r) => setTimeout(r, 50))));
        expect(hotRows()).toEqual([]);
        // The reader can still type, and reads what to type.
        expect(field.props.editable).not.toBe(false);
        expect(screen.getByText(HINT)).toBeTruthy();
    });

    it('offers the country’s stories of the year when Mera does not answer, under the line that explains', async () => {
        server.use(...model('no'), mockGql('TrendingThisYear', { trendingThisYear: [{ __typename: 'TrendingYearItem', name: 'Rail strikes', searchText: 'rail strikes' }] }));
        const field = await open(group('ready', ['Rents rise again']));
        await waitFor(() => expect(hotRows()).toEqual(['Rail strikes']), { timeout: 10_000 });
        expect(screen.getByText(HINT)).toBeTruthy();
        await act(async () => void fireEvent.changeText(field, 'r'));
        expect(screen.queryByText(HINT)).toBeNull();
        await act(async () => void fireEvent.changeText(field, ''));
        expect(screen.getByText(HINT)).toBeTruthy();
    });
});

describe('while the reader types', () => {
    it('shows their own words and a name from the headlines at once, then the stories a headline holds', async () => {
        server.use(
            ...model({
                meant: ['Glastonbury'],
                options: [
                    { headline: 1, label: 'Glastonbury Tor supermoon', search: 'Glastonbury Tor supermoon' },
                    { headline: 1, label: 'Glastonbury Tickets', search: 'Glastonbury Tickets' },
                    { headline: 9, label: 'Glastonbury Lineup', search: 'Glastonbury Lineup' },
                ],
            }),
        );
        await type('glastonb');
        expect(typedRows()).toEqual(['glastonb', 'Glastonbury Tor']);
        expect(typedAsks()).toHaveLength(0);
        await waitFor(() => expect(loading('onboarding-follow-pick')).toBeNull(), { timeout: 10_000 });
        expect(typedRows()).toEqual(['glastonb', 'Glastonbury Tor', 'Glastonbury Tor supermoon']);
        // The same two requests whatever is typed.
        expect(asked).toEqual([
            { countryCode: 'GBR', first: 200, windowHours: 48, language: 'en' },
            { countryCode: null, first: 200, windowHours: 48, language: 'en' },
        ]);
    });

    it.each([['closed', 0], ['open', 300]])('with no story on it, only their own words, at once, and no spinner left (keyboard %s)', async (_, keyboard) => {
        mockKeyboard = keyboard;
        server.use(...model({ meant: ['Wimbledon'], options: [] }));
        await type('wimbled');
        expect(typedRows()).toEqual(['wimbled']);
        await waitFor(() => expect(typedAsks()).toHaveLength(1));
        await waitFor(() => expect(loading('onboarding-follow-pick')).toBeNull(), { timeout: 10_000 });
        expect(typedRows()).toEqual(['wimbled']);
    });

    it('asks for failing headlines when the page opens and once more while they type, never at each word', async () => {
        // An error the server answers with: the app sends a dropped request again by itself, which is not this page asking.
        const refused = graphql.query('GetHeadlineTitles', ({ variables }) => {
            asked.push(variables);
            return HttpResponse.json({ errors: [{ message: 'down', extensions: { code: 'INTERNAL_SERVER_ERROR' } }] });
        });
        server.use(refused, ...model({ options: [] }));
        const field = await open();
        await waitFor(() => expect(asked).toHaveLength(2));
        await fireEvent(field, 'focus');
        for (const words of ['hou', 'hous', 'housi', 'housin', 'housing']) {
            await act(async () => void fireEvent.changeText(field, words));
            // Past the typing pause, so each one may ask.
            await act(async () => void (await new Promise((r) => setTimeout(r, 700))));
        }
        expect(typedRows()).toEqual(['housing']);
        // The country's and the world's list, twice.
        expect(asked).toHaveLength(4);
    });

    it('a Mera that never answers leaves their own words, with no spinner, after about 6 seconds', async () => {
        // Only what was typed hangs, past the wait below: the ask for the world's stories would outlive the test and log after it.
        server.use(
            ...mockGateway((call) => ({ chunks: ['{"options":[]}'], headerDelayMs: String(call.messages[1].content).includes('Typed so far') ? 9_000 : 0 })),
        );
        await type('housing c');
        await waitFor(() => expect(loading('onboarding-follow-pick')).toBeNull(), { timeout: 8_000 });
        expect(typedRows()).toEqual(['housing c']);
    });
});
