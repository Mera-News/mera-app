// The rows under setup's story blank, through the real page and the real client: what Mera suggests while a
// reader types has a headline behind it, and the reader's own words lead unchecked. Only the gateway's model
// and the news server are scripted.
import React from 'react';
import { GestureHandlerRootView } from 'react-native-gesture-handler';
import { act, fireEvent, render, screen, waitFor } from '@testing-library/react-native';

import { ContinueContext } from '@/components/custom/onboarding/flow/continue';
import StoriesStep from '@/components/custom/onboarding/steps/StoriesStep';
import { gatewayCalls, initI18nEn, mockGateway, mockGql, server, signInFixtureAccount } from '@/test/helpers';

jest.mock('@/components/custom/MeraLogo', () => ({ __esModule: true, default: () => null }));
jest.mock('@/components/custom/onboarding/flow/use-keyboard-up', () => ({ useKeyboardHeight: () => 0 }));

const asked: string[] = [];
const news = (titles: string[] | null) =>
    mockGql('SearchNews', (v) => {
        asked.push(String(v.query));
        if (!titles) throw new Error('down');
        return { searchNews: titles.map((t) => ({ _id: t, title_en: t, pubDate: '2026-12-26T08:00:00.000Z', score: 1 })) };
    });
// Both answers name "Glastonbury Tickets", which no headline holds.
const MEMORY = { label: 'Glastonbury Tickets', search: 'Glastonbury Tickets' };
const model = () =>
    mockGateway((call) =>
        JSON.stringify(
            JSON.stringify(call.messages).includes('Headlines:')
                ? { options: [{ headline: 9, ...MEMORY }, { headline: 1, label: 'Glastonbury Tor supermoon', search: 'Glastonbury Tor supermoon' }] }
                : { searches: ['Glastonbury Festival'], options: [MEMORY] },
        ),
    );

const type = async (words: string) => {
    await render(
        <GestureHandlerRootView>
            <ContinueContext.Provider value={{ set: () => undefined }}>
                <StoriesStep
                    userId="user-1"
                    counts={{ country: 'GB', follows: 0, facts: 0, sources: 0 }}
                    news={{ groups: [], anyLoading: false, shownHeadlineTitles: () => [] }}
                    hotTopics={{ rows: [], loading: false, fromMera: true }}
                    onDone={jest.fn()}
                />
            </ContinueContext.Provider>
        </GestureHandlerRootView>,
    );
    const field = await screen.findByTestId('onboarding-follow-field-input');
    await fireEvent(field, 'focus');
    await act(async () => void fireEvent.changeText(field, words));
    await waitFor(() => expect(screen.getByTestId('onboarding-follow-pick-own')).toBeTruthy(), { timeout: 10_000 });
};
const rows = () => screen.getAllByTestId(/^onboarding-follow-pick-(own|\d+)$/).map((r) => String(r.props.accessibilityLabel));

jest.setTimeout(30_000);
beforeAll(initI18nEn);
beforeEach(async () => {
    asked.length = 0;
    await signInFixtureAccount();
    server.use(...model());
});

it('offers the typed words first, then only the story a headline shows, and never sends the typed words', async () => {
    server.use(news(['Supermoon rises over Glastonbury Tor']));
    await type('glastonb');
    expect(rows()).toEqual(['glastonb', expect.stringMatching(/^Glastonbury Tor supermoon/)]);
    expect(asked).toEqual(['Glastonbury Festival']);
});

it.each([
    ['holds nothing on it', 'glasto t', []],
    ['is down', 'glasto l', null],
])('when the news %s, only the typed words are offered', async (_, words, titles) => {
    server.use(news(titles));
    await type(words);
    expect(rows()).toEqual([words]);
    // No story is asked of the model without headlines to pick from.
    expect(gatewayCalls('chat')).toHaveLength(1);
});
