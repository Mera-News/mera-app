// The shared source list at its seam: You > Sources and onboarding's "I read" list, the real hook and writer on
// the in-memory database, the server faked at GraphQL.
import { act, fireEvent, render, screen, waitFor } from '@testing-library/react-native';
import { router } from 'expo-router';
import React from 'react';
import { StyleSheet } from 'react-native';

import PublicationPreferencesScreen from '@/components/custom/publication-preferences/PublicationPreferencesScreen';
import SourcesList from '@/components/custom/publication-preferences/SourcesList';
import { resetPublisherSourceNames } from '@/lib/database/services/publisher-source-names';
import { getPreferenceKind, setPreferenceKind, upsertScopePreference } from '@/lib/database/services/publication-preference-service';
import { useAppLanguageStore } from '@/lib/stores/app-language-store';
import { toastManager } from '@/lib/toast-manager';
import { initI18nEn, mockGql, mockGqlError, server } from '@/test/helpers';
import { quietLogger, settleWrites } from '@/test/integration/data/services/persona/support';

jest.mock('react-native/Libraries/Modal/Modal', () => {
    const { View } = jest.requireActual('react-native');
    return { __esModule: true, default: ({ visible, children }: { visible: boolean; children: unknown }) => (visible ? <View>{children}</View> : null) };
});

const hit = {
    __typename: 'PublisherSearchHit',
    _id: 'pub-1',
    name: 'Der Spiegel',
    website_url: 'https://spiegel.de',
    country_code: 'DEU',
    country_name: 'Germany',
    subscription_uri: null,
    matchingSources: [],
};
const answer = (publishers: unknown[]) =>
    mockGql('SearchPublishers', {
        searchPublishers: {
            __typename: 'PublisherSearchResponse',
            publishers,
            pageInfo: { __typename: 'PageInfo', endCursor: null, hasNextPage: false, pageSize: 20 },
        },
    });
const catalogue = () =>
    server.use(
        mockGql('PublicationSourcesForNewsPublisher', {
            publicationSourcesForNewsPublisher: {
                __typename: 'PublicationSourcesForPublisherResponse',
                publicationSources: [{ __typename: 'PublicationSource', _id: 's1', publication_name: 'Der Spiegel' }],
            },
        }),
    );

const openSources = async () => {
    await render(<PublicationPreferencesScreen onBack={() => undefined} />);
    await screen.findByTestId('sources-search', {}, SLOW);
};
const type = async (text: string) => {
    await act(async () => {
        fireEvent.changeText(screen.getByTestId('sources-search'), text);
    });
};
const press = async (el: Parameters<typeof fireEvent.press>[0]) => {
    await act(async () => {
        await fireEvent.press(el);
    });
    await settleWrites();
};
const NO_RESULTS = "We don't have this publisher yet";
const SLOW = { timeout: 4000 };

let logs: ReturnType<typeof quietLogger>;
beforeAll(initI18nEn);
beforeEach(() => {
    logs = quietLogger();
    resetPublisherSourceNames();
    useAppLanguageStore.setState({ appLanguage: 'en' });
    jest.mocked(router.push).mockClear();
    jest.spyOn(toastManager, 'showUndoToast').mockImplementation(() => undefined);
});
afterEach(async () => {
    await settleWrites();
    jest.restoreAllMocks();
    logs.restore();
});

describe('You > Sources', () => {
    it('finds a country by its German name and opens its page with the alpha-3', async () => {
        useAppLanguageStore.setState({ appLanguage: 'de' });
        server.use(answer([]));
        await openSources();
        await type('Deutschland');
        const row = await screen.findByTestId('sources-country-DEU', {}, SLOW);
        await press(row);
        expect(router.push).toHaveBeenCalledWith({
            pathname: '/logged-in/sources-publishers',
            params: { countryCode: 'DEU' },
        });
    });

    it('a country row has no star and no Not preferred', async () => {
        server.use(answer([]));
        await openSources();
        await type('france');
        await screen.findByTestId('sources-country-FRA', {}, SLOW);
        expect(screen.queryByTestId('sources-country-FRA-star')).toBeNull();
        expect(screen.queryByTestId('sources-country-FRA-hide')).toBeNull();
    });

    it('stars and hides a publication straight from a hit', async () => {
        catalogue();
        server.use(answer([hit]));
        await openSources();
        await type('spiegel');
        await screen.findByTestId('sources-hit-pub-1', {}, SLOW);
        await press(screen.getByTestId('sources-hit-pub-1-star'));
        await waitFor(async () => expect(await getPreferenceKind('Der Spiegel')).toBe('boost'));
        await press(screen.getByTestId('sources-hit-pub-1-hide'));
        await waitFor(async () => expect(await getPreferenceKind('Der Spiegel')).toBe('mute'));
    });

    it('does not say "no results" while a country matches', async () => {
        server.use(answer([]));
        await openSources();
        await type('france');
        await screen.findByTestId('sources-country-FRA', {}, SLOW);
        await act(async () => {
            await new Promise((r) => setTimeout(r, 200));
        });
        expect(screen.queryByText(NO_RESULTS)).toBeNull();
    });

    it('says so when neither list has a match', async () => {
        server.use(answer([]));
        await openSources();
        await type('zzqq');
        await screen.findByText(NO_RESULTS, {}, SLOW);
    });

    it('Try again reruns a failed search', async () => {
        server.use(mockGqlError('SearchPublishers', 'down'));
        await openSources();
        await type('spiegel');
        const retry = await screen.findByTestId('sources-search-retry', {}, SLOW);
        expect(screen.getByText('Search is unavailable right now')).toBeTruthy();
        server.use(answer([hit]));
        await press(retry);
        await screen.findByTestId('sources-hit-pub-1', {}, SLOW);
    });

    it('a tagged publication shows a star that writes, and its body opens the page', async () => {
        await setPreferenceKind('Der Spiegel', 'mute');
        await openSources();
        const star = await screen.findByTestId(/^sources-tagged-.*-star$/, {}, SLOW);
        await press(star);
        await waitFor(async () => expect(await getPreferenceKind('Der Spiegel')).toBe('boost'));
        const body = screen.getAllByTestId(/^sources-tagged-/).find((n) => !/-(star|hide|frame|subscribed)$/.test(n.props.testID));
        await press(body!);
        expect(router.push).toHaveBeenCalledWith({ pathname: '/logged-in/publication', params: { name: 'Der Spiegel' } });
    });
});

