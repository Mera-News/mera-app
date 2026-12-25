// Setup's last page: a tick, three things this reader can try, and one button the flow draws.
import React from 'react';
import { Dimensions, StyleSheet } from 'react-native';
import * as Reanimated from 'react-native-reanimated';
import { render, screen } from '@testing-library/react-native';

import { ContinueContext, type ContinueAction } from '@/components/custom/onboarding/flow/continue';
import EndingStep from '@/components/custom/onboarding/steps/EndingStep';
import { initI18nEn } from '@/test/helpers';
import * as motionGate from '@/lib/motion-gate';

const AI_ROWS = ['ask', 'follow', 'addFacts'];
const PLAIN_ROWS = ['search', 'save', 'browse'];
const window = Dimensions.get('window');

let action: ContinueAction | null = null;
const show = (withAi: boolean, onStart = jest.fn()) =>
    render(
        <ContinueContext.Provider value={{ set: (a) => void (action = a) }}>
            <EndingStep withAi={withAi} onStart={onStart} />
        </ContinueContext.Provider>,
    );
const row = (id: string) => screen.queryByTestId(`setup-ending-row-${id}`);
const styleOf = (id: string) => StyleSheet.flatten(screen.getByTestId(id, { includeHiddenElements: true }).props.style);

let motion: jest.SpyInstance;
beforeAll(() => initI18nEn());
beforeEach(() => {
    action = null;
    motion = jest.spyOn(motionGate, 'useMotionAllowed').mockReturnValue(false);
});
afterEach(() => {
    jest.restoreAllMocks();
    Dimensions.set({ window });
});

it.each([
    [true, AI_ROWS, PLAIN_ROWS],
    [false, PLAIN_ROWS, AI_ROWS],
])('with Mera AI %s shows its three rows and none of the other set', async (withAi, shown, absent) => {
    await show(withAi);
    expect(screen.getAllByTestId(/^setup-ending-row-/)).toHaveLength(3);
    for (const id of shown) expect(row(id)).toBeTruthy();
    for (const id of absent) expect(row(id)).toBeNull();
});

it('registers Start reading at once, while the picture still moves', async () => {
    motion.mockReturnValue(true);
    const onStart = jest.fn();
    await show(true, onStart);
    expect(action).toMatchObject({ enabled: true, label: 'Start reading' });
    action!.onPress();
    expect(onStart).toHaveBeenCalledTimes(1);
});

it('has plain rows, a header title and a picture no screen reader reads', async () => {
    await show(true);
    expect(screen.queryAllByRole('button')).toHaveLength(0);
    for (const id of AI_ROWS) expect(row(id)!.props.accessible).toBe(true);
    expect(screen.getByRole('header').props.children).toBe("You're all set");
    expect(screen.queryByTestId('setup-ending-tick')).toBeNull();
    expect(screen.getByTestId('setup-ending-tick', { includeHiddenElements: true })).toBeTruthy();
});

it('with Reduce Motion is finished on the first frame', async () => {
    const spy = jest.spyOn(Reanimated, 'useAnimatedStyle');
    const timing = jest.spyOn(Reanimated, 'withTiming');
    await show(true);
    expect(timing).not.toHaveBeenCalled();
    const cues = spy.mock.calls
        .map(([updater]) => (updater as () => { opacity?: number; transform: { translateX?: number; translateY?: number }[] })())
        .filter((style) => style.opacity !== undefined);
    // 12 layers of the tick, the title and three rows.
    expect(cues.length).toBeGreaterThanOrEqual(16);
    for (const style of cues) {
        expect(style.opacity).toBe(1);
        expect(Math.abs(style.transform[0].translateX!)).toBe(0);
        expect(Math.abs(style.transform[1].translateY!)).toBe(0);
    }
});

// Reanimated subscribes a style to the shared values in the worklet's own closure, not in a helper's.
it('every moving part reads the clock itself', async () => {
    const spy = jest.spyOn(Reanimated, 'useAnimatedStyle');
    await show(true);
    const blind = spy.mock.calls.filter(
        ([updater]) => !Object.values((updater as { __closure?: object }).__closure ?? {}).some((v) => typeof (v as { get?: unknown })?.get === 'function'),
    );
    expect(spy).toHaveBeenCalled();
    expect(blind).toEqual([]);
});

it.each([
    [874, 432, 174, 326, 432],
    [667, 366, 108, 260, 344],
])('in a window %i high draws the field %i high, the tick on its thinner middle', async (height, field, tick, title, head) => {
    Dimensions.set({ window: { width: 402, height, scale: 3, fontScale: 1 } });
    await show(true);
    expect(styleOf('setup-trial-field').height).toBe(field);
    expect(styleOf('setup-ending-tick').top).toBe(tick);
    expect(styleOf('setup-ending-head')).toMatchObject({ minHeight: head, paddingTop: title });
});
