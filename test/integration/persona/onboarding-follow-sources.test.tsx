// The follow and sources steps at their seam. Follow: the model calls and the story writers are faked at
// the screen's seam (flow/deps), so this covers what the screen decides to write. Sources: the real
// search and row writers on the in-memory database, the server faked at GraphQL.
import React from 'react';
import { GestureHandlerRootView } from 'react-native-gesture-handler';
import { act, fireEvent, render, screen, waitFor } from '@testing-library/react-native';

import { HINT_ROTATE_MS } from '@/components/custom/onboarding/flow/use-rotating-hint';
import FollowStep from '@/components/custom/onboarding/steps/FollowStep';
import { useDisplayPrefsStore } from '@/lib/stores/display-prefs-store';
import { followOnboardingStory } from '@/lib/onboarding-data/answers';
import SourcesStep from '@/components/custom/onboarding/steps/SourcesStep';
import { getPreferenceKind } from '@/lib/database/services/publication-preference-service';
import { resetPublisherSourceNames } from '@/lib/database/services/publisher-source-names';
import { initI18nEn, mockGql, server } from '@/test/helpers';
import { settleWrites } from '@/test/integration/data/services/persona/support';

jest.mock('@/components/custom/MeraLogo', () => ({ __esModule: true, default: () => null }));
jest.mock('react-native/Libraries/Modal/Modal', () => {
    const { View } = jest.requireActual('react-native');
    return { __esModule: true, default: ({ visible, children }: { visible: boolean; children: unknown }) => (visible ? <View>{children}</View> : null) };
});

// The story writers are the real ones (the ticks are drawn from the stored follows), observed here.
const mockFollow = jest.fn();
const mockUnfollow = jest.fn();
const mockState = { completions: null as unknown };
jest.mock('@/components/custom/onboarding/flow/deps', () => {
    const actual = jest.requireActual('@/components/custom/onboarding/flow/deps');
    return {
        ...actual,
        followOnboardingStory: (s: { label: string; searchText: string }) => {
            mockFollow(s);
            return actual.followOnboardingStory(s);
        },
        deleteTrackedStoryById: (id: string) => {
            mockUnfollow(id);
            return actual.deleteTrackedStoryById(id);
        },
        useOnboardingSuggest: (run: { name: string }, input: unknown) =>
            input && run.name === 'completeFollow'
                ? { data: mockState.completions, loading: false, skipped: false }
                : run.name === 'suggestFollowHints'
                  ? { data: ['neo-Nazi cage fighting'], loading: false, skipped: false }
                  : { data: null, loading: false, skipped: true },
    };
});

const COUNTS = { country: 'NL', follows: 0, facts: 0, sources: 0 };
const NEWS = { groups: [], anyLoading: false, retry: () => undefined, shownHeadlineTitles: () => ['A headline'] };
const mount = (Step: typeof FollowStep, news: typeof NEWS = NEWS) =>
    render(
        <GestureHandlerRootView>
            <Step userId="user-1" counts={COUNTS} news={news} onDone={jest.fn()} />
        </GestureHandlerRootView>,
    );

jest.setTimeout(30000);
beforeAll(initI18nEn);
beforeEach(() => {
    mockFollow.mockClear();
    mockUnfollow.mockClear();
    mockState.completions = null;
});

