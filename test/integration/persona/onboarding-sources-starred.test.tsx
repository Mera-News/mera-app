// "Publications I trust" keeps every starred publication right under the input (owner): in star order, the
// first starred first, and never removed, even on unstar, so a row never jumps under a finger. A starred search
// hit joins them once the search closes. The real list, row writers and in-memory database; the server faked at
// GraphQL for a search hit's names.
import React from 'react';
import { GestureHandlerRootView } from 'react-native-gesture-handler';
import { act, fireEvent, render, screen, waitFor } from '@testing-library/react-native';

import SourcesList, { type SourceItem } from '@/components/custom/publication-preferences/SourcesList';
import { getPreferenceKind } from '@/lib/database/services/publication-preference-service';
import { resetPublisherSourceNames } from '@/lib/database/services/publisher-source-names';
import { initI18nEn, mockGql, server } from '@/test/helpers';
import { settleWrites } from '@/test/integration/data/services/persona/support';

jest.mock('react-native/Libraries/Modal/Modal', () => {
    const { View } = jest.requireActual('react-native');
    return { __esModule: true, default: ({ visible, children }: { visible: boolean; children: unknown }) => (visible ? <View>{children}</View> : null) };
});

const NAMES = ['Trouw', 'NRC', 'De Volkskrant', 'Het Parool', 'NOS', 'AD', 'Telegraaf', 'Fd', 'RTL Nieuws', 'Nu.nl', 'Tubantia', 'BN DeStem', 'Leeuwarder Courant'];
const outlet = (name: string, i: number): SourceItem => ({
    kind: 'publisher',
    key: `pub-${i}`,
    publisherId: `pub-${i}`,
    rawName: name,
    countryCode: 'NLD',
    sourceNames: [name],
    testID: `onboarding-masthead-pub-${i}`,
});
const ITEMS = NAMES.slice(0, 12).map(outlet);

const list = (query = '') => (
    <GestureHandlerRootView>
        <SourcesList query={query} items={ITEMS} host="onboarding" />
    </GestureHandlerRootView>
);
const order = () => screen.getAllByTestId(/^onboarding-masthead-pub-\d+$/).map((n) => n.props.testID.replace('onboarding-masthead-', ''));
const star = async (id: string, name: string, kind: 'boost' | 'none' = 'boost') => {
    await act(async () => {
        await fireEvent.press(screen.getByTestId(`onboarding-masthead-${id}`));
    });
    await settleWrites();
    await waitFor(async () => expect((await getPreferenceKind(name)) ?? 'none').toBe(kind));
};

jest.setTimeout(30000);
beforeAll(initI18nEn);
beforeEach(() => resetPublisherSourceNames());

it('starring moves a row right under the input; a second star joins under the first, which stays', async () => {
    await render(list());
    expect(order().slice(0, 3)).toEqual(['pub-0', 'pub-1', 'pub-2']);

    await star('pub-2', 'De Volkskrant');
    await waitFor(() => expect(order()[0]).toBe('pub-2'));
    expect(order()).toHaveLength(12);

    await star('pub-5', 'AD');
    await waitFor(() => expect(order().slice(0, 2)).toEqual(['pub-2', 'pub-5']));
    expect(order().slice(2, 4)).toEqual(['pub-0', 'pub-1']);
});

it('unstarring leaves the row where it is', async () => {
    await render(list());
    await star('pub-3', 'Het Parool');
    await waitFor(() => expect(order()[0]).toBe('pub-3'));
    await star('pub-3', 'Het Parool', 'none');
    expect(order()[0]).toBe('pub-3');
    expect(order()).toHaveLength(12);
});

it('a star on a search hit shows that publication on top once the search closes, beyond the 12 outlets', async () => {
    server.use(
        mockGql('SearchPublishers', {
            searchPublishers: {
                __typename: 'PublisherSearchResponse',
                publishers: [
                    { __typename: 'PublisherSearchHit', _id: 'pub-12', name: 'Leeuwarder Courant', website_url: null, country_code: 'NLD', country_name: 'Netherlands', subscription_uri: null, matchingSources: [] },
                ],
                pageInfo: { __typename: 'PageInfo', endCursor: null, hasNextPage: false, pageSize: 20 },
            },
        }),
        mockGql('PublicationSourcesForNewsPublisher', {
            publicationSourcesForNewsPublisher: {
                __typename: 'PublicationSourcesForPublisherResponse',
                publicationSources: [{ __typename: 'PublicationSource', _id: 's-lc', publication_name: 'Leeuwarder Courant' }],
            },
        }),
    );
    const view = await render(list('leeuwarder'));
    const hit = await screen.findByTestId('sources-hit-pub-12', undefined, { timeout: 4000 });
    await act(async () => {
        await fireEvent.press(hit);
    });
    await settleWrites();
    await waitFor(async () => expect(await getPreferenceKind('Leeuwarder Courant')).toBe('boost'));

    await view.rerender(list(''));
    await waitFor(() => expect(order()[0]).toBe('pub-12'));
    expect(order()).toHaveLength(13);
});