describe('You > Sources, more', () => {
    it('unstarring a tagged publication, which takes its row away, offers Undo that brings the star back', async () => {
        const undo = jest.mocked(toastManager.showUndoToast);
        await setPreferenceKind('Der Spiegel', 'boost');
        await openSources();
        await press(await screen.findByTestId(/^sources-tagged-.*-star$/, {}, SLOW));
        await waitFor(async () => expect(await getPreferenceKind('Der Spiegel')).toBe('none'));
        expect(undo).toHaveBeenCalledTimes(1);
        await act(async () => undo.mock.calls[0][0].onUndo?.());
        await waitFor(async () => expect(await getPreferenceKind('Der Spiegel')).toBe('boost'));
    });

    it('a hit names its country, so same-name publishers tell apart, to the eye and to screen readers', async () => {
        server.use(answer([hit, { ...hit, _id: 'pub-2', country_code: 'AUT', country_name: 'Austria' }]));
        await openSources();
        await type('spiegel');
        await screen.findByTestId('sources-hit-pub-2', {}, SLOW);
        // Settings reads the row through its body button's label; the line itself is hidden from screen readers.
        const hidden = { includeHiddenElements: true };
        expect(screen.getByTestId('sources-hit-pub-1-country', hidden)).toHaveTextContent(/Germany/);
        expect(screen.getByTestId('sources-hit-pub-2-country', hidden)).toHaveTextContent(/Austria/);
        expect(screen.getByTestId('sources-hit-pub-2').props.accessibilityLabel).toContain('Austria');
    });

    it('Try again is a 44 pt target', async () => {
        server.use(mockGqlError('SearchPublishers', 'down'));
        await openSources();
        await type('spiegel');
        const retry = await screen.findByTestId('sources-search-retry', {}, SLOW);
        // The floor sits on the wrapping View (a sm Button is ~31 pt); hitSlop carries the touch to it.
        expect(StyleSheet.flatten(screen.getByTestId('sources-search-retry-frame').props.style)?.minHeight).toBeGreaterThanOrEqual(44);
        expect(retry.props.hitSlop).toBeGreaterThanOrEqual(7);
    });
});

describe('explore host', () => {
    const exploreDraft = (tab = false) => ({
        side: 'publications' as const,
        isTab: jest.fn(() => tab),
        remove: jest.fn(),
        hasCountry: () => false,
        addCountry: jest.fn(),
        removeCountry: jest.fn(),
        add: jest.fn(),
        hasPlace: () => false,
        addPlace: jest.fn(),
        removePlace: jest.fn(),
    });

    it('a hit with no tab shows a + like a country, and the + adds it; there is no star', async () => {
        server.use(answer([hit]));
        const draft = exploreDraft();
        await render(<SourcesList query="spiegel" items={[]} host="explore" draft={draft} />);
        await screen.findByTestId('sources-hit-pub-1', {}, SLOW);
        expect(screen.queryByTestId('sources-hit-pub-1-star')).toBeNull();
        await press(screen.getByTestId('sources-hit-pub-1-add'));
        expect(draft.add).toHaveBeenCalledWith(expect.objectContaining({ publisherId: 'pub-1', rawName: 'Der Spiegel', countryCode: 'DEU' }));
    });

    it('a hit from a preferred country is still added, never sent to the country help', async () => {
        await upsertScopePreference({ scopeKind: 'country', scopeValue: 'DEU', label: 'Germany', weight: 0.5 });
        server.use(answer([hit]));
        const draft = exploreDraft();
        await render(<SourcesList query="spiegel" items={[]} host="explore" draft={draft} />);
        await screen.findByTestId('sources-hit-pub-1', {}, SLOW);
        await press(screen.getByTestId('sources-hit-pub-1-add'));
        expect(draft.add).toHaveBeenCalled();
    });

    it('a hit that is a tab shows the minus, never a star, even starred', async () => {
        await setPreferenceKind('Der Spiegel', 'boost');
        server.use(answer([hit]));
        const draft = exploreDraft(true);
        await render(<SourcesList query="spiegel" items={[]} host="explore" draft={draft} />);
        await screen.findByTestId('sources-hit-pub-1', {}, SLOW);
        expect(screen.queryByTestId('sources-hit-pub-1-add')).toBeNull();
        expect(screen.queryByTestId('sources-hit-pub-1-star')).toBeNull();
        await press(screen.getByTestId('sources-hit-pub-1-remove'));
        expect(draft.remove).toHaveBeenCalledWith('pub-1');
        expect(draft.add).not.toHaveBeenCalled();
    });

    it('a Not preferred publication found by search can still be a tab', async () => {
        await setPreferenceKind('Der Spiegel', 'mute');
        server.use(answer([hit]));
        const draft = exploreDraft();
        await render(<SourcesList query="spiegel" items={[]} host="explore" draft={draft} />);
        await press(await screen.findByTestId('sources-hit-pub-1-add', {}, SLOW));
        expect(draft.add).toHaveBeenCalled();
    });
});
