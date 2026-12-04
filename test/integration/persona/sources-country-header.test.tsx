// The country page's header is resolved at render from the pushed code, so a language switch while
// the page is open renames it. An older link that still carries `countryName` shows it only when
// the code cannot be named.
import { act, render, screen } from '@testing-library/react-native';
import React from 'react';

import SourcesL2PublisherList from '@/components/custom/config-panel/SourcesL2PublicationList';
import { useAppLanguageStore } from '@/lib/stores/app-language-store';
import { initI18nEn, mockGql, server } from '@/test/helpers';

jest.mock('react-native/Libraries/Modal/Modal', () => {
    const { View } = jest.requireActual('react-native');
    return { __esModule: true, default: ({ visible, children }: { visible: boolean; children: unknown }) => (visible ? <View>{children}</View> : null) };
});

beforeAll(initI18nEn);
beforeEach(() => {
    useAppLanguageStore.setState({ appLanguage: 'de' });
    server.use(
        mockGql('GetNewsPublishers', {
            newsPublishers: {
                __typename: 'NewsPublishersResponse',
                publishers: [],
                pageInfo: { __typename: 'PageInfo', endCursor: null, hasNextPage: false, pageSize: 5 },
            },
        }),
    );
});

it('names the country in the app language and follows a switch', async () => {
    await render(<SourcesL2PublisherList countryCode="DEU" onBack={() => undefined} />);
    expect(await screen.findByText('Deutschland')).toBeTruthy();

    await act(async () => {
        useAppLanguageStore.setState({ appLanguage: 'fr' });
    });
    expect(await screen.findByText('Allemagne')).toBeTruthy();
});

it("keeps an old link's countryName when the code cannot be named", async () => {
    await render(<SourcesL2PublisherList countryCode="ZZZ" countryName="Old name" onBack={() => undefined} />);
    expect(await screen.findByText('Old name')).toBeTruthy();
});
