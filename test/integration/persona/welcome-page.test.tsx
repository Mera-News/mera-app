/**
 * The welcome film on the first page after the language, drawn through Skia's own Jest build. The same
 * page without Skia is first-launch-track.test.tsx, where the module cannot load.
 *
 * @jest-environment @shopify/react-native-skia/jestEnv.js
 */
import React from 'react';
import { AccessibilityInfo, ScrollView, StyleSheet } from 'react-native';
import * as Reanimated from 'react-native-reanimated';
import { act, fireEvent, render, screen } from '@testing-library/react-native';

import DisclaimerStage from '@/components/custom/auth/first-launch/DisclaimerStage';
import { routeOf, sceneOf } from '@/components/custom/auth/first-launch/welcome-film';
import * as motionGate from '@/lib/motion-gate';
import { initI18nEn, setAppState, useFakeClock } from '@/test/helpers';

require('@shopify/react-native-skia/jestSetup.js');

beforeAll(() => {
    initI18nEn();
    // Reanimated's Jest mock makes a new value on every render; the real one stays.
    const make = Reanimated.useSharedValue;
    jest.spyOn(Reanimated, 'useSharedValue').mockImplementation(((init: unknown) => React.useState(() => make(init))[0]) as typeof make);
});
beforeEach(() => void useFakeClock('2026-01-01T00:00:00Z'));

const hidden = { includeHiddenElements: true } as const;
const title = () => screen.getByRole('header', hidden);
const wait = (ms: number) => act(async () => void (await jest.advanceTimersByTimeAsync(ms)));

/** Opens the page and gives it an iPhone's layout, which Jest does not compute. */
async function open(canUsePhone = true) {
    await render(<DisclaimerStage canUsePhone={canUsePhone} onSignedIn={jest.fn()} />);
    const lay = (props: Record<string, unknown>, y: number, height: number) =>
        (props.onLayout as (e: unknown) => void)({ nativeEvent: { layout: { x: 0, y, width: 402, height } } });
    await act(async () => {
        lay(screen.getByTestId('auth-disclaimer', hidden).props, 0, 874);
        lay(screen.getByTestId('welcome-area', hidden).props, 0, 430);
        lay(title().parent!.props, 421, 66);
        lay(screen.getByTestId('welcome-words', hidden).props, 478, 294);
        lay(screen.getByTestId('welcome-button', hidden).props, 772, 52);
        title().props.onTextLayout({ nativeEvent: { lines: [{ width: 341 }] } });
    });
}

it('plays, answers from the fourth second, and goes on over the finished icon', async () => {
    await open();
    expect(screen.getByTestId('welcome-canvas', hidden).props.accessibilityElementsHidden).toBe(true);
    expect(screen.queryByTestId('welcome-still', hidden)).toBeNull();
    // Read once, and from the start.
    expect(screen.getAllByText('Welcome to Mera News')).toHaveLength(1);
    await wait(3900);
    expect(screen.queryByTestId('consent-accept')).toBeNull();
    expect(screen.queryByTestId('auth-disclaimer-terms')).toBeNull();
    await wait(150);
    expect(screen.getByTestId('consent-accept')).toBeTruthy();
    expect(screen.getByTestId('auth-disclaimer-terms')).toBeTruthy();
    await wait(1000);
    expect(screen.getByTestId('welcome-canvas', hidden)).toBeTruthy();
    expect(screen.getByTestId('welcome-still', hidden)).toBeTruthy();
});

it('a tap during the film goes to the end', async () => {
    await open();
    await wait(800);
    expect(screen.queryByTestId('consent-accept')).toBeNull();
    await fireEvent.press(screen.getByTestId('welcome-page'));
    expect(screen.getByTestId('consent-accept')).toBeTruthy();
    expect(screen.getByTestId('welcome-still', hidden)).toBeTruthy();
});

it('with a screen reader the button is there at once', async () => {
    jest.mocked(AccessibilityInfo.isScreenReaderEnabled).mockResolvedValueOnce(true);
    await open();
    expect(screen.getByTestId('consent-accept')).toBeTruthy();
});

it('with no motion (Reduce Motion, Lite) the finished picture and the button are there at once', async () => {
    const spy = jest.spyOn(motionGate, 'useMotionAllowed').mockReturnValue(false);
    await open();
    expect(screen.getByTestId('consent-accept')).toBeTruthy();
    expect(screen.getByTestId('welcome-still', hidden)).toBeTruthy();
    expect(screen.queryByTestId('welcome-canvas', hidden)).toBeNull();
    spy.mockRestore();
});

