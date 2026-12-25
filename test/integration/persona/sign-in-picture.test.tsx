// The sign-in page's picture (P238): one clock, opacity and the field's wipe on the UI thread.
import React from 'react';
import { AccessibilityInfo, StyleSheet } from 'react-native';
import * as Reanimated from 'react-native-reanimated';
import { act, render, screen } from '@testing-library/react-native';

import DisclaimerStage from '@/components/custom/auth/first-launch/DisclaimerStage';
import * as motionGate from '@/lib/motion-gate';
import { initI18nEn, useFakeClock } from '@/test/helpers';

jest.mock('@/components/custom/MeraLogo', () => ({ __esModule: true, default: () => null }));

beforeAll(() => initI18nEn());

const hidden = { includeHiddenElements: true } as const;

async function open() {
    await render(<DisclaimerStage canUsePhone onSignedIn={jest.fn()} />);
    await act(async () => {
        screen.getByTestId('sign-in-area', hidden).props.onLayout({ nativeEvent: { layout: { width: 402, height: 436, x: 0, y: 0 } } });
    });
}
const frames = () => screen.queryAllByTestId(/^sign-in-(logo|you|phone)-\d$/, hidden).length;

it('every moving style reads the clock itself', async () => {
    const spy = jest.spyOn(Reanimated, 'useAnimatedStyle');
    await open();
    expect(spy.mock.calls.length).toBeGreaterThan(5);
    const blind = spy.mock.calls.filter(([updater]) => !Object.values((updater as { __closure?: object }).__closure ?? {}).some((v) => typeof (v as { get?: unknown } | null)?.get === 'function'));
    expect(blind).toEqual([]);
    spy.mockRestore();
});

it('plays the stages, then keeps only the finished pictures', async () => {
    useFakeClock('2026-01-01T00:00:00Z');
    await open();
    expect(frames()).toBe(12);
    expect(screen.getByTestId('sign-in-picture', hidden).props.importantForAccessibility).toBe('no-hide-descendants');
    expect(screen.getByTestId('sign-in-picture', hidden).props.accessibilityElementsHidden).toBe(true);
    await act(async () => void (await jest.advanceTimersByTimeAsync(3500)));
    expect(frames()).toBe(0);
    expect(screen.getByTestId('sign-in-phone', hidden)).toBeTruthy();
    expect(screen.getByTestId('consent-accept')).toBeTruthy();
});

it.each(['reduce motion', 'screen reader'])('with %s the picture and the button are there at once', async (mode) => {
    const spy =
        mode === 'reduce motion'
            ? jest.spyOn(motionGate, 'useMotionAllowed').mockReturnValue(false)
            : jest.mocked(AccessibilityInfo.isScreenReaderEnabled).mockResolvedValueOnce(true);
    await open();
    expect(frames()).toBe(0);
    expect(screen.getByTestId('sign-in-phone', hidden)).toBeTruthy();
    expect(screen.getByTestId('consent-accept')).toBeTruthy();
    // A spy to restore, or a one-off answer already used up.
    if (mode === 'reduce motion') (spy as jest.SpyInstance).mockRestore();
});

it('a phone that cannot sign in keeps the picture and says why', async () => {
    await render(<DisclaimerStage canUsePhone={false} onSignedIn={jest.fn()} />);
    expect(screen.getByTestId('sign-in-area', hidden)).toBeTruthy();
    expect(screen.getByTestId('auth-begin-unsupported', hidden)).toBeTruthy();
});

it('evens out a two-line statement, and gives up if that needs a third line', async () => {
    await open();
    const statement = () => screen.getByText('Your profile stays on your phone', hidden);
    const lay = (...widths: number[]) =>
        act(async () => void statement().props.onTextLayout({ nativeEvent: { lines: widths.map((width) => ({ width })) } }));
    const maxWidth = () => StyleSheet.flatten(statement().props.style).maxWidth;
    await lay(318, 100);
    expect(maxWidth()).toBe(233);
    await lay(218, 200);
    expect(maxWidth()).toBe(233);
    await lay(200, 200, 40);
    expect(maxWidth()).toBeUndefined();
});