describe('follow step', () => {
    it('shows the sentence with the hint and no helper line', async () => {
        await mount(FollowStep);
        expect(screen.queryByText(/Pick 3 stories to follow/)).toBeNull();
        expect(screen.getByTestId('onboarding-follow-field-input').props.placeholder).toBe('Formula 1');
    });

    it('in Lite mode the examples still turn (Lite stops movement, not a text change)', async () => {
        // Owner's older Android phone runs in Lite by its memory class: the blank stuck on "Formula 1".
        useDisplayPrefsStore.setState({ liteMode: true });
        jest.useFakeTimers();
        try {
            await mount(FollowStep);
            expect(screen.getByTestId('onboarding-follow-field-input').props.placeholder).toBe('Formula 1');
            await act(async () => {
                jest.advanceTimersByTime(HINT_ROTATE_MS + 50);
            });
            expect(screen.getByTestId('onboarding-follow-field-input').props.placeholder).toBe('the Champions League');
        } finally {
            jest.useRealTimers();
            useDisplayPrefsStore.setState({ liteMode: false });
        }
    });

    it('a hint is only ever a vetted example, never a model line made from the headlines', async () => {
        // The model, given a headline about an extremist cage fight, once offered it as an example.
        await mount(FollowStep);
        expect(screen.getByTestId('onboarding-follow-field-input').props.placeholder).not.toMatch(/nazi|cage/i);
    });

    it('offline, the typed row alone follows on a tap and unticking it stops the follow; no chips are drawn', async () => {
        await mount(FollowStep);
        await fireEvent.changeText(screen.getByTestId('onboarding-follow-field-input'), 'Formula 1');
        const row = screen.getByTestId('onboarding-follow-suggestions-formula 1');
        expect(row.props.accessibilityRole).toBe('checkbox');
        await fireEvent.press(row);
        await waitFor(() => expect(mockFollow).toHaveBeenCalledWith({ label: 'Formula 1', searchText: 'Formula 1' }));
        // A pick clears the field; the pick shows as its news group (the flow's), never as a chip here.
        await waitFor(() => expect(screen.getByTestId('onboarding-follow-field-input').props.value).toBe(''));
        expect(screen.queryByLabelText('Remove Formula 1')).toBeNull();

        await fireEvent.changeText(screen.getByTestId('onboarding-follow-field-input'), 'Formula 1');
        await waitFor(() => expect(screen.getByTestId('onboarding-follow-suggestions-formula 1').props.accessibilityState.checked).toBe(true));
        await fireEvent.press(screen.getByTestId('onboarding-follow-suggestions-formula 1'));
        await waitFor(() => expect(mockUnfollow).toHaveBeenCalledTimes(1));
        await waitFor(() => expect(screen.getByTestId('onboarding-follow-suggestions-formula 1').props.accessibilityState.checked).toBe(false));
    });

    it('Mera’s completions are a multi-select list; a pick clears the field; a tap on a checked row unfollows', async () => {
        mockState.completions = [
            { label: 'Formula 1', search: 'Formula 1', own: true },
            { label: 'Formula 1 calendar', search: 'Formula 1 race calendar' },
        ];
        await mount(FollowStep);
        await fireEvent.changeText(screen.getByTestId('onboarding-follow-field-input'), 'Formula');
        await fireEvent.press(await screen.findByTestId('onboarding-follow-suggestions-formula 1 race calendar'));
        await waitFor(() => expect(mockFollow).toHaveBeenCalledWith({ label: 'Formula 1 calendar', searchText: 'Formula 1 race calendar' }));
        // The field clears after a pick; typing again shows the picked row ticked.
        await waitFor(() => expect(screen.getByTestId('onboarding-follow-field-input').props.value).toBe(''));
        await fireEvent.changeText(screen.getByTestId('onboarding-follow-field-input'), 'Formula');
        await waitFor(() => expect(screen.getByTestId('onboarding-follow-suggestions-formula 1 race calendar').props.accessibilityState.checked).toBe(true));
        await fireEvent.press(screen.getByTestId('onboarding-follow-suggestions-formula 1'));
        await waitFor(() => expect(mockFollow).toHaveBeenCalledTimes(2));
        await fireEvent.changeText(screen.getByTestId('onboarding-follow-field-input'), 'Formula');
        await fireEvent.press(await screen.findByTestId('onboarding-follow-suggestions-formula 1 race calendar'));
        await waitFor(() => expect(mockUnfollow).toHaveBeenCalledTimes(1));
    });

    it('a resume shows the follows made before it as checked rows', async () => {
        await followOnboardingStory({ label: 'Dutch elections', searchText: 'Dutch elections' });
        await mount(FollowStep);
        await fireEvent.changeText(screen.getByTestId('onboarding-follow-field-input'), 'Dutch elections');
        await waitFor(() => expect(screen.getByTestId('onboarding-follow-suggestions-dutch elections').props.accessibilityState.checked).toBe(true));
    });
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

describe('sources step', () => {
    beforeEach(() => {
        resetPublisherSourceNames();
        server.use(
            mockGql('SearchPublishers', {
                searchPublishers: {
                    __typename: 'PublisherSearchResponse',
                    publishers: [hit],
                    pageInfo: { __typename: 'PageInfo', endCursor: null, hasNextPage: false, pageSize: 20 },
                },
            }),
            mockGql('PublicationSourcesForNewsPublisher', {
                publicationSourcesForNewsPublisher: {
                    __typename: 'PublicationSourcesForPublisherResponse',
                    publicationSources: [{ __typename: 'PublicationSource', _id: 's1', publication_name: 'Der Spiegel' }],
                },
            }),
        );
    });

    const source = (name: string, lang: string) => ({ __typename: 'PublicationSource', _id: `s-${name}`, publication_name: name, category: 'news', publication_type: null, categories: [], feed_language_code: lang, detected_language_code: lang });
    const publisher = (id: string, name: string, lang: string) => ({ __typename: 'NewsPublisher', _id: id, name, website_url: null, country_code: 'NLD', subscription_uri: null, publicationSources: [source(name, lang)] });
    const seen = (name: string, language: string) => ({ kind: 'headline', key: `h:${name}`, article: { _id: name, publicationSource: { publication_name: name }, original_language_code: language } });
    const newsWith = (...cards: unknown[]) => ({ ...NEWS, groups: [{ key: 'world', kind: 'world', status: 'ready', cards, createdAt: 0 }] }) as unknown as typeof NEWS;
    const mastheadIds = () => screen.getAllByTestId(/^onboarding-masthead-(?!.*-star)/).map((n) => n.props.testID.replace('onboarding-masthead-', ''));

    it('lists the outlets seen so far in the reader language first, then the country fill without duplicates', async () => {
        server.use(
            mockGql('GetNewsPublishers', {
                newsPublishers: {
                    __typename: 'NewsPublishersResponse',
                    newsPublishers: [publisher('p-alpha', 'Alpha Post', 'en'), publisher('p-daily', 'Daily Tribune', 'en'), publisher('p-beta', 'Beta Zeitung', 'de'), publisher('pub-1', 'Der Spiegel', 'en')],
                    pageInfo: { __typename: 'CursorPageInfo', endCursor: null, hasNextPage: false, pageSize: 40 },
                },
            }),
            mockGql('SearchPublishers', (v) => ({
                searchPublishers: {
                    __typename: 'PublisherSearchResponse',
                    publishers: [{ ...hit, _id: `p-${String(v.query).split(' ')[0].toLowerCase()}`, name: String(v.query) }],
                    pageInfo: { __typename: 'PageInfo', endCursor: null, hasNextPage: false, pageSize: 5 },
                },
            })),
        );
        // A German headline from a publisher that is in the fill is not "seen in my language".
        await mount(SourcesStep, newsWith(seen('Seen Elsewhere', 'en'), seen('Daily Tribune', 'en-GB'), seen('Beta Zeitung', 'de')));
        await waitFor(() => expect(mastheadIds()).toEqual(['p-seen', 'p-daily', 'p-alpha', 'pub-1']), { timeout: 4000 });
    });

    it('a seen source named unlike its publisher still finds it, and a name seen twice is asked once', async () => {
        const asked: string[] = [];
        server.use(
            mockGql('GetNewsPublishers', {
                newsPublishers: { __typename: 'NewsPublishersResponse', newsPublishers: [], pageInfo: { __typename: 'CursorPageInfo', endCursor: null, hasNextPage: false, pageSize: 40 } },
            }),
            mockGql('SearchPublishers', (v) => {
                asked.push(String(v.query));
                return {
                    searchPublishers: {
                        __typename: 'PublisherSearchResponse',
                        publishers: [{ ...hit, _id: 'p-planet', name: 'Planet Media Group', matchingSources: [source('The Daily Planet', 'en')] }],
                        pageInfo: { __typename: 'PageInfo', endCursor: null, hasNextPage: false, pageSize: 5 },
                    },
                };
            }),
        );
        await mount(SourcesStep, newsWith(seen('The Daily Planet', 'en'), { ...seen('The Daily Planet', 'en'), key: 'h:again' }));
        await waitFor(() => expect(mastheadIds()).toEqual(['p-planet']), { timeout: 4000 });
        expect(asked).toEqual(['The Daily Planet']);
    });

    it('a tap anywhere on a masthead row stars it, a second tap unstars it', async () => {
        server.use(
            mockGql('GetNewsPublishers', {
                newsPublishers: {
                    __typename: 'NewsPublishersResponse',
                    newsPublishers: [publisher('pub-1', 'Der Spiegel', 'en')],
                    pageInfo: { __typename: 'CursorPageInfo', endCursor: null, hasNextPage: false, pageSize: 40 },
                },
            }),
        );
        await mount(SourcesStep);
        const row = await screen.findByTestId('onboarding-masthead-pub-1', undefined, { timeout: 4000 });
        expect(row.props.accessibilityLabel).toBe('Add Der Spiegel to your sources');
        await act(async () => {
            await fireEvent.press(row);
        });
        await settleWrites();
        await waitFor(async () => expect(await getPreferenceKind('Der Spiegel')).toBe('boost'));
        await waitFor(() => expect(screen.getByTestId('onboarding-masthead-pub-1').props.accessibilityLabel).toBe('Remove Der Spiegel from your sources'));
        expect(screen.getByTestId('onboarding-masthead-pub-1').props.accessibilityState.selected).toBe(true);
        await act(async () => {
            await fireEvent.press(screen.getByTestId('onboarding-masthead-pub-1'));
        });
        await settleWrites();
        await waitFor(async () => expect(await getPreferenceKind('Der Spiegel')).not.toBe('boost'));
    });

    it('shows no dropdown until the reader types, then a star picks the publication (no chip)', async () => {
        await mount(SourcesStep);
        expect(screen.getByText(/Can't find a publication you read/)).toBeTruthy();
        expect(screen.queryByTestId('onboarding-sources-dropdown')).toBeNull();

        await act(async () => {
            fireEvent.changeText(screen.getByTestId('onboarding-sources-field-input'), 'spiegel');
        });
        const star = await screen.findByTestId('sources-hit-pub-1-star', undefined, { timeout: 4000 });
        await act(async () => {
            await fireEvent.press(star);
        });
        await settleWrites();
        await waitFor(async () => expect(await getPreferenceKind('Der Spiegel')).toBe('boost'));
        expect(screen.queryByLabelText('Remove Der Spiegel')).toBeNull();
    });
});
