// The run: what a follow page shows while its headlines are on the way, and how it hands over to them.
import React from 'react';
import { AccessibilityInfo, StyleSheet, Text } from 'react-native';
import { act, fireEvent, render, screen } from '@testing-library/react-native';

import type { OnboardingNewsGroup } from '@/components/custom/onboarding/flow/deps';
import NewsPage from '@/components/custom/onboarding/parts/NewsPage';
import NewsRun from '@/components/custom/onboarding/parts/NewsRun';
import { AppScheduler } from '@/lib/scheduler/AppScheduler';
import { useDisplayPrefsStore } from '@/lib/stores/display-prefs-store';
import { useForYouStore, type ForYouSuggestion } from '@/lib/stores/for-you-store';
import { useNetworkStore } from '@/lib/stores/network-store';
import { initI18nEn, useFakeClock } from '@/test/helpers';

const card = {
    kind: 'row' as const,
    key: 'r1',
    suggestion: {
        _id: 'r1', articleId: 'r1', relevance: 0.7, reason: '', title_en: 'Headline r1', title_original: null,
        language_code: 'en', country_code: 'NL', publication_name: 'NOS', image_url: null,
        firstPubDate: new Date().toISOString(), createdAt: new Date().toISOString(),
    } as unknown as ForYouSuggestion,
};
const group = (over: Partial<OnboardingNewsGroup> = {}): OnboardingNewsGroup => ({
    key: 'follow:s1', kind: 'follow', storyId: 's1', subject: 'x', status: 'loading', createdAt: 0, cards: [], ...over,
});
const ready = group({ status: 'ready', cards: [card] });
const ui = (g: OnboardingNewsGroup) => <NewsPage kind="follow" title="Alpha story" group={g} testID="p" />;
const tick = (ms: number) => act(async () => void jest.advanceTimersByTime(ms));
const hidden = { includeHiddenElements: true };

let say: jest.SpyInstance;
beforeAll(initI18nEn);
beforeEach(() => {
    useFakeClock(Date.now(), { advanceTimers: true });
    say = jest.spyOn(AccessibilityInfo, 'announceForAccessibility').mockImplementation(() => undefined);
});
afterEach(() => {
    useDisplayPrefsStore.setState({ liteMode: false });
    useNetworkStore.setState({ isConnected: true, serverReachable: true });
    useForYouStore.setState({ syncStatusMessage: null });
    jest.restoreAllMocks();
});
const said = () => say.mock.calls.map((c) => c[0]);

it('runs blank headlines, hidden from screen readers, then turns into the cards in place', async () => {
    const view = await render(ui(group()));
    expect(screen.getByTestId('news-run', hidden)).toBeTruthy();
    expect(screen.queryByTestId('news-run')).toBeNull();
    expect(screen.getByText('Fetching news')).toBeTruthy();
    expect(said()).toEqual(['Fetching news']);
    await view.rerender(ui(ready));
    // The same frame: cards are in, the run is still under them.
    expect(screen.getByTestId('onboarding-card-r1')).toBeTruthy();
    expect(screen.getByTestId('news-run', hidden)).toBeTruthy();
    expect(screen.queryByTestId('onboarding-news-loading')).toBeNull();
    await tick(400);
    expect(screen.queryByTestId('news-run', hidden)).toBeNull();
    expect(said()).toEqual(['Fetching news', 'Articles']);
});

it("a sheet still announces its own heading", async () => {
    const sheet = (g: OnboardingNewsGroup) => <NewsPage kind="follow" embedded group={g} testID="p" />;
    const view = await render(sheet(group()));
    await view.rerender(sheet(ready));
    expect(said()).toEqual(['Fetching news', 'A few headlines']);
});

it('cards already there: no run and nothing announced', async () => {
    await render(ui(ready));
    expect(screen.queryByTestId('news-run', hidden)).toBeNull();
    expect(said()).toEqual([]);
});

it('says "Still looking" once after 8 seconds, without announcing it', async () => {
    await render(ui(group()));
    await tick(7_900);
    expect(screen.queryByText('Still looking')).toBeNull();
    await tick(200);
    expect(screen.getByText('Still looking')).toBeTruthy();
    expect(screen.queryByText('Fetching news')).toBeNull();
    expect(said()).toEqual(['Fetching news']);
});

