// For you > Profile > Publications: the filter chips over the real tagged list (preferences and a
// subscription written by the real services on the in-memory database), the server faked at GraphQL.
import { act, fireEvent, render, screen } from '@testing-library/react-native';
import React from 'react';

import PublicationPreferencesScreen from '@/components/custom/publication-preferences/PublicationPreferencesScreen';
import { upsertPreference, upsertScopePreference } from '@/lib/database/services/publication-preference-service';
import { upsertSubscription } from '@/lib/database/services/user-publication-subscription-service';
import { useAppLanguageStore } from '@/lib/stores/app-language-store';
import { initI18nEn, mockGql, server } from '@/test/helpers';
import { quietLogger, settleWrites } from '@/test/integration/data/services/persona/support';

jest.mock('react-native/Libraries/Modal/Modal', () => {
    const { View } = jest.requireActual('react-native');
    return { __esModule: true, default: ({ visible, children }: { visible: boolean; children: unknown }) => (visible ? <View>{children}</View> : null) };
});

const SLOW = { timeout: 4000 };
// Row names sit under the row's own label, hidden from queries by default.
const HIDDEN = { includeHiddenElements: true };
const NAMES = ['Alpha News', 'Beta Times', 'Zeta Daily'] as const;
const listed = () => NAMES.filter((n) => screen.queryByText(n, HIDDEN) != null);
const pick = async (id: string) => {
    await act(async () => {
        fireEvent.press(screen.getByTestId(`sources-filter-${id}`));
    });
};

let logs: ReturnType<typeof quietLogger>;
beforeAll(initI18nEn);
beforeEach(() => {
    logs = quietLogger();
    useAppLanguageStore.setState({ appLanguage: 'en' });
});
afterEach(async () => {
    await settleWrites();
    logs.restore();
});

describe('Publications filter chips', () => {
    it('All, Preferred (starred or subscribed), Not preferred and Subscribed each slice the list', async () => {
        await upsertPreference({ publicationName: 'Zeta Daily', weight: 0.5 });
        await upsertPreference({ publicationName: 'Beta Times', weight: -1 });
        await upsertScopePreference({ scopeKind: 'country', scopeValue: 'IND', label: 'India', weight: 0.5 });
        await upsertSubscription({ publisherId: 'p2', publisherName: 'Alpha News', countryCode: 'IND', sourceNames: ['Alpha News'] });
        await render(<PublicationPreferencesScreen onBack={() => undefined} />);
        await screen.findByTestId('sources-filter-all', {}, SLOW);
        await screen.findByText('Alpha News', HIDDEN, SLOW);

        expect(listed()).toEqual(['Alpha News', 'Beta Times', 'Zeta Daily']);
        expect(screen.getByTestId('sources-filter-all').props.accessibilityState).toEqual({ selected: true });

        await pick('preferred');
        expect(listed()).toEqual(['Alpha News', 'Zeta Daily']);
        expect(screen.queryAllByTestId(/^sources-scope-/).length).toBeGreaterThan(0);

        await pick('not-preferred');
        expect(listed()).toEqual(['Beta Times']);
        expect(screen.queryAllByTestId(/^sources-scope-/)).toHaveLength(0);

        await pick('subscribed');
        expect(listed()).toEqual(['Alpha News']);
    });

    it('a filter with nothing says so; typing hides the chips and searches every row', async () => {
        server.use(
            mockGql('SearchPublishers', {
                searchPublishers: {
                    __typename: 'PublisherSearchResponse',
                    publishers: [],
                    pageInfo: { __typename: 'PageInfo', endCursor: null, hasNextPage: false, pageSize: 20 },
                },
            }),
        );
        await upsertPreference({ publicationName: 'Zeta Daily', weight: 0.5 });
        await render(<PublicationPreferencesScreen onBack={() => undefined} />);
        await screen.findByText('Zeta Daily', HIDDEN, SLOW);

        await pick('subscribed');
        expect(screen.getByTestId('sources-filter-empty')).toBeTruthy();
        expect(screen.queryByText('Zeta Daily', HIDDEN)).toBeNull();

        await act(async () => {
            fireEvent.changeText(screen.getByTestId('sources-search'), 'zeta');
        });
        expect(screen.queryByTestId('sources-filter-all')).toBeNull();
        expect(screen.queryByTestId('sources-filter-empty')).toBeNull();
    });

    it('shows no chips with nothing tagged', async () => {
        await render(<PublicationPreferencesScreen onBack={() => undefined} />);
        await screen.findByTestId('sources-empty', {}, SLOW);
        expect(screen.queryByTestId('sources-filter-all')).toBeNull();
    });
});
