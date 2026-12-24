// The follow ask page and the sources step at their seam. Follow: the model calls and the story writers
// are faked at the screen's seam (flow/deps), so this covers what the page decides (pick,
// topics, Back). Sources: the real search and row writers on the in-memory database, the server faked
// at GraphQL.
import React from 'react';
import { Keyboard, StyleSheet } from 'react-native';
import { GestureHandlerRootView } from 'react-native-gesture-handler';
import { act, fireEvent, render, screen, waitFor } from '@testing-library/react-native';

import { createBackRegistry, OnboardingBackContext } from '@/components/custom/onboarding/flow/back';
import { ContinueContext, type ContinueAction } from '@/components/custom/onboarding/flow/continue';
import FollowStep from '@/components/custom/onboarding/steps/FollowStep';
import type { HotTopics } from '@/components/custom/onboarding/flow/hot-topics';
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
const mockState = { completions: null as unknown, loading: false };
jest.mock('@/components/custom/onboarding/flow/deps', () => {
    const actual = jest.requireActual('@/components/custom/onboarding/flow/deps');
    return {
        ...actual,
        followOnboardingStory: (s: { label: string; searchText: string }) => mockFollow(s) ?? actual.followOnboardingStory(s),
        unfollowOnboardingStory: (search: string) => {
            mockUnfollow(search);
            return actual.unfollowOnboardingStory(search);
        },
        useOnboardingSuggest: (_run: unknown, input: unknown) =>
            input
                ? { data: mockState.completions, loading: mockState.loading, skipped: false }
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
type FollowExtra = { counts?: typeof COUNTS; nth?: 1 | 2; hotTopics?: HotTopics; newsSettled?: boolean };
const mockKeyboard = { height: 0 };
jest.mock('@/components/custom/onboarding/flow/use-keyboard-up', () => ({ useKeyboardHeight: () => mockKeyboard.height }));
const followTree = (extra: FollowExtra = {}) => (
    <ContinueContext.Provider value={{ set: (a) => void (action = a) }}>
        <OnboardingBackContext.Provider value={registry}>
            <FollowStep
                userId="user-1"
                counts={extra.counts ?? COUNTS}
                news={NEWS}
                nth={extra.nth}
                onDone={onDone}
                hotTopics={extra.hotTopics}
                newsSettled={extra.newsSettled}
            />
        </OnboardingBackContext.Provider>
    </ContinueContext.Provider>
);
const openFollow = (extra: FollowExtra = {}) => render(followTree(extra));
const same = (...labels: string[]) => labels.map((label) => ({ label, search: label }));
const HOT: HotTopics = { rows: [...same('Dutch cabinet crisis'), { label: 'NS-staking', search: 'NS rail strike' }, ...same('Ajax title race')], loading: false, fromMera: true };
const hotLabels = () => screen.queryAllByTestId(/^onboarding-follow-hot-\d+$/).map((n) => n.props.accessibilityLabel);
const pickLabels = () => screen.getAllByTestId(/^onboarding-follow-pick-(own|\d+)$/).map((n) => [n.props.testID, n.props.accessibilityLabel]);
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
    mockState.loading = false;
    mockKeyboard.height = 0;
    onDone.mockClear();
});

describe('follow ask page', () => {
    it('with the blank empty today\'s hot stories sit under it as rows and there is no Continue; typing replaces them', async () => {
        await openFollow({ hotTopics: HOT });
        expect(hotLabels()).toEqual(['Dutch cabinet crisis, Suggested by Mera', 'NS-staking, Suggested by Mera', 'Ajax title race, Suggested by Mera']);
        expect(screen.queryByTestId('chat-sample')).toBeNull();
        // Not a greyed Continue: none at all.
        expect(action).toBeNull();
        await fireEvent.changeText(field(), 'Formula 1');
        expect(screen.queryByTestId('onboarding-follow-hot')).toBeNull();
    });

    it('the vetted examples are not read out as Mera\'s suggestions', async () => {
        await openFollow({ hotTopics: { rows: same('Taylor Swift', 'Arsenal Season'), loading: false, fromMera: false } });
        expect(hotLabels()).toEqual(['Taylor Swift', 'Arsenal Season']);
    });

    it('a skeleton holds the hot rows while Mera is asked, and tells screen readers', async () => {
        await openFollow({ hotTopics: { rows: null, loading: true, fromMera: false } });
        const skeleton = screen.getByTestId('onboarding-follow-hot-loading');
        expect(skeleton.props.accessible).toBe(true);
        expect(skeleton.props.accessibilityLabel).toBeTruthy();
        expect(hotLabels()).toEqual([]);
    });

    it('a hot row tap fills the blank and follows that story', async () => {
        await openFollow({ hotTopics: HOT });
        await fireEvent.press(screen.getByTestId('onboarding-follow-hot-1'));
        expect(field().props.value).toBe('NS-staking');
        expect(screen.queryByTestId('onboarding-follow-hot')).toBeNull();
        // Followed by its English name, the one Mera's news was searched with.
        await waitFor(() => expect(mockFollow).toHaveBeenCalledWith({ label: 'NS-staking', searchText: 'NS rail strike' }));
        await waitFor(() => expect(action).toMatchObject({ enabled: true }));
        await pressContinue();
        expect(onDone).toHaveBeenCalled();
    });

    it('the second follow page offers no hot story the reader already follows (case and spacing ignored)', async () => {
        await followOnboardingStory({ label: 'NS rail strike', searchText: 'NS rail strike' });
        mockFollow.mockClear();
        await openFollow({ counts: { ...COUNTS, follows: 1 }, nth: 2, hotTopics: { rows: same('Dutch cabinet crisis', 'ns  Rail strike', 'Ajax title race'), loading: false, fromMera: true } });
        expect(hotLabels()).toEqual(['Dutch cabinet crisis, Suggested by Mera', 'Ajax title race, Suggested by Mera']);
        // The second follow's title asks for one more (owner).
        expect(screen.getByText(/^Let's add one more\. I want to follow/, { includeHiddenElements: true })).toBeTruthy();
    });

    it("offers no story already followed by its search, whatever its name in the reader's language", async () => {
        await followOnboardingStory({ label: 'NS-staking van december', searchText: 'NS rail strike' });
        mockFollow.mockClear();
        await openFollow({ counts: { ...COUNTS, follows: 1 }, nth: 2, hotTopics: HOT });
        expect(hotLabels()).toEqual(['Dutch cabinet crisis, Suggested by Mera', 'Ajax title race, Suggested by Mera']);
    });

    it('a second follow page after a skipped first one asks plainly, with no "one more"', async () => {
        await openFollow({ counts: { ...COUNTS, follows: 0 }, nth: 2, hotTopics: HOT });
        expect(screen.queryByText(/Let's add one more/, { includeHiddenElements: true })).toBeNull();
        expect(screen.getByText(/^I want to follow/, { includeHiddenElements: true })).toBeTruthy();
    });

    it('the empty blank shows no big hint; its words are still its spoken name', async () => {
        await openFollow();
        expect(field().props.placeholder).toBeUndefined();
        expect(field().props.accessibilityLabel).toContain('A story to follow');
    });

    it('the matches sit under the blank, no overlay: the reader\'s words first, then Mera\'s rows shortest first', async () => {
        mockState.completions = [
            { label: 'Formula 1', search: 'Formula 1', own: true },
            { label: 'Formula 1 racing', search: 'Formula 1 racing' },
            { label: 'Max Verstappen', search: 'Max Verstappen' },
        ];
        await openFollow();
        await fireEvent.changeText(field(), 'Formula 1');
        expect(await screen.findByText('Pick the one you mean.')).toBeTruthy();
        // The reader's own words lead, as typed, not "(as I wrote it)".
        expect(pickLabels()).toEqual([
            ['onboarding-follow-pick-own', 'Formula 1'],
            ['onboarding-follow-pick-0', 'Max Verstappen, Suggested by Mera'],
            ['onboarding-follow-pick-1', 'Formula 1 racing, Suggested by Mera'],
        ]);
        expect(screen.queryByText(/as I wrote it/)).toBeNull();
        expect(StyleSheet.flatten(screen.getByTestId('onboarding-follow-pick').props.style)?.position).toBeUndefined();
    });

    it('while Mera writes only the skeleton shows: the reader\'s own row waits for the answer', async () => {
        mockState.loading = true;
        await openFollow();
        await fireEvent.changeText(field(), 'bad bunny');
        expect(screen.getByTestId('onboarding-follow-pick-loading')).toBeTruthy();
        expect(screen.queryByTestId('onboarding-follow-pick-own')).toBeNull();
    });

    it('two characters show no pick list', async () => {
        await openFollow({ hotTopics: HOT });
        await fireEvent.changeText(field(), 'ba');
        expect(screen.queryByTestId('onboarding-follow-pick')).toBeNull();
        expect(screen.queryByTestId('onboarding-follow-hot')).toBeNull();
    });

    it('with no answer from Mera the reader\'s own words are the one row', async () => {
        await openFollow();
        await fireEvent.changeText(field(), 'bad bunny');
        expect(pickLabels()).toEqual([['onboarding-follow-pick-own', 'bad bunny']]);
        expect(screen.queryByTestId('onboarding-follow-pick-loading')).toBeNull();
    });

    it('one match is nothing to pick: no line, no row while typing, and the keyboard tick follows it', async () => {
        mockKeyboard.height = 300;
        await openFollow();
        await fireEvent.changeText(field(), 'bad bunny');
        expect(screen.queryByTestId('onboarding-follow-pick')).toBeNull();
        expect(screen.queryByText('Pick the one you mean.')).toBeNull();
        await fireEvent(field(), 'submitEditing');
        await waitFor(() => expect(mockFollow).toHaveBeenCalledWith({ label: 'bad bunny', searchText: 'bad bunny' }));
    });

    it('a keyboard closed without the tick shows the one match, with no line, so it can still be tapped', async () => {
        // Android's system Back closes the keyboard and leaves the field focused.
        await openFollow();
        await fireEvent(field(), 'focus');
        await fireEvent.changeText(field(), 'bad bunny');
        expect(screen.getByTestId('onboarding-follow-pick-own')).toBeTruthy();
        expect(screen.queryByText('Pick the one you mean.')).toBeNull();
        expect(mockFollow).not.toHaveBeenCalled();
    });

    it('the tick before Mera has answered follows nothing when two or more matches come', async () => {
        mockState.loading = true;
        const view = await openFollow();
        await fireEvent.changeText(field(), 'Formula 1');
        await fireEvent(field(), 'submitEditing');
        mockState.loading = false;
        mockState.completions = [{ label: 'Formula 1 racing', search: 'Formula 1 racing' }];
        await view.rerender(followTree());
        expect(await screen.findByText('Pick the one you mean.')).toBeTruthy();
        expect(mockFollow).not.toHaveBeenCalled();
    });

    it('a Mera row with the same words as typed (case and spacing ignored) replaces the reader\'s own row', async () => {
        mockState.completions = [
            { label: 'Elections NL', search: 'Elections NL' },
            { label: 'Dutch  Elections', search: 'Dutch general election' },
            { label: 'Dutch election polls', search: 'Dutch election polls' },
        ];
        await openFollow();
        await fireEvent.changeText(field(), 'dutch elections');
        expect(await screen.findByTestId('onboarding-follow-pick-0')).toBeTruthy();
        expect(screen.queryByTestId('onboarding-follow-pick-own')).toBeNull();
        // In the own row's place, on top, so the row under the reader's finger keeps its words.
        expect(pickLabels().map(([, label]) => label)).toEqual([
            'Dutch  Elections, Suggested by Mera',
            'Elections NL, Suggested by Mera',
            'Dutch election polls, Suggested by Mera',
        ]);
    });

    it('with a pick saved, Continue stays away until the pick\'s news is on screen', async () => {
        const view = await openFollow({ newsSettled: false });
        await fireEvent.changeText(field(), 'NS rail strike');
        await fireEvent.press(await screen.findByTestId('onboarding-follow-pick-own'));
        await waitFor(() => expect(mockFollow).toHaveBeenCalled());
        await act(async () => undefined);
        expect(action).toBeNull();
        await view.rerender(followTree({ newsSettled: true }));
        await waitFor(() => expect(action).toMatchObject({ enabled: true }));
    });

    it('a tap fills the blank and turns Continue on, with no topics line or chip; Continue follows', async () => {
        mockState.completions = [{ label: 'Formula 1', search: 'Formula 1 racing' }];
        await openFollow();
        await fireEvent.changeText(field(), 'F1 racing');
        await fireEvent.press(await screen.findByTestId('onboarding-follow-pick-0'));
        expect(field().props.value).toBe('Formula 1');
        expect(screen.queryByText('Mera will track these for you')).toBeNull();
        expect(screen.queryByTestId('chat-topics-card')).toBeNull();
        // The pick saves at once so the inline news can show; Continue waits for it.
        await waitFor(() => expect(mockFollow).toHaveBeenCalledWith({ label: 'Formula 1', searchText: 'Formula 1 racing' }));
        await waitFor(() => expect(action).toMatchObject({ enabled: true }));

        await pressContinue();
        expect(onDone).toHaveBeenCalled();
    });
    it('editing after a pick takes Continue away and brings the matches back', async () => {
        await openFollow();
        await fireEvent.changeText(field(), 'NS rail strike');
        await fireEvent.press(await screen.findByTestId('onboarding-follow-pick-own'));
        expect(action).toMatchObject({ enabled: true });
        await fireEvent.changeText(field(), 'NS rail strikes');
        expect(action).toBeNull();
        expect(await screen.findByTestId('onboarding-follow-pick-own')).toBeTruthy();
    });
    it('a follow the app could not make says so and stays on the page', async () => {
        const error = jest.spyOn(toastManager, 'showError').mockImplementation(() => undefined);
        mockFollow.mockResolvedValueOnce('skipped');
        await openFollow();
        await fireEvent.changeText(field(), 'NS rail strike');
        await fireEvent.press(await screen.findByTestId('onboarding-follow-pick-own'));
        // The pick saves at once and fails, reverting to the blank.
        await waitFor(() => expect(error).toHaveBeenCalledWith("Couldn't follow that. Try another.", ''));
        expect(onDone).not.toHaveBeenCalled();
        await waitFor(() => expect(action).toBeNull());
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
            await waitFor(() => expect(action).toMatchObject({ enabled: true }));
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
        await waitFor(() => expect(action).toMatchObject({ enabled: true }));
        await pressContinue();
        await waitFor(() => expect(mockUnfollow).toHaveBeenCalledWith('Dutch elections'));
        await view.unmount();

        view = await openFollow({ counts: { ...COUNTS, follows: 2 }, nth: 1 });
        await waitFor(() => expect(field().props.value).toBe('NS rail strike'));
        await view.unmount();
        await openFollow({ counts: { ...COUNTS, follows: 2 }, nth: 2 });
        await waitFor(() => expect(field().props.value).toBe('Formula 1'));
    });

    it('editing a saved story replaces it on pick; the old one goes then', async () => {
        await followOnboardingStory({ label: 'Dutch elections', searchText: 'Dutch general election' });
        await openFollow({ counts: { ...COUNTS, follows: 1 } });
        await waitFor(() => expect(field().props.value).toBe('Dutch general election'));
        await fireEvent.changeText(field(), 'Formula 1');
        expect(action).toBeNull();
        await fireEvent.press(await screen.findByTestId('onboarding-follow-pick-own'));
        // The pick saves at once, replacing the old story.
        await waitFor(() => expect(mockUnfollow).toHaveBeenCalledWith('Dutch general election'));
        await waitFor(() => expect(action).toMatchObject({ enabled: true }));
        await pressContinue();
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

    it('Back closes the search and shows the outlets again with the words kept; typing reopens it', async () => {
        await render(
            <GestureHandlerRootView>
                <OnboardingBackContext.Provider value={registry}>
                    <SourcesStep userId="user-1" counts={COUNTS} news={NEWS} onDone={jest.fn()} />
                </OnboardingBackContext.Provider>
            </GestureHandlerRootView>,
        );
        await act(async () => {
            fireEvent.changeText(screen.getByTestId('onboarding-sources-field-input'), 'spiegel');
        });
        await screen.findByTestId('sources-hit-pub-1', undefined, { timeout: 4000 });
        let closed = false;
        await act(async () => void (closed = registry.closeTop()));
        expect(closed).toBe(true);
        expect(screen.queryByTestId('sources-hit-pub-1')).toBeNull();
        expect(screen.getByTestId('onboarding-sources-field-input').props.value).toBe('spiegel');
        // Nothing left to close: the next Back leaves the step.
        expect(registry.closeTop()).toBe(false);
        await act(async () => {
            fireEvent.changeText(screen.getByTestId('onboarding-sources-field-input'), 'spiegel ');
        });
        await screen.findByTestId('sources-hit-pub-1', undefined, { timeout: 4000 });
    });

    it('the keyboard alone gives Back nothing to close: the first tap leaves the step', async () => {
        jest.spyOn(Keyboard, 'isVisible').mockReturnValue(true);
        jest.spyOn(Keyboard, 'metrics').mockReturnValue({ screenX: 0, screenY: 538, width: 402, height: 336 });
        await render(
            <GestureHandlerRootView>
                <OnboardingBackContext.Provider value={registry}>
                    <SourcesStep userId="user-1" counts={COUNTS} news={NEWS} onDone={jest.fn()} />
                </OnboardingBackContext.Provider>
            </GestureHandlerRootView>,
        );
        expect(registry.closeTop()).toBe(false);
        jest.mocked(Keyboard.isVisible).mockRestore();
        jest.mocked(Keyboard.metrics).mockRestore();
    });

    it('a typed search shows masthead rows, and tapping one picks the publication (no chip)', async () => {
        await mount(SourcesStep);
        // Search closed: the line says search reaches every publication; open, it says what to do on a miss.
        expect(screen.getByText(/Type a name to search every publication/)).toBeTruthy();

        // No big hint; the field still has its spoken name.
        const blank = screen.getByTestId('onboarding-sources-field-input');
        expect(blank.props.placeholder).toBeUndefined();
        expect(blank.props.accessibilityLabel).toContain('A publication you read');
        await act(async () => {
            fireEvent.changeText(screen.getByTestId('onboarding-sources-field-input'), 'spiegel');
        });
        const row = await screen.findByTestId('sources-hit-pub-1', undefined, { timeout: 4000 });
        expect(screen.getByText(/Can't find a publication you read/)).toBeTruthy();
        await act(async () => {
            await fireEvent.press(row);
        });
        await settleWrites();
        await waitFor(async () => expect(await getPreferenceKind('Der Spiegel')).toBe('boost'));
        expect(screen.queryByLabelText('Remove Der Spiegel')).toBeNull();
    });
});
