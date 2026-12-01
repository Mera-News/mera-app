// The follow ask page and the sources step at their seam. Follow: the model calls and the story writers
// are faked at the screen's seam (flow/deps), so this covers what the page decides (pick, thinking,
// topics, Back). Sources: the real search and row writers on the in-memory database, the server faked
// at GraphQL.
import React from 'react';
import { StyleSheet } from 'react-native';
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
import { resetPickSlots } from '@/lib/onboarding-data/slots';
import { settleWrites } from '@/test/integration/data/services/persona/support';

jest.mock('@/components/custom/MeraLogo', () => ({ __esModule: true, default: () => null }));
jest.mock('react-native/Libraries/Modal/Modal', () => {
    const { View } = jest.requireActual('react-native');
    return { __esModule: true, default: ({ visible, children }: { visible: boolean; children: unknown }) => (visible ? <View>{children}</View> : null) };
});

// The story writers are the real ones (the stored follows are read back), observed here.
const mockFollow = jest.fn();
const mockUnfollow = jest.fn();
const mockState = { completions: null as unknown };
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
const onDone = jest.fn();
const openFollow = (extra: { counts?: typeof COUNTS; nth?: 1 | 2 } = {}) =>
    render(
        <ContinueContext.Provider value={{ set: (a) => void (action = a) }}>
            <OnboardingBackContext.Provider value={registry}>
                <FollowStep userId="user-1" counts={extra.counts ?? COUNTS} news={NEWS} nth={extra.nth} onDone={onDone} />
            </OnboardingBackContext.Provider>
        </ContinueContext.Provider>,
    );
const field = () => screen.getByTestId('onboarding-follow-field-input');
const pressContinue = () => act(async () => action!.onPress());

jest.setTimeout(30000);
beforeAll(initI18nEn);
beforeEach(() => {
    resetPickSlots();
    action = null;
    mockFollow.mockClear();
    mockUnfollow.mockClear();
    mockState.completions = null;
    onDone.mockClear();
});

