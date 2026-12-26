// The setup story step at its seam: ask, the pick's card with its news, ask again. The real follow writers
// and cards on the in-memory database; the model faked at flow/deps, the news groups handed in as the flow does.
import React from 'react';
import { AccessibilityInfo, StyleSheet } from 'react-native';
import { GestureHandlerRootView } from 'react-native-gesture-handler';
import { act, fireEvent, render, screen, waitFor } from '@testing-library/react-native';
import { firstValueFrom } from 'rxjs';

import { createBackRegistry, OnboardingBackContext } from '@/components/custom/onboarding/flow/back';
import { ContinueContext, type ContinueAction } from '@/components/custom/onboarding/flow/continue';
import type { HotTopics } from '@/components/custom/onboarding/flow/hot-topics';
import StoriesStep from '@/components/custom/onboarding/steps/StoriesStep';
import { observeActive } from '@/lib/database/services/tracked-story-service';
import logger from '@/lib/logger';
import { useForYouStore } from '@/lib/stores/for-you-store';
import { useNetworkStore } from '@/lib/stores/network-store';
import { followOnboardingStory } from '@/lib/onboarding-data/answers';
import { toastManager } from '@/lib/toast-manager';
import { deleteTrackedStoryById } from '@/lib/tracking/track-actions';
import { initI18nEn } from '@/test/helpers';

jest.mock('@/components/custom/MeraLogo', () => ({ __esModule: true, default: () => null }));
const mockFollow = jest.fn();
jest.mock('@/components/custom/onboarding/flow/deps', () => {
    const actual = jest.requireActual('@/components/custom/onboarding/flow/deps');
    return {
        ...actual,
        followOnboardingStory: (s: { label: string; searchText: string }) => mockFollow(s) ?? actual.followOnboardingStory(s),
        useOnboardingSuggest: (_run: unknown, input: unknown) =>
            input ? { data: [], loading: false, skipped: false } : { data: null, loading: false, skipped: true },
    };
});
jest.mock('@/components/custom/onboarding/flow/use-keyboard-up', () => ({ useKeyboardHeight: () => 0 }));

const MARK = 'Zebra marker';
const HOT: HotTopics = { rows: ['Alpha story', 'Beta story', 'Gamma story', MARK].map((l) => ({ label: l, search: l })), loading: false, fromMera: true };

const stories = async () => [...(await firstValueFrom(observeActive()))].sort((a, b) => a.createdAt.getTime() - b.createdAt.getTime());
const idOf = async (words: string) => (await stories()).find((s) => s.topicText === words)!.id;
const group = (storyId: string, status: string, ids: string[] = []) => ({
    key: `follow:${storyId}`, kind: 'follow', storyId, status, createdAt: 0,
    cards: ids.map((id) => ({ kind: 'row', key: id, suggestion: { _id: id, articleId: id, title_en: `Headline ${id}`, relevance: 0.7, reason: '', language_code: 'en', publication_name: 'NOS', firstPubDate: new Date().toISOString(), createdAt: new Date().toISOString() } })),
});