it('offline stops it with the offline line, and it carries on and asks again when the connection returns', async () => {
    const trigger = jest.spyOn(AppScheduler, 'trigger').mockImplementation(async () => undefined as never);
    await render(ui(group()));
    await act(async () => useNetworkStore.setState({ isConnected: false }));
    const offline = "You're offline. Showing saved news, and we'll keep trying.";
    expect(screen.getByText(offline)).toBeTruthy();
    expect(screen.queryByText('Fetching news')).toBeNull();
    expect(said()).toEqual(['Fetching news', offline]);
    await act(async () => useNetworkStore.setState({ isConnected: true }));
    expect(screen.getByText('Fetching news')).toBeTruthy();
    expect(trigger).toHaveBeenCalledWith('feed-sync', undefined, { bypassDebounce: true });
});

it('a failed sync shows the failure line', async () => {
    await render(ui(group()));
    await act(async () => useForYouStore.setState({ syncStatusMessage: { state: 'failed', headlineKey: '', isRecoverable: false, errorCode: 'unknown' } }));
    expect(screen.getByText("Can't reach the news")).toBeTruthy();
});

it('nothing found reads out the line a caller gives instead of the story one', async () => {
    const run = (nothing: React.ReactNode) => <NewsRun nothing={nothing} problem={null} nothingSpoken="Nothing here yet">{null}</NewsRun>;
    const view = await render(run(null));
    await view.rerender(run(<Text>x</Text>));
    expect(said()).toEqual(['Fetching news', 'Nothing here yet']);
});

it('nothing found: the run goes and Mera keeps watching', async () => {
    const view = await render(ui(group()));
    await view.rerender(ui(group({ status: 'empty' })));
    expect(screen.queryByTestId('news-run', hidden)).toBeNull();
    expect(screen.queryByTestId('onboarding-news-loading')).toBeNull();
    expect(screen.getByTestId('onboarding-news-watching')).toBeTruthy();
    expect(said()).toEqual(['Fetching news', 'Mera will keep watching this story for you.']);
});

it('reduced motion (Lite): the blank rows stand still and the cards fade in', async () => {
    useDisplayPrefsStore.setState({ liteMode: true });
    const view = await render(ui(group()));
    const still = screen.getByTestId('news-run', hidden);
    expect(still).toHaveStyle({ transform: [{ translateY: 0 }] });
    await view.rerender(ui(ready));
    expect(screen.getByTestId('news-cards').props.entering).toBeDefined();
    await tick(120);
    expect(screen.queryByTestId('news-run', hidden)).toBeNull();
});

it('fills the page to its bottom edge, with the loading line over the run and the cards on the same top edge', async () => {
    const view = await render(ui(group()));
    // Rows for the repeat plus a whole window: the bottom edge is never bare, on any phone or an iPad.
    expect(screen.getByTestId('news-run', hidden).children.length * 92).toBeGreaterThanOrEqual(8 * 92 + 1334);
    const line = screen.getByTestId('onboarding-news-loading');
    // Over the run, on its own ground, and clear of where Continue comes in.
    expect(line).toHaveStyle({ position: 'absolute' });
    expect(StyleSheet.flatten(screen.getByText('Fetching news').parent?.props.style).backgroundColor).toBeTruthy();
    expect(StyleSheet.flatten(line.props.style).bottom).toBeGreaterThanOrEqual(84);
    const area = screen.getByTestId('news-area');
    expect(area).toHaveStyle({ flex: 1, marginTop: 4 });
    await fireEvent(area, 'layout', { nativeEvent: { layout: { height: 600 } } });
    await view.rerender(ui(ready));
    await tick(400);
    // The gap under the heading is the area's, the same for the run and the list: nothing moves at the hand-over.
    expect(screen.getByTestId('news-area')).toHaveStyle({ flex: 1, marginTop: 4 });
    expect(StyleSheet.flatten(screen.getByTestId('onboarding-news-scroll').props.contentContainerStyle).paddingTop).toBeUndefined();
});
