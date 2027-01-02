// The ray round the button that goes on: its path, when it settles, what stays still, which way it runs, and
// when setup's card starts it.
import { act, fireEvent, render, screen } from '@testing-library/react-native';
import React from 'react';
import { StyleSheet, View } from 'react-native';

let mockAdded = 1;
let mockKeyboard = 0;
let mockMotion = true;
jest.mock('@/components/custom/setup/use-setup-added', () => ({ useSetupAdded: () => mockAdded }));
jest.mock('@/components/custom/onboarding/flow/use-keyboard-up', () => ({ useKeyboardHeight: () => mockKeyboard }));
jest.mock('@/lib/motion-gate', () => ({ ...jest.requireActual('@/lib/motion-gate'), useMotionAllowed: () => mockMotion }));

import SetupCard from '@/components/custom/setup/SetupCard';
import SetupRay, { edgePoint, LAP_MS, LAPS } from '@/components/custom/setup/SetupRay';
import { clearAppSheet, openFollowSheet } from '@/components/custom/sheets/sheet-store';
import { beginSetup, endSetup, reportSetupHole, setSetupAsked, setSetupBubble, setSetupStep, type SetupStep } from '@/lib/setup/setup-store';
import { useAppLanguageStore } from '@/lib/stores/app-language-store';
import { initI18nEn, useFakeClock } from '@/test/helpers';

const hidden = { includeHiddenElements: true } as const;
const ray = () => screen.queryByTestId('setup-ray', hidden);
const still = () => screen.queryByTestId('setup-ray-still', hidden);
const wait = (ms: number) => act(() => jest.advanceTimersByTimeAsync(ms));

beforeAll(initI18nEn);
beforeEach(() => {
    mockAdded = 1;
    mockKeyboard = 0;
    mockMotion = true;
    useFakeClock('2026-12-28T12:00:00Z');
});
afterEach(async () => {
    await act(async () => {
        endSetup();
        clearAppSheet();
        useAppLanguageStore.setState({ appLanguage: 'en' });
    });
});

it('rides the whole edge of the button, clockwise, with no jump', () => {
    const [w, h] = [332, 46];
    const round = 2 * (w - h) + Math.PI * h;
    expect(edgePoint(0, w, h)).toEqual({ x: 23, y: 0 });
    for (let d = 0; d <= round; d += 1) {
        const [a, b] = [edgePoint(d, w, h), edgePoint(d + 1, w, h)];
        expect(Math.hypot(a.x - b.x, a.y - b.y)).toBeLessThanOrEqual(1.0001);
        // On the edge: half the height from the pill's middle line.
        const near = Math.min(Math.max(a.x, h / 2), w - h / 2);
        expect(Math.hypot(a.x - near, a.y - h / 2)).toBeCloseTo(h / 2);
    }
    expect(edgePoint(10, w, h).x).toBeGreaterThan(23);
    expect(edgePoint(round + 5, w, h).x).toBeCloseTo(edgePoint(5, w, h).x);
});

describe('round a button', () => {
    const show = async (on: boolean) => {
        const view = await render(
            <SetupRay on={on}>
                <View testID="button" />
            </SetupRay>,
        );
        await fireEvent(screen.getByTestId('button').parent!, 'layout', { nativeEvent: { layout: { x: 0, y: 0, width: 332, height: 46 } } });
        return view;
    };
    const ahead = () => {
        // The dot at the front of the crescent, from its middle.
        const at = (n: number) => (StyleSheet.flatten((ray()!.children[n] as unknown as typeof View.prototype).props.style as object) as unknown as { transform: { translateX?: number }[] }).transform[0].translateX!;
        return Math.sign(at(20) - at(15));
    };

    it('runs its laps, then stands still', async () => {
        await show(true);
        expect(ray()!.children).toHaveLength(30);
        await wait(LAPS * LAP_MS - 1);
        expect(ray()).toBeTruthy();
        await wait(1);
        expect(ray()).toBeNull();
        expect(still()).toBeTruthy();
    });

    it('is still from the start with Reduce Motion or Lite, and nothing when off', async () => {
        const view = await show(false);
        expect(ray() ?? still()).toBeNull();
        await view.unmount();
        mockMotion = false;
        await show(true);
        expect(ray()).toBeNull();
        expect(still()).toBeTruthy();
    });

    it('runs the other way round in a right-to-left language', async () => {
        const view = await show(true);
        expect(ahead()).toBe(1);
        await view.unmount();
        await act(async () => useAppLanguageStore.setState({ appLanguage: 'ar' }));
        await show(true);
        expect(ahead()).toBe(-1);
    });
});

describe('on the card', () => {
    const lit = () => (ray() ? 'ray' : null);
    const open = async (step: SetupStep) => {
        beginSetup('user-1');
        setSetupStep(step);
        const view = await render(<SetupCard />);
        await fireEvent(screen.getByTestId('setup-continue').parent!, 'layout', { nativeEvent: { layout: { x: 0, y: 0, width: 332, height: 46 } } });
        return view;
    };

    it('comes 600 ms after the green, and goes when the last one is taken back', async () => {
        const view = await open('facts');
        await wait(599);
        expect(lit()).toBeNull();
        await wait(1);
        expect(lit()).toBe('ray');
        mockAdded = 0;
        await view.rerender(<SetupCard />);
        await wait(2000);
        expect(lit()).toBeNull();
    });

    it('waits for the bubble, then comes as it goes', async () => {
        await open('live');
        await act(async () => setSetupBubble('live'));
        await wait(3000);
        expect(lit()).toBeNull();
        await act(async () => setSetupBubble(null));
        await wait(200);
        expect(lit()).toBe('ray');
    });

    it('waits while something else is next, a sheet is up or the keyboard is', async () => {
        const view = await open('follow');
        await act(async () => reportSetupHole('wheel', { x: 0, y: 0, w: 9, h: 9, r: 0, level: 'next' }));
        await wait(1000);
        expect(lit()).toBeNull();
        await act(async () => reportSetupHole('wheel', { x: 0, y: 0, w: 9, h: 9, r: 0, level: 'quiet' }));
        await wait(600);
        expect(lit()).toBe('ray');
        await act(async () => openFollowSheet());
        expect(lit()).toBeNull();
        await act(async () => clearAppSheet());
        mockKeyboard = 300;
        await view.rerender(<SetupCard />);
        await wait(1000);
        expect(lit()).toBeNull();
    });

    it('is there from the start on Feed, never with nothing added or at "are you sure"', async () => {
        mockAdded = 0;
        const view = await open('feed');
        await wait(600);
        expect(lit()).toBe('ray');
        await view.unmount();
        await open('live');
        await wait(1000);
        expect(lit()).toBeNull();
        await act(async () => setSetupAsked(true));
        await wait(1000);
        expect(lit()).toBeNull();
    });

    it('on a second run is there at the question for a reader who has answers, not for one who has none', async () => {
        beginSetup('user-1', true);
        const view = await open('trust');
        expect(screen.queryByTestId('setup-card-check', hidden)).toBeNull();
        await wait(600);
        expect(lit()).toBe('ray');
        mockAdded = 0;
        await view.rerender(<SetupCard />);
        await wait(1000);
        expect(lit()).toBeNull();
    });

    it('starts anew on the next question', async () => {
        await open('live');
        await wait(600);
        expect(lit()).toBe('ray');
        await act(async () => setSetupStep('trust'));
        expect(lit()).toBeNull();
        await wait(600);
        expect(lit()).toBe('ray');
    });
});
