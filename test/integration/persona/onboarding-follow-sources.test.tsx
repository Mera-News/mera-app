// The follow ask page and the sources step at their seam. Follow: the model calls and the story writers
// are faked at the screen's seam (flow/deps), so this covers what the page decides (pick, thinking,
// topics, Back). Sources: the real search and row writers on the in-memory database, the server faked
// at GraphQL.
import React from 'react';
import { GestureHandlerRootView } from 'react-native-gesture-handler';
import { act, fireEvent, render, screen, waitFor } from '@testing-library/react-native';

import { createBackRegistry, OnboardingBackContext } from '@/components/custom/onboarding/flow/back';
import { ContinueContext, type ContinueAction } from '@/components/custom/onboarding/flow/continue';
import FollowStep from '@/components/custom/onboarding/steps/FollowStep';
import { followOnboardingStory } from '@/lib/onboarding-data/answers';
import { toastManager } from '@/lib/toast-manager';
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

// The story writers are the real ones (the stored follows are read back), observed here.
const mockFollow = jest.fn();
const mockUnfollow = jest.fn();
const mockState = { completions: null as unknown, today: [] as string[], todayLoading: false };
jest.mock('@/lib/onboarding-data/today-topics', () => ({
    useTodayTopics: () => ({ topics: mockState.today, loading: mockState.todayLoading }),
}));
jest.mock('@/components/custom/onboarding/flow/deps', () => {
    const actual = jest.requireActual('@/components/custom/onboarding/flow/deps');
    return {
        ...actual,
        followOnboardingStory: (s: { label: string; searchText: string }) => mockFollow(s) ?? actual.followOnboardingStory(s),
        unfollowOnboardingStory: (search: string) => {
            mockUnfollow(search);
            return actual.unfollowOnboardingStory(search);
        },
        useOnboardingSuggest: (run: { name: string }, input: unknown) =>
            input && run.name === 'completeFollow'
                ? { data: mockState.completions, loading: false, skipped: false }
                : { data: null, loading: false, skipped: true },
    };
});

const COUNTS = { country: 'NL', follows: 0, facts: 0, sources: 0 };
const NEWS = { groups: [], anyLoading: false, retry: () => undefined, shownHeadlineTitles: () => ['A headline'] };
const mount = (Step: typeof SourcesStep, news: typeof NEWS = NEWS) =>
    render(
        <GestureHandlerRootView>
            <Step userId="user-1" counts={COUNTS} news={news} onDone={jest.fn()} />
        </GestureHandlerRootView>,
    );

let action: ContinueAction | null = null;
const registry = createBackRegistry();
const openFollow = (extra: { counts?: typeof COUNTS; nth?: 1 | 2 } = {}) =>
    render(
        <ContinueContext.Provider value={{ set: (a) => void (action = a) }}>
            <OnboardingBackContext.Provider value={registry}>
                <FollowStep userId="user-1" counts={extra.counts ?? COUNTS} news={NEWS} nth={extra.nth} onDone={jest.fn()} />
            </OnboardingBackContext.Provider>
        </ContinueContext.Provider>,
    );
const field = () => screen.getByTestId('onboarding-follow-field-input');
const toTopics = () => screen.findByTestId('onboarding-topics', undefined, { timeout: 4000 });

jest.setTimeout(30000);
beforeAll(initI18nEn);
beforeEach(() => {
    action = null;
    mockFollow.mockClear();
    mockState.todayLoading = false;
    mockUnfollow.mockClear();
    mockState.completions = null;
    mockState.today = [];
});

