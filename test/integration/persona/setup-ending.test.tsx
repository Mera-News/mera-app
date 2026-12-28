// Setup's last page: the still light with its check, six things to try (none of them a button) and Start reading.
import React from 'react';
import { Dimensions, StyleSheet } from 'react-native';
import * as Reanimated from 'react-native-reanimated';
import { act, fireEvent, render, screen, within } from '@testing-library/react-native';

import EndingStep from '@/components/custom/onboarding/steps/EndingStep';
import i18n from '@/lib/i18n';
import { initI18nEn, useFakeClock } from '@/test/helpers';
import * as motionGate from '@/lib/motion-gate';

const ITEMS = {
    save: 'savedSuggestions.saveAction',
    check: 'articleMenu.checkFacts',
    share: 'articleDetail.share',
    activity: 'nav.page.stats',
    export: 'savedExport.shareDialogTitle',
    history: 'manageData.exportHistoryTitle',
} as const;
const window = Dimensions.get('window');
const hidden = { includeHiddenElements: true };
const styleOf = (id: string) => StyleSheet.flatten(screen.getByTestId(id, hidden).props.style);

let motion: jest.SpyInstance;
beforeAll(() => initI18nEn());
beforeEach(() => {
    motion = jest.spyOn(motionGate, 'useMotionAllowed').mockReturnValue(false);
});
afterEach(() => {
    jest.restoreAllMocks();
    Dimensions.set({ window });
});

it('shows six items, none of them a button', async () => {
    await render(<EndingStep onStart={jest.fn()} />);
    expect(screen.getByRole('header').props.children).toBe("You're all set");
    expect(screen.getByText(i18n.t('onboarding.v2.ending.tryOnce'))).toBeTruthy();
    expect(screen.getAllByTestId(/^setup-ending-item-/)).toHaveLength(6);
    for (const [id, key] of Object.entries(ITEMS)) {
        const item = screen.getByTestId(`setup-ending-item-${id}`);
        expect(item.props.accessible).toBe(true);
        expect(within(item).getByText(i18n.t(key))).toBeTruthy();
    }
    expect(screen.getAllByRole('button')).toHaveLength(1);
});

it('keeps Start reading outside the scroll and usable while the page still arrives', async () => {
    motion.mockReturnValue(true);
    const onStart = jest.fn();
    await render(<EndingStep onStart={onStart} />);
    expect(within(screen.getByTestId('onboarding-ending')).queryByTestId('setup-ending-start')).toBeNull();
    await fireEvent.press(screen.getByTestId('setup-ending-start'));
    expect(onStart).toHaveBeenCalledTimes(1);
});

it.each([
    [874, 188.5, 326],
    [667, 136, 260],
])('in a window %i high puts the middle of the light at %f', async (height, middle, title) => {
    Dimensions.set({ window: { width: 402, height, scale: 3, fontScale: 1 } });
    await render(<EndingStep onStart={jest.fn()} />);
    for (const part of ['field', 'check']) expect(screen.getByTestId(`setup-light-still-${part}`, hidden).props.height).toBe(middle + 131);
    expect(styleOf('setup-ending-head').paddingTop).toBe(title);
});

// A small phone with large text or a long language: the labels must not end up under Start reading.
it('keeps the drawing while the page fits, then closes the space above, then stops growing the labels', async () => {
    Dimensions.set({ window: { width: 375, height: 667, scale: 2, fontScale: 1.4 } });
    await render(<EndingStep onStart={jest.fn()} />);
    const page = () => screen.getByTestId('onboarding-ending');
    const tall = (height: number) => fireEvent(page(), 'contentSizeChange', 375, height);
    const space = () => [styleOf('setup-ending-head').paddingTop, styleOf('setup-ending-try').marginTop];
    const grows = () => screen.getByText(i18n.t(ITEMS.export)).props.maxFontSizeMultiplier;
    await fireEvent(page(), 'layout', { nativeEvent: { layout: { height: 591 } } });

    await tall(580);
    expect([...space(), grows()]).toEqual([260, 61, 1.4]);
    await tall(656);
    expect([...space(), grows()]).toEqual([216, 16, 1.4]);
    await tall(610);
    expect([...space(), grows()]).toEqual([216, 16, 1]);
    // The other words keep their size.
    expect(screen.getByRole('header').props.maxFontSizeMultiplier).toBe(1.4);
});

it('with Reduce Motion is finished on the first frame, and every part reads the clock itself', async () => {
    const spy = jest.spyOn(Reanimated, 'useAnimatedStyle');
    const timing = jest.spyOn(Reanimated, 'withTiming');
    await render(<EndingStep onStart={jest.fn()} />);
    expect(timing).not.toHaveBeenCalled();
    expect(spy.mock.calls.length).toBeGreaterThanOrEqual(10);
    for (const [updater] of spy.mock.calls) {
        expect((updater as () => { opacity: number })().opacity).toBe(1);
        const read = Object.values((updater as { __closure?: object }).__closure ?? {});
        expect(read.some((v) => typeof (v as { get?: unknown })?.get === 'function')).toBe(true);
    }
});

it.each([
    [true, 'setup-ray', 3600],
    [false, 'setup-ray-still', 600],
])('lights Start reading once the page is there (motion %s)', async (moves, light, at) => {
    useFakeClock('2026-12-28T12:00:00Z');
    motion.mockReturnValue(moves);
    await render(<EndingStep onStart={jest.fn()} />);
    await fireEvent(screen.getByTestId('setup-ending-start').parent!, 'layout', { nativeEvent: { layout: { x: 0, y: 0, width: 362, height: 52 } } });
    await act(() => jest.advanceTimersByTimeAsync(at - 1));
    expect(screen.queryByTestId(light, hidden)).toBeNull();
    await act(() => jest.advanceTimersByTimeAsync(1));
    expect(screen.getByTestId(light, hidden)).toBeTruthy();
});