it('where Skia loads but does not draw, the finished picture and the button take over', async () => {
    const { Skia } = require('@shopify/react-native-skia');
    const make = jest.spyOn(Skia.Surface, 'Make').mockReturnValue(null);
    const quiet = jest.spyOn(console, 'error').mockImplementation(() => undefined);
    await open();
    expect(screen.queryByTestId('welcome-canvas', hidden)).toBeNull();
    expect(screen.getByTestId('welcome-still', hidden)).toBeTruthy();
    expect(screen.getByTestId('consent-accept')).toBeTruthy();
    make.mockRestore();
    quiet.mockRestore();
});

it('the clock stops with the app in the background and with the page', async () => {
    const setActive = jest.fn();
    const spy = jest.spyOn(Reanimated, 'useFrameCallback').mockReturnValue({ setActive, isActive: false, callbackId: 1 });
    await open();
    expect(setActive).toHaveBeenLastCalledWith(true);
    await act(async () => setAppState('background'));
    expect(setActive).toHaveBeenLastCalledWith(false);
    await act(async () => setAppState('active'));
    expect(setActive).toHaveBeenLastCalledWith(true);
    await screen.unmount();
    expect(setActive).toHaveBeenLastCalledWith(false);
    spy.mockRestore();
});

it('every moving style reads the clock itself', async () => {
    // Reanimated never runs a style again whose clock is hidden in a helper, and Jest does not show it.
    const spy = jest.spyOn(Reanimated, 'useAnimatedStyle');
    await open();
    expect(spy.mock.calls.length).toBeGreaterThan(5);
    const blind = spy.mock.calls.filter(([updater]) => !Object.values((updater as { __closure?: object }).__closure ?? {}).some((v) => typeof (v as { get?: unknown } | null)?.get === 'function'));
    expect(blind).toEqual([]);
    spy.mockRestore();
});

it('draws a tile over the whole page first, and the app icon alone at the end', () => {
    const { Skia } = require('@shopify/react-native-skia');
    const { drawFilm, kitOf, newBuffers } = require('@/components/custom/auth/first-launch/WelcomeCanvas');
    for (const rtl of [false, true]) {
        const scene = sceneOf({ width: 402, height: 874, safeTop: 62, rtl, area: 430, title: { top: 430, height: 48, width: 341 }, button: { top: 772, height: 52, width: 362 } });
        const route = routeOf(scene), kit = kitOf(scene, route, '#FFFFFF'), buffers = newBuffers();
        const surface = Skia.Surface.Make(402, 874)!;
        const at = (clock: number) => {
            surface.getCanvas().clear(Skia.Color('transparent'));
            drawFilm(surface.getCanvas(), scene, route, kit, buffers, clock);
            const pixels = surface.makeImageSnapshot().readPixels()!;
            return (x: number, y: number) => Array.from(pixels.slice((y * 402 + x) * 4, (y * 402 + x) * 4 + 4));
        };
        const first = at(0), loop = at(9000), again = at(17000);
        expect(first(2, 2)).toEqual([51, 51, 51, 255]);
        expect(first(200, 870)).toEqual([51, 51, 51, 255]);
        expect(loop(2, 2)).toEqual([0, 0, 0, 0]);
        // Inside the icon, beside the hexagon.
        expect(loop(125, 281)).toEqual([51, 51, 51, 255]);
        // The loop closes on itself.
        for (const [x, y] of [[201, 281], [180, 270], [201, 160], [90, 250]]) expect(again(x, y)).toEqual(loop(x, y));
    }
});

it('a long title shrinks to one line, then wraps', async () => {
    await open();
    const size = () => StyleSheet.flatten(title().props.style).fontSize;
    const lay = (...widths: number[]) => act(async () => void title().props.onTextLayout({ nativeEvent: { lines: widths.map((width) => ({ width })) } }));
    const room = 750 - 60;
    await lay(room, room * 0.1);
    expect(size()).toBe(30);
    await screen.unmount();
    await open();
    await lay(room, room);
    expect(size()).toBe(22);
    await lay(room, 200);
    expect(size()).toBe(22);
});

it('evens out a two-line statement, and gives up if that needs a third line', async () => {
    await open();
    const statement = () => screen.getByText(/^By tapping I agree/, hidden);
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

it('a phone that cannot sign in says why, and the page scrolls to it', async () => {
    const toEnd = jest.spyOn(ScrollView.prototype as unknown as { scrollToEnd: () => void }, 'scrollToEnd');
    await open(false);
    expect(toEnd).not.toHaveBeenCalled();
    await wait(4100);
    expect(screen.getByTestId('auth-begin-unsupported')).toBeTruthy();
    expect(toEnd).toHaveBeenCalled();
    toEnd.mockRestore();
});