describe('follow ask page', () => {
    it('with the blank empty the cycling story examples sit under it and Continue is off; typing replaces them', async () => {
        await openFollow();
        expect(await screen.findByTestId('chat-sample')).toBeTruthy();
        expect(action).toMatchObject({ enabled: false });
        await fireEvent.changeText(field(), 'Formula 1');
        expect(screen.queryByTestId('chat-sample')).toBeNull();
    });

    it('the matches sit under the blank, no overlay: Mera’s rows first, the reader’s words last', async () => {
        mockState.completions = [
            { label: 'Formula 1', search: 'Formula 1 racing' },
            { label: 'Max Verstappen', search: 'Max Verstappen' },
        ];
        await openFollow();
        await fireEvent.changeText(field(), 'Formula 1');
        expect(await screen.findByText('Pick the one you mean.')).toBeTruthy();
        expect(screen.getByTestId('onboarding-follow-pick-0')).toBeTruthy();
        expect(screen.getByText('Formula 1 (as I wrote it)')).toBeTruthy();
        expect(StyleSheet.flatten(screen.getByTestId('onboarding-follow-pick').props.style)?.position).toBeUndefined();
    });

    it('a tap fills the blank, Mera’s mark shows, then its one topic with Continue; Continue follows', async () => {
        mockState.completions = [{ label: 'Formula 1', search: 'Formula 1 racing' }];
        await openFollow();
        await fireEvent.changeText(field(), 'F1 racing');
        await fireEvent.press(await screen.findByTestId('onboarding-follow-pick-0'));
        expect(field().props.value).toBe('Formula 1');
        expect(screen.getByTestId('onboarding-thinking')).toBeTruthy();
        expect(action).toMatchObject({ enabled: false });
        await screen.findByTestId('onboarding-topics', undefined, { timeout: 4000 });
        expect(screen.getByText('Mera will track these for you')).toBeTruthy();
        expect(screen.getByText('Formula 1 racing')).toBeTruthy();
        expect(action).toMatchObject({ enabled: true });
        expect(mockFollow).not.toHaveBeenCalled();

        await pressContinue();
        expect(mockFollow).toHaveBeenCalledWith({ label: 'Formula 1', searchText: 'Formula 1 racing' });
        expect(onDone).toHaveBeenCalled();
    });
    it('editing after the topics show turns Continue off and brings the matches back', async () => {
        await openFollow();
        await fireEvent.changeText(field(), 'NS rail strike');
        await fireEvent.press(await screen.findByTestId('onboarding-follow-pick-own'));
        await screen.findByTestId('onboarding-topics', undefined, { timeout: 4000 });
        expect(action).toMatchObject({ enabled: true });
        await fireEvent.changeText(field(), 'NS rail strikes');
        expect(action).toMatchObject({ enabled: false });
        expect(screen.queryByTestId('onboarding-topics')).toBeNull();
        expect(await screen.findByTestId('onboarding-follow-pick-own')).toBeTruthy();
    });
    it('a follow the app could not make says so and stays on the page', async () => {
        const error = jest.spyOn(toastManager, 'showError').mockImplementation(() => undefined);
        mockFollow.mockResolvedValueOnce('skipped');
        await openFollow();
        await fireEvent.changeText(field(), 'NS rail strike');
        await fireEvent.press(await screen.findByTestId('onboarding-follow-pick-own'));
        await screen.findByTestId('onboarding-topics', undefined, { timeout: 4000 });
        await pressContinue();
        expect(error).toHaveBeenCalledWith("Couldn't follow that. Try another.", '');
        expect(onDone).not.toHaveBeenCalled();
        error.mockRestore();
    });

    it('a later visit shows the saved story with Continue on, and Continue follows nothing new', async () => {
        await followOnboardingStory({ label: 'Dutch elections', searchText: 'Dutch general election' });
        mockFollow.mockClear();
        await openFollow({ counts: { ...COUNTS, follows: 1 } });
        await waitFor(() => expect(field().props.value).toBe('Dutch general election'));
        expect(action).toMatchObject({ enabled: true });
        await pressContinue();
        expect(mockFollow).not.toHaveBeenCalled();
        expect(onDone).toHaveBeenCalled();
    });

    it('a replaced pick keeps its page: follow 1 shows the new story, follow 2 keeps its own', async () => {
        const save = async (nth: 1 | 2, follows: number, words: string) => {
            const view = await openFollow({ counts: { ...COUNTS, follows }, nth });
            await fireEvent.changeText(field(), words);
            await fireEvent.press(await screen.findByTestId('onboarding-follow-pick-own'));
            await screen.findByTestId('onboarding-topics', undefined, { timeout: 4000 });
            await pressContinue();
            await view.unmount();
        };
        await save(1, 0, 'Dutch elections');
        await save(2, 1, 'Formula 1');
        // Back to follow 1, which now holds a different story.
        let view = await openFollow({ counts: { ...COUNTS, follows: 2 }, nth: 1 });
        await waitFor(() => expect(field().props.value).toBe('Dutch elections'));
        await fireEvent.changeText(field(), 'NS rail strike');
        await fireEvent.press(await screen.findByTestId('onboarding-follow-pick-own'));
        await screen.findByTestId('onboarding-topics', undefined, { timeout: 4000 });
        await pressContinue();
        await waitFor(() => expect(mockUnfollow).toHaveBeenCalledWith('Dutch elections'));
        await view.unmount();

        view = await openFollow({ counts: { ...COUNTS, follows: 2 }, nth: 1 });
        await waitFor(() => expect(field().props.value).toBe('NS rail strike'));
        await view.unmount();
        await openFollow({ counts: { ...COUNTS, follows: 2 }, nth: 2 });
        await waitFor(() => expect(field().props.value).toBe('Formula 1'));
    });

    it('editing a saved story replaces it on Continue; the old one goes only then', async () => {
        await followOnboardingStory({ label: 'Dutch elections', searchText: 'Dutch general election' });
        await openFollow({ counts: { ...COUNTS, follows: 1 } });
        await waitFor(() => expect(field().props.value).toBe('Dutch general election'));
        await fireEvent.changeText(field(), 'Formula 1');
        expect(action).toMatchObject({ enabled: false });
        await fireEvent.press(await screen.findByTestId('onboarding-follow-pick-own'));
        await screen.findByTestId('onboarding-topics', undefined, { timeout: 4000 });
        expect(mockUnfollow).not.toHaveBeenCalled();
        await pressContinue();
        await waitFor(() => expect(mockUnfollow).toHaveBeenCalledWith('Dutch general election'));
        expect(onDone).toHaveBeenCalled();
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
