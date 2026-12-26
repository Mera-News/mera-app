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
import { lineWritten, routeOf, sceneOf, WARM_UP } from '@/components/custom/auth/first-launch/welcome-film';
import * as motionGate from '@/lib/motion-gate';
import { initI18nEn, setAppState, useFakeClock } from '@/test/helpers';

require('@shopify/react-native-skia/jestSetup.js');
jest.mock('expo-status-bar', () => {
    const { View } = jest.requireActual('react-native');
    return { StatusBar: ({ style }: { style: string }) => <View testID={`status-bar-${style}`} /> };
});

// The UI thread, driven by hand: frames come only while the page asks for them, and `draws` false is a
// canvas that never puts one up.
type Frame = (info: { timeSincePreviousFrame: number | null }) => void;
let frame: Frame;
let running = false;
let draws = true;

beforeAll(() => {
    initI18nEn();
    // Reanimated's Jest mock makes a new value on every render; the real one stays.
    const make = Reanimated.useSharedValue;
    jest.spyOn(Reanimated, 'useSharedValue').mockImplementation(((init: unknown) => React.useState(() => make(init))[0]) as typeof make);
    jest.spyOn(Reanimated, 'useAnimatedReaction').mockImplementation(((prepare: () => unknown, react: (now: unknown, was: unknown) => void, deps: unknown[]) => {
        // eslint-disable-next-line react-hooks/exhaustive-deps
        React.useEffect(() => void (draws && react(prepare(), null)), deps);
    }) as typeof Reanimated.useAnimatedReaction);
    const callback = { setActive: (on: boolean) => void (running = on), isActive: false, callbackId: 1 };
    jest.spyOn(Reanimated, 'useFrameCallback').mockImplementation((run) => {
        frame = run as Frame;
        return callback;
    });
});
beforeEach(() => {
    useFakeClock('2026-01-01T00:00:00Z');
    draws = true;
});

const hidden = { includeHiddenElements: true } as const;
const title = () => screen.getByRole('header', hidden);
const wait = (ms: number) => act(async () => void (await jest.advanceTimersByTimeAsync(ms)));
/** Lets the film run this long, with no time passing for the page's own timers. */
const play = (ms: number) =>
    act(async () => {
        for (let left = ms; left > 0 && running; left -= 50) frame({ timeSincePreviousFrame: Math.min(50, left) });
    });

/** Frames of this length: how the page sees that its first picture is up, or that the screen still waits for it. */
const ticks = (count: number, ms = 16) =>
    act(async () => {
        for (let n = 0; n < count && running; n++) frame({ timeSincePreviousFrame: ms });
    });

/** Opens the page and gives it an iPhone's layout, which Jest does not compute. */
async function open({ canUsePhone = true, playing = true, shown = true } = {}) {
    await render(<DisclaimerStage playing={playing} canUsePhone={canUsePhone} onSignedIn={jest.fn()} />);
    const lay = (props: Record<string, unknown>, y: number, height: number) =>
        (props.onLayout as (e: unknown) => void)({ nativeEvent: { layout: { x: 0, y, width: 402, height } } });
    await act(async () => {
        lay(screen.getByTestId('auth-disclaimer', hidden).props, 0, 874);
        lay(screen.getByTestId('welcome-area', hidden).props, 0, 430);
        lay(title().props, 430, 48);
        lay(screen.getByTestId('welcome-words', hidden).props, 478, 294);
        lay(screen.getByTestId('welcome-button', hidden).props, 772, 52);
        title().props.onTextLayout({ nativeEvent: { lines: [{ y: 0, height: 48, width: 341 }] } });
    });
    // Up to the film's first moment. Before its turn the page warms the canvas up as well.
    if (shown) await ticks(playing ? 2 : WARM_UP.length + 1);
}