let action: ContinueAction | null = null;
let registry = createBackRegistry();
const onDone = jest.fn();
const tree = (groups: unknown[] = []) => (
    <GestureHandlerRootView>
        <ContinueContext.Provider value={{ set: (a) => void (action = a) }}>
            <OnboardingBackContext.Provider value={registry}>
                <StoriesStep
                    userId="user-1"
                    counts={{ country: 'NL', follows: 0, facts: 0, sources: 0 }}
                    news={{ groups: groups as never, anyLoading: false, shownHeadlineTitles: () => [] }}
                    hotTopics={HOT}
                    onDone={onDone}
                />
            </OnboardingBackContext.Provider>
        </ContinueContext.Provider>
    </GestureHandlerRootView>
);
const open = async (groups?: unknown[]) => {
    const view = await render(tree(groups));
    await screen.findByTestId('onboarding-follow-field-input');
    return view;
};
const field = () => screen.getByTestId('onboarding-follow-field-input');
const question = (re: RegExp) => screen.queryByText(re, { includeHiddenElements: true });
const cards = () => screen.queryAllByTestId(/^tracked-story-unfollow-/);
// A folded card is its title alone, so this counts the full ones.
const full = () => screen.queryAllByText(/Followed since/, { includeHiddenElements: true });
const pick = async (label: string) => {
    await act(async () => void fireEvent.press(screen.queryByTestId('onboarding-follow-pick-own') ?? screen.getByText(label)));
    await waitFor(() => expect(screen.queryByTestId('onboarding-news-follow')).toBeTruthy());
    // Past the double-tap window, as a reader reading the news would be.
    await act(async () => { await new Promise((resolve) => setTimeout(resolve, 400)); });
};
const next = () => act(async () => action!.onPress());
const back = async () => {
    let caught = false;
    await act(async () => void (caught = registry.closeTop()));
    return caught;
};

jest.setTimeout(30000);
beforeAll(initI18nEn);
beforeEach(async () => {
    for (const s of await stories()) await deleteTrackedStoryById(s.id);
    action = null;
    registry = createBackRegistry();
    mockFollow.mockReset();
    onDone.mockClear();
});
afterEach(() => {
    useNetworkStore.setState({ isConnected: true, serverReachable: true });
    useForYouStore.setState({ syncStatusMessage: null });
});

const header = () => screen.getByRole('header');

it('a pick shows its name over its news and no card; Continue is there while it loads and brings the card', async () => {
    const view = await open();
    expect(action).toBeNull();
    await pick('Alpha story');
    expect(question(/I want to follow/)).toBeNull();
    expect(header()).toHaveTextContent('Alpha story');
    expect(StyleSheet.flatten(header().props.style)).toMatchObject({ fontSize: 30, lineHeight: 45, fontWeight: '600' });
    expect(cards()).toEqual([]);
    expect(screen.getByTestId('onboarding-news-loading')).toBeTruthy();
    expect(action).toMatchObject({ enabled: true });
    await view.rerender(tree([group(await idOf('Alpha story'), 'ready', ['a1'])]));
    expect(screen.getByTestId('onboarding-card-a1')).toBeTruthy();
    expect(screen.getByTestId('onboarding-news-more')).toHaveTextContent('More news for you after onboarding.');
    expect(screen.queryByText(/A few headlines|Amazing/)).toBeNull();
    await next();
    expect(screen.queryByTestId('onboarding-news-follow')).toBeNull();
    await waitFor(() => expect(cards()).toHaveLength(1));
    expect(question(/Follow another story/)).toBeTruthy();
});

