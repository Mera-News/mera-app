// Setup's "lives here" pages: a real-looking page under a panel with one line and Continue. Real: the
// panel, the tab bar picture, the Stories page and its list on the in-memory database. Faked: today's
// hottest stories and the opened mark (observed).
import React from 'react';
import { I18nManager, StyleSheet } from 'react-native';
import { router } from 'expo-router';
import { fireEvent, render, screen, waitFor } from '@testing-library/react-native';
import { GestureHandlerRootView } from 'react-native-gesture-handler';

import RealPagePanel from '@/components/custom/onboarding/parts/RealPagePanel';
import StoriesPagePicture from '@/components/custom/onboarding/parts/StoriesPagePicture';
import { SHEET_MAX_SCALE } from '@/components/custom/onboarding/parts/BlankSentence';
import { trackStory } from '@/lib/database/services/tracked-story-service';
import { useAppLanguageStore } from '@/lib/stores/app-language-store';
import { initI18nEn } from '@/test/helpers';
import { quietLogger, settleWrites } from '@/test/integration/data/services/persona/support';

jest.mock('react-native/Libraries/Modal/Modal', () => ({ __esModule: true, default: () => null }));
jest.mock('@/components/custom/MeraLogo', () => ({ __esModule: true, default: () => null }));
jest.mock('react-native-reanimated', () => {
    const actual = jest.requireActual('react-native-reanimated/mock');
    return { ...actual, __esModule: true, default: actual.default ?? actual, useReducedMotion: () => false };
});
jest.mock('@/components/custom/onboarding/flow/hot-topics', () => ({
    useTrendingNow: () => ({ rows: ['ECB rate decision'], settled: true }),
    useTrendingThisYear: () => [],
}));
const mockOpened = jest.fn();
jest.mock('@/components/custom/tracked-stories/use-stories-unopened', () => ({ markStoriesOpened: () => mockOpened() }));
const mockOpenTrending = jest.fn();
jest.mock('@/components/custom/sheets/sheet-store', () => ({
    ...jest.requireActual('@/components/custom/sheets/sheet-store'),
    openFollowTrendingSheet: () => mockOpenTrending(),
}));
const hidden = { includeHiddenElements: true };
const onContinue = jest.fn();
const panel = (tab: 'world' | 'stories' = 'stories', line = 'Your followed stories live here') => (
    <RealPagePanel tab={tab} line={line} onContinue={onContinue} />
);
const style = (id: string) => StyleSheet.flatten(screen.getByTestId(id, hidden).props.style);
const tabsDrawn = () => screen.getAllByTestId(/^setup-tab-(?!arrow|bar)/, hidden).map((n) => (n.props.testID as string).slice('setup-tab-'.length));

beforeAll(initI18nEn);
beforeEach(() => {
    quietLogger();
    jest.clearAllMocks();
    useAppLanguageStore.setState({ appLanguage: 'en' });
});
afterEach(async () => {
    await settleWrites();
    jest.restoreAllMocks();
});

it('over the Stories page only Continue can be read or tapped', async () => {
    await trackStory({ articleId: 'a1', title: 'Port strike', originSurface: 'chat', topicText: 'Port strike in Rotterdam' });
    const push = jest.spyOn(router, 'push');
    await render(
        <GestureHandlerRootView>
            <StoriesPagePicture />
            {panel()}
        </GestureHandlerRootView>,
    );
    await waitFor(() => expect(screen.getByText('Port strike in Rotterdam', hidden)).toBeTruthy());
    expect(screen.queryByText('Port strike in Rotterdam')).toBeNull();
    expect(screen.getAllByRole('button').map((n) => n.props.testID)).toEqual(['onboarding-continue']);

    await fireEvent.press(screen.getByText('Port strike in Rotterdam', hidden));
    await fireEvent.press(screen.getByTestId(/^tracked-story-unfollow-/, hidden));
    await fireEvent.press(screen.getByTestId('stories-trending-0', hidden));
    expect(push).not.toHaveBeenCalled();
    expect(mockOpenTrending).not.toHaveBeenCalled();
    expect(mockOpened).not.toHaveBeenCalled();

    await fireEvent.press(screen.getByTestId('onboarding-continue'));
    expect(onContinue).toHaveBeenCalledTimes(1);
});

it.each([
    ['world', "You'll find your Explore here"],
    ['stories', 'Your followed stories live here'],
] as const)('says the line as a header and marks the %s tab', async (tab, line) => {
    await render(panel(tab, line));
    expect(screen.getByRole('header').props.children).toBe(line);
    for (const id of tabsDrawn()) {
        expect(screen.queryByTestId(`setup-tab-arrow-${id}`, hidden) !== null).toBe(id === tab);
    }
});

it('draws the one tab order, For you first', async () => {
    await render(panel());
    expect(tabsDrawn()).toEqual(['feed', 'stories', 'world', 'library', 'you']);
});

it('in Arabic both rows mirror, so the arrow stays over its tab', async () => {
    useAppLanguageStore.setState({ appLanguage: 'ar' });
    I18nManager.isRTL = false;
    await render(panel());
    expect(style('setup-tab-bar').flexDirection).toBe('row-reverse');
    expect(style('setup-tab-arrows').flexDirection).toBe('row-reverse');
    expect(screen.getByRole('header')).toHaveStyle({ textAlign: 'right' });
});

it('at the largest text the line wraps and Continue stays outside any scroller', async () => {
    await render(panel());
    const line = screen.getByRole('header');
    expect(line.props.maxFontSizeMultiplier).toBe(SHEET_MAX_SCALE);
    expect(line.props.numberOfLines).toBeUndefined();
    expect(screen.getByTestId('setup-real-page')).toHaveStyle({ justifyContent: 'flex-end' });
});
