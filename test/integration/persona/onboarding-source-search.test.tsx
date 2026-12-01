// "I read" search for a publication from another country, in another language than the reader's home
// (a reader in the Netherlands who reads The Times of India). The app must send the reader's words as
// typed and show every publisher the server returns: no country, language or activity filter of its own.
import React from 'react';
import { GestureHandlerRootView } from 'react-native-gesture-handler';
import { act, fireEvent, render, screen } from '@testing-library/react-native';

import SourcesStep from '@/components/custom/onboarding/steps/SourcesStep';
import { resetPublisherSourceNames } from '@/lib/database/services/publisher-source-names';
import { useAppLanguageStore } from '@/lib/stores/app-language-store';
import { initI18nEn, mockGql, server } from '@/test/helpers';

jest.mock('@/components/custom/MeraLogo', () => ({ __esModule: true, default: () => null }));
jest.mock('react-native/Libraries/Modal/Modal', () => {
    const { View } = jest.requireActual('react-native');
    return { __esModule: true, default: ({ visible, children }: { visible: boolean; children: unknown }) => (visible ? <View>{children}</View> : null) };
});

const COUNTS = { country: 'NL', follows: 3, facts: 3, sources: 0 };
const NEWS = { groups: [], anyLoading: false, retry: () => undefined, shownHeadlineTitles: () => [] };
const toi = {
    __typename: 'PublisherSearchHit',
    _id: 'pub-toi',
    name: 'Times of India',
    website_url: 'https://timesofindia.indiatimes.com',
    country_code: 'IND',
    country_name: 'India',
    subscription_uri: null,
    matchingSources: [],
};

jest.setTimeout(30000);
beforeAll(initI18nEn);
beforeEach(() => {
    resetPublisherSourceNames();
    useAppLanguageStore.setState({ appLanguage: 'nl' });
});
afterEach(() => useAppLanguageStore.setState({ appLanguage: 'en' }));

it('a Dutch reader in the Netherlands finds The Times of India, sent exactly as typed', async () => {
    const sent: Record<string, unknown>[] = [];
    server.use(
        mockGql('SearchPublishers', (variables) => {
            sent.push(variables);
            return {
                searchPublishers: {
                    __typename: 'PublisherSearchResponse',
                    publishers: [toi],
                    pageInfo: { __typename: 'PageInfo', endCursor: null, hasNextPage: false, pageSize: 20 },
                },
            };
        }),
    );
    await render(
        <GestureHandlerRootView>
            <SourcesStep userId="user-1" counts={COUNTS} news={NEWS} onDone={jest.fn()} />
        </GestureHandlerRootView>,
    );
    await act(async () => {
        fireEvent.changeText(screen.getByTestId('onboarding-sources-field-input'), 'times of india');
    });
    expect(await screen.findByTestId('sources-hit-pub-toi-frame', undefined, { timeout: 4000 })).toBeTruthy();
    expect(sent.at(-1)).toMatchObject({ query: 'times of india', first: 20 });
});