it.each([
    ['found', 'ready', 'onboarding-card-a1', null],
    ['none found', 'empty', 'onboarding-news-watching', null],
    ['offline', 'offline', 'onboarding-news-loading', /You're offline/],
    ['failed sync', 'error', 'onboarding-news-loading', /Can't reach the news/],
])('news %s: its line shows, with Continue', async (_, status, testID, line) => {
    if (status === 'offline') useNetworkStore.setState({ isConnected: false });
    if (status === 'error')
        useForYouStore.setState({ syncStatusMessage: { state: 'failed', headlineKey: '', isRecoverable: false, errorCode: 'unknown' } });
    const view = await open();
    await pick('Alpha story');
    await view.rerender(tree([group(await idOf('Alpha story'), status, status === 'ready' ? ['a1'] : [])]));
    expect(await screen.findByTestId(testID)).toBeTruthy();
    if (line) expect(screen.getByText(line)).toBeTruthy();
    // Never a promise of headlines above none.
    expect(screen.queryByText(/A few headlines|Amazing/)).toBeNull();
    expect(header()).toHaveTextContent('Alpha story');
    expect(action).toMatchObject({ enabled: true });
});

it('a double tap on a suggestion does not press the Continue it brought in', async () => {
    await open();
    await act(async () => void fireEvent.press(screen.getByText('Alpha story')));
    await waitFor(() => expect(screen.queryByTestId('onboarding-news-follow')).toBeTruthy());
    await next();
    expect(screen.getByTestId('onboarding-news-follow')).toBeTruthy();
    expect(header().props.numberOfLines).toBe(3);
    await act(async () => { await new Promise((resolve) => setTimeout(resolve, 400)); });
    await next();
    expect(screen.queryByTestId('onboarding-news-follow')).toBeNull();
});

const second = async (label: string) => {
    await act(async () => void fireEvent.press(screen.queryByTestId('onboarding-follow-pick-own') ?? screen.getByText(label)));
    await waitFor(() => expect(cards()).toHaveLength(2));
    await act(async () => { await new Promise((resolve) => setTimeout(resolve, 400)); });
};

it('the second pick opens no news page: its card joins the first and the question goes', async () => {
    const announce = jest.spyOn(AccessibilityInfo, 'announceForAccessibility');
    await open();
    await pick('Alpha story');
    await next();
    await second('Beta story');
    expect(screen.queryByTestId('onboarding-news-follow')).toBeNull();
    await waitFor(() => expect(screen.queryByTestId('onboarding-follow-field-input')).toBeNull());
    expect(screen.getAllByText(/Followed since/, { includeHiddenElements: true })).toHaveLength(2);
    // No news is waited for: Continue is there at once.
    expect(action).toMatchObject({ enabled: true });
    expect(announce).toHaveBeenCalledWith('Following Beta story');
    announce.mockRestore();
});

it('Back after the second pick undoes it and brings the question back with the words', async () => {
    await followOnboardingStory({ label: 'Alpha story', searchText: 'Alpha story' });
    await open();
    await fireEvent.changeText(field(), 'Chess club');
    await second('Chess club');
    expect(await back()).toBe(true);
    await waitFor(() => expect(field().props.value).toBe('Chess club'));
    await waitFor(() => expect(cards()).toHaveLength(1));
    expect((await stories()).map((s) => s.topicText)).toEqual(['Alpha story']);
});

const fieldGone = () => screen.queryByTestId('onboarding-follow-field-input') === null;

it('two is the most: the question goes with the second story and comes back after "−"', async () => {
    await open();
    await pick('Alpha story');
    await next();
    expect(question(/Follow another story/)).toBeTruthy();
    expect(action).toMatchObject({ enabled: true });
    await second('Beta story');
    expect(full()).toHaveLength(2);
    expect(fieldGone()).toBe(true);
    expect(question(/Follow another story|I want to follow/)).toBeNull();
    expect(screen.queryByText('Gamma story')).toBeNull();
    const id = await idOf('Beta story');
    await act(async () => void fireEvent.press(screen.getByTestId(`tracked-story-unfollow-${id}`)));
    await waitFor(() => expect(question(/Follow another story/)).toBeTruthy());
    expect(screen.getByText('Gamma story')).toBeTruthy();
    await next();
    expect(onDone).toHaveBeenCalled();
});

it('two picks in one breath do not make a third story', async () => {
    await followOnboardingStory({ label: 'Alpha story', searchText: 'Alpha story' });
    await open();
    await waitFor(() => expect(cards()).toHaveLength(1));
    await act(async () => {
        void fireEvent.press(screen.getByText('Beta story'));
        void fireEvent.press(screen.getByText('Gamma story'));
    });
    await waitFor(() => expect(cards()).toHaveLength(2));
    expect(await stories()).toHaveLength(2);
});

it('three stories already followed: cards and Continue, no question, none removed', async () => {
    for (const l of ['Alpha story', 'Beta story', 'Gamma story']) await followOnboardingStory({ label: l, searchText: l });
    await render(tree());
    await waitFor(() => expect(cards()).toHaveLength(3));
    expect(fieldGone()).toBe(true);
    expect(full()).toHaveLength(1);
    expect(action).toMatchObject({ enabled: true });
    expect(await stories()).toHaveLength(3);
});

it('a typed list takes Continue away, and Back closes it first', async () => {
    await followOnboardingStory({ label: 'Alpha story', searchText: 'Alpha story' });
    await open();
    await waitFor(() => expect(action).toBeTruthy());
    await fireEvent.changeText(field(), 'Chess club');
    expect(screen.getByTestId('onboarding-follow-pick-own')).toBeTruthy();
    expect(action).toBeNull();
    expect(await back()).toBe(true);
    expect(field().props.value).toBe('');
    expect(await back()).toBe(false);
});

it('Back in the news undoes the first pick and keeps the words', async () => {
    await open();
    await fireEvent.changeText(field(), 'Chess club');
    await pick('Chess club');
    await next();
    expect(await back()).toBe(true);
    expect(screen.getByTestId('onboarding-news-follow')).toBeTruthy();
    expect(await back()).toBe(true);
    expect(field().props.value).toBe('Chess club');
    await waitFor(async () => expect(await stories()).toEqual([]));
});

it('Back from a pick that was already followed leaves it followed', async () => {
    await followOnboardingStory({ label: 'Alpha story', searchText: 'Alpha story' });
    await open();
    await fireEvent.changeText(field(), 'Alpha story');
    await act(async () => void fireEvent.press(screen.getByTestId('onboarding-follow-pick-own')));
    await back();
    expect((await stories()).map((s) => s.topicText)).toEqual(['Alpha story']);
});

it('the minus unfollows at once, down to the first question; a relaunch opens on the cards', async () => {
    await followOnboardingStory({ label: 'Alpha story', searchText: 'Alpha story' });
    await open();
    await waitFor(() => expect(cards()).toHaveLength(1));
    expect(question(/Follow another story/)).toBeTruthy();
    await second('Beta story');
    const press = async (i: number) => {
        const id = (await stories())[i].id;
        await act(async () => void fireEvent.press(screen.getByTestId(`tracked-story-unfollow-${id}`)));
    };
    await press(1);
    await waitFor(() => expect(cards()).toHaveLength(1));
    await press(0);
    await waitFor(() => expect(question(/I want to follow/)).toBeTruthy());
    expect(await stories()).toEqual([]);
    expect(action).toBeNull();
});

it.each([0, 1])('a follow that is not saved says so and keeps the rows and the words, with %i card(s) on the page', async (held) => {
    const error = jest.spyOn(toastManager, 'showError').mockImplementation(() => undefined);
    if (held) await followOnboardingStory({ label: 'Alpha story', searchText: 'Alpha story' });
    mockFollow.mockResolvedValue('skipped');
    await open();
    await waitFor(() => expect(cards()).toHaveLength(held));
    await fireEvent.changeText(field(), 'Chess club');
    await act(async () => void fireEvent.press(screen.getByTestId('onboarding-follow-pick-own')));
    await waitFor(() => expect(error).toHaveBeenCalledWith("Couldn't follow that. Try another.", ''));
    expect(field().props.value).toBe('Chess club');
    expect(screen.getByTestId('onboarding-follow-pick-own')).toBeTruthy();
    error.mockRestore();
});

it('no story text reaches a log, a breadcrumb or a testID', async () => {
    const target = logger as unknown as Record<string, (...args: unknown[]) => void>;
    const spies = Object.keys(target).filter((k) => typeof target[k] === 'function').map((k) => jest.spyOn(target, k));
    await open();
    await pick(MARK);
    await next();
    await waitFor(() => expect(cards()).toHaveLength(1));
    await back();
    await back();
    expect(spies.flatMap((s) => s.mock.calls).map(String).join()).not.toContain(MARK);
    expect(screen.queryAllByTestId(/Zebra/i)).toEqual([]);
    spies.forEach((s) => s.mockRestore());
});