describe('follow ask page', () => {
    it('with the blank empty shows today’s topics as chips, and hides the line and chips when there are none', async () => {
        mockState.today = ['Dutch housing market', 'NS rail strike'];
        const view = await openFollow();
        expect(screen.getByText("Or follow what's big today")).toBeTruthy();
        expect(screen.getByTestId('onboarding-follow-today-1')).toBeTruthy();
        expect(screen.getByText('NS rail strike')).toBeTruthy();
        expect(action).toBeNull();
        await view.unmount();

        mockState.today = [];
        await openFollow();
        expect(screen.queryByText(/big today/)).toBeNull();
        expect(screen.queryByTestId('onboarding-follow-today-0')).toBeNull();
    });

    it('typing shows the dropdown with Mera’s rows first and the as-written row last', async () => {
        mockState.today = ['NS rail strike'];
        mockState.completions = [
            { label: 'Formula', search: 'Formula', own: true },
            { label: 'Formula 1', search: 'Formula 1 racing' },
            { label: 'Formula E', search: 'Formula E racing' },
        ];
        await openFollow();
        await fireEvent.changeText(field(), 'Formula');
        expect(await screen.findByText('Pick the one you mean.')).toBeTruthy();
        expect(screen.getByTestId('onboarding-follow-pick-0')).toBeTruthy();
        expect(screen.getByTestId('onboarding-follow-pick-1')).toBeTruthy();
        expect(screen.getByText('Formula (as I wrote it)')).toBeTruthy();
        expect(screen.getByTestId('onboarding-follow-pick-own')).toBeTruthy();
        expect(action).toBeNull();
    });

    it('offline, only the as-written row shows', async () => {
        await openFollow();
        await fireEvent.changeText(field(), 'Formula 1');
        await screen.findByTestId('onboarding-follow-pick-own');
        expect(screen.queryByTestId('onboarding-follow-pick-0')).toBeNull();
    });

    it('one tap follows, thinks, then shows the story’s one topic as a chip with Continue', async () => {
        mockState.completions = [
            { label: 'Formula', search: 'Formula', own: true },
            { label: 'Formula 1', search: 'Formula 1 racing' },
        ];
        await openFollow();
        await fireEvent.changeText(field(), 'Formula');
        await fireEvent.press(await screen.findByTestId('onboarding-follow-pick-0'));
        await waitFor(() => expect(mockFollow).toHaveBeenCalledWith({ label: 'Formula 1', searchText: 'Formula 1 racing' }));
        expect(screen.getByTestId('onboarding-thinking').props.accessibilityRole).toBe('progressbar');
        expect(action).toBeNull();

        await toTopics();
        expect(screen.getByText('Mera will track these for you')).toBeTruthy();
        expect(screen.getByText('Formula 1 racing')).toBeTruthy();
        expect(field().props.value).toBe('Formula 1');
        // Still editable before Continue: a tap goes back to the pick.
        expect(field().props.editable).toBe(true);
        expect(action).toMatchObject({ enabled: true });
    });

    it('a follow the app could not make says so and goes back to the choices', async () => {
        const error = jest.spyOn(toastManager, 'showError').mockImplementation(() => undefined);
        mockState.today = ['NS rail strike'];
        mockFollow.mockResolvedValueOnce('skipped');
        await openFollow();
        await fireEvent.press(screen.getByTestId('onboarding-follow-today-0'));
        await waitFor(() => expect(error).toHaveBeenCalledWith("Couldn't follow that. Try another.", ''));
        expect(await screen.findByTestId('onboarding-follow-today-0')).toBeTruthy();
    });

    it("what's big today shows its line with placeholder pills while it loads", async () => {
        mockState.todayLoading = true;
        await openFollow();
        expect(screen.getByText("Or follow what's big today")).toBeTruthy();
        expect(screen.getByTestId('onboarding-follow-today-loading')).toBeTruthy();
    });

    it("what's big today is not there at all when none came", async () => {
        mockState.today = [];
        await openFollow();
        expect(screen.queryByText("Or follow what's big today")).toBeNull();
        expect(screen.queryByTestId('onboarding-follow-today-loading')).toBeNull();
    });

    it('a today chip follows its own words', async () => {
        mockState.today = ['NS rail strike'];
        await openFollow();
        await fireEvent.press(screen.getByTestId('onboarding-follow-today-0'));
        await waitFor(() => expect(mockFollow).toHaveBeenCalledWith({ label: 'NS rail strike', searchText: 'NS rail strike' }));
        await toTopics();
    });

    it('a tap on the filled blank in the topics edits it: the follow is undone and the pick is back', async () => {
        await openFollow();
        await fireEvent.changeText(field(), 'Formula 1');
        await fireEvent.press(await screen.findByTestId('onboarding-follow-pick-own'));
        await toTopics();
        expect(field().props.editable).not.toBe(false);

        await act(async () => {
            await fireEvent(field(), 'focus');
        });
        await waitFor(() => expect(mockUnfollow).toHaveBeenCalledWith('Formula 1'));
        expect(screen.queryByTestId('onboarding-topics')).toBeNull();
        expect(field().props.value).toBe('Formula 1');
    });

    it('Back in the topics unfollows and returns to the pick with the typed text kept', async () => {
        await openFollow();
        await fireEvent.changeText(field(), 'Formula 1');
        await fireEvent.press(await screen.findByTestId('onboarding-follow-pick-own'));
        await toTopics();

        await act(() => void registry.closeTop());
        await waitFor(() => expect(mockUnfollow).toHaveBeenCalledWith('Formula 1'));
        await screen.findByTestId('onboarding-follow-pick-own');
        expect(field().props.value).toBe('Formula 1');
        expect(screen.queryByTestId('onboarding-topics')).toBeNull();
    });

    it('a later visit shows the story’s topic read-only with Continue, and Back leaves it alone', async () => {
        await followOnboardingStory({ label: 'Dutch elections', searchText: 'Dutch general election' });
        await openFollow({ counts: { ...COUNTS, follows: 1 } });
        await toTopics();
        expect(screen.getByText('Dutch general election')).toBeTruthy();
        expect(action).toMatchObject({ enabled: true });
        expect(registry.closeTop()).toBe(false);
        expect(mockUnfollow).not.toHaveBeenCalled();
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

    it('a placeholder holds the place of the outlets while they load', async () => {
        // Held open, then answered: an open request would be shared with the next test's identical one.
        let answer: (data: unknown) => void = () => undefined;
        server.use(mockGql('GetNewsPublishers', () => new Promise((resolve) => (answer = resolve))));
        await mount(SourcesStep);
        expect(screen.getByTestId('onboarding-mastheads-loading')).toBeTruthy();
        await act(async () => {
            answer({ newsPublishers: { __typename: 'NewsPublishersResponse', newsPublishers: [], pageInfo: { __typename: 'CursorPageInfo', endCursor: null, hasNextPage: false, pageSize: 40 } } });
        });
        await waitFor(() => expect(screen.queryByTestId('onboarding-mastheads-loading')).toBeNull());
    });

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
