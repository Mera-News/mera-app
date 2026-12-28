// Setup's last page: the still light with its check, six things to try (none of them a button) and Start reading.
import React from 'react';
import { Dimensions, StyleSheet } from 'react-native';
import * as Reanimated from 'react-native-reanimated';
import { fireEvent, render, screen, within } from '@testing-library/react-native';

import EndingStep from '@/components/custom/onboarding/steps/EndingStep';
import i18n from '@/lib/i18n';
import { initI18nEn } from '@/test/helpers';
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

it.each([true, false])('shows the same six items with Mera AI %s, none of them a button', async (withAi) => {
    await render(<EndingStep withAi={withAi} onStart={jest.fn()} />);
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
    await render(<EndingStep withAi onStart={onStart} />);
    expect(within(screen.getByTestId('onboarding-ending')).queryByTestId('setup-ending-start')).toBeNull();
    await fireEvent.press(screen.getByTestId('setup-ending-start'));
    expect(onStart).toHaveBeenCalledTimes(1);
});

it.each([
    [874, 188.5, 326],
    [667, 136, 260],
])('in a window %i high puts the middle of the light at %f', async (height, middle, title) => {
    Dimensions.set({ window: { width: 402, height, scale: 3, fontScale: 1 } });
    await render(<EndingStep withAi onStart={jest.fn()} />);
    for (const part of ['field', 'check']) expect(screen.getByTestId(`setup-light-still-${part}`, hidden).props.height).toBe(middle + 131);
    expect(styleOf('setup-ending-head').paddingTop).toBe(title);
});

it('with Reduce Motion is finished on the first frame, and every part reads the clock itself', async () => {
    const spy = jest.spyOn(Reanimated, 'useAnimatedStyle');
    const timing = jest.spyOn(Reanimated, 'withTiming');
    await render(<EndingStep withAi onStart={jest.fn()} />);
    expect(timing).not.toHaveBeenCalled();
    expect(spy.mock.calls.length).toBeGreaterThanOrEqual(10);
    for (const [updater] of spy.mock.calls) {
        expect((updater as () => { opacity: number })().opacity).toBe(1);
        const read = Object.values((updater as { __closure?: object }).__closure ?? {});
        expect(read.some((v) => typeof (v as { get?: unknown })?.get === 'function')).toBe(true);
    }
});