it('plays, answers from the fourth second, and goes on over the finished icon', async () => {
    await open();
    expect(screen.getByTestId('welcome-canvas', hidden).props.accessibilityElementsHidden).toBe(true);
    expect(screen.queryByTestId('welcome-still', hidden)).toBeNull();
    // Read once, and from the start.
    expect(screen.getAllByText('Welcome to Mera News')).toHaveLength(1);
    await play(3950);
    expect(screen.queryByTestId('consent-accept')).toBeNull();
    expect(screen.queryByTestId('auth-disclaimer-terms')).toBeNull();
    await play(50);
    expect(screen.getByTestId('consent-accept')).toBeTruthy();
    expect(screen.getByTestId('auth-disclaimer-terms')).toBeTruthy();
    expect(screen.queryByTestId('welcome-still', hidden)).toBeNull();
    await play(1000);
    expect(screen.getByTestId('welcome-canvas', hidden)).toBeTruthy();
    expect(screen.getByTestId('welcome-still', hidden)).toBeTruthy();
});

it('the status bar is light for as long as the tile is under it, however late the film is', async () => {
    await open();
    await wait(1400);
    expect(screen.getByTestId('status-bar-light')).toBeTruthy();
    await play(2650);
    await wait(2000);
    expect(screen.getByTestId('status-bar-light')).toBeTruthy();
    await play(50);
    expect(screen.queryByTestId('status-bar-light')).toBeNull();
});

it('built ahead, it warms up and waits: no film, no timer, no status bar, until its turn', async () => {
    await open({ playing: false, shown: false });
    expect(running).toBe(true);
    await ticks(WARM_UP.length);
    expect(running).toBe(true);
    await ticks(1);
    await wait(10_000);
    expect(running).toBe(false);
    expect(screen.queryByTestId('status-bar-light')).toBeNull();
    expect(screen.getByTestId('welcome-canvas', hidden)).toBeTruthy();
    expect(screen.queryByTestId('consent-accept')).toBeNull();
    await screen.rerender(<DisclaimerStage playing canUsePhone onSignedIn={jest.fn()} />);
    expect(running).toBe(true);
    expect(screen.getByTestId('status-bar-light')).toBeTruthy();
    await play(4000);
    expect(screen.getByTestId('consent-accept')).toBeTruthy();
});

it('with no frame drawn the film does not move, and the still page and its button take over', async () => {
    draws = false;
    await open();
    await play(9000);
    expect(screen.queryByTestId('consent-accept')).toBeNull();
    await wait(1450);
    expect(screen.queryByTestId('consent-accept')).toBeNull();
    await wait(100);
    expect(screen.getByTestId('consent-accept')).toBeTruthy();
    expect(screen.getByTestId('welcome-still', hidden)).toBeTruthy();
    expect(screen.queryByTestId('welcome-canvas', hidden)).toBeNull();
});

it('the film does not run on while the screen still waits for its first picture', async () => {
    await open({ shown: false });
    await ticks(20, 400);
    expect(screen.queryByTestId('consent-accept')).toBeNull();
    await ticks(1);
    await play(3950);
    expect(screen.queryByTestId('consent-accept')).toBeNull();
    await play(50);
    expect(screen.getByTestId('consent-accept')).toBeTruthy();
});

it('a film that stalls on the way goes to its end', async () => {
    await open();
    await play(500);
    await wait(5400);
    expect(screen.queryByTestId('consent-accept')).toBeNull();
    await wait(200);
    expect(screen.getByTestId('consent-accept')).toBeTruthy();
    expect(screen.getByTestId('welcome-still', hidden)).toBeTruthy();
});

it('a tap during the film goes to the end', async () => {
    await open();
    await play(800);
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
    await open();
    expect(running).toBe(true);
    await act(async () => setAppState('background'));
    expect(running).toBe(false);
    // The time away does not count as a film that does not start.
    await wait(10_000);
    await act(async () => setAppState('active'));
    expect(running).toBe(true);
    expect(screen.queryByTestId('consent-accept')).toBeNull();
    await screen.unmount();
    expect(running).toBe(false);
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

it('from the tap to the title no view changes: one that does holds up the canvas on iOS', async () => {
    const styles = jest.spyOn(Reanimated, 'useAnimatedStyle');
    await open();
    await play(50);
    const seen = () => JSON.stringify(styles.mock.calls.map(([updater]) => (updater as () => unknown)()));
    const first = seen(), renders = styles.mock.calls.length;
    for (let at = 0; at < 2000; at += 50) {
        await play(50);
        expect(seen()).toBe(first);
    }
    expect(styles.mock.calls).toHaveLength(renders);
    await play(400);
    expect(seen()).not.toBe(first);
    styles.mockRestore();
});

it('draws a tile over the whole page first, and the app icon alone at the end', () => {
    const { Skia } = require('@shopify/react-native-skia');
    const { drawFilm, kitOf, newBuffers } = require('@/components/custom/auth/first-launch/WelcomeCanvas');
    for (const rtl of [false, true]) {
        const scene = sceneOf({ width: 402, height: 874, safeTop: 62, rtl, area: 430, title: { top: 430, height: 48, width: 341 }, button: { top: 772, height: 52, width: 362 } });
        const route = routeOf(scene), kit = kitOf(scene, route, '#FFFFFF', '#FFFFFF'), buffers = newBuffers();
        const surface = Skia.Surface.Make(402, 874)!;
        const seen = (...clocks: number[]): Uint8Array => {
            surface.getCanvas().clear(Skia.Color('transparent'));
            for (const clock of clocks) drawFilm(surface.getCanvas(), scene, route, kit, buffers, clock);
            return surface.makeImageSnapshot().readPixels()!;
        };
        // What warms the canvas up does not show.
        for (const moment of WARM_UP) expect(Buffer.compare(seen(moment, 0), seen(0))).toBe(0);
        const at = (clock: number) => {
            const pixels = seen(clock);
            return (x: number, y: number) => Array.from(pixels.slice((y * 402 + x) * 4, (y * 402 + x) * 4 + 4));
        };
        const first = at(0), pill = at(4000), loop = at(9000), again = at(17000);
        expect(first(2, 2)).toEqual([51, 51, 51, 255]);
        expect(first(200, 870)).toEqual([51, 51, 51, 255]);
        // The line is the whole button at four seconds, and gone once the real one stands there.
        for (const y of [775, 798, 821]) expect(pill(201, y)).toEqual([255, 255, 255, 255]);
        expect(loop(201, 798)).toEqual([0, 0, 0, 0]);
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
    const lay = (...widths: number[]) => act(async () => void title().props.onTextLayout({ nativeEvent: { lines: widths.map((width, n) => ({ y: n * 48, height: 48, width })) } }));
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

it('writes the lines of a wrapped title one after the other', () => {
    expect([0, 0.25, 0.5, 0.75, 1].map((w) => [lineWritten(w, 0, 2), lineWritten(w, 1, 2)])).toEqual([[0, 0], [0.5, 0], [1, 0], [1, 0.5], [1, 1]]);
});

it('links that do not fit on one line lose the dots between them', async () => {
    await open();
    await play(4000);
    const at = (id: string, y: number) => act(async () => void screen.getByTestId(`auth-disclaimer-${id}`).props.onLayout({ nativeEvent: { layout: { y } } }));
    await at('privacy', 0);
    await at('terms', 0);
    expect(screen.getAllByText('·')).toHaveLength(2);
    await at('faq', 44);
    expect(screen.queryByText('·')).toBeNull();
});

it('text that scrolls stays clear of the status bar', async () => {
    await open();
    const tall = (height: number) => act(async () => void screen.getByTestId('auth-disclaimer', hidden).props.onContentSizeChange(402, height));
    await tall(874);
    await play(5000);
    expect(screen.queryByTestId('welcome-top')).toBeNull();
    await tall(1900);
    expect(screen.getByTestId('welcome-top')).toBeTruthy();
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
    await open({ canUsePhone: false });
    expect(toEnd).not.toHaveBeenCalled();
    await play(4000);
    expect(screen.getByTestId('auth-begin-unsupported')).toBeTruthy();
    expect(toEnd).toHaveBeenCalled();
    toEnd.mockRestore();
});
