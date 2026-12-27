// The welcome film on the first page after the language: the page's clock, what it uncovers when, and the film itself.
import React from 'react';
import { AccessibilityInfo, ScrollView, StyleSheet } from 'react-native';
import * as Reanimated from 'react-native-reanimated';
import { act, fireEvent, render, screen } from '@testing-library/react-native';

import DisclaimerStage from '@/components/custom/auth/first-launch/DisclaimerStage';
import * as film from '@/components/custom/auth/first-launch/welcome-film';
import * as lottie from '@/components/custom/auth/first-launch/welcome-lottie';
import * as focus from '@/lib/hooks/use-is-focused-safe';
import * as motionGate from '@/lib/motion-gate';
import * as webBrowser from '@/lib/web-browser-utils';
import { useAppLanguageStore } from '@/lib/stores/app-language-store';
import { initI18nEn, setAppState, useFakeClock } from '@/test/helpers';

jest.mock('expo-status-bar', () => {
    const { View } = jest.requireActual('react-native');
    return { StatusBar: ({ style }: { style: string }) => <View testID={`status-bar-${style}`} /> };
});

// The dialog's Modal. iOS tells it is gone by `onDismiss`, which the test calls itself.
const mockModal: { dismiss?: () => void } = {};
jest.mock('react-native/Libraries/Modal/Modal', () => {
    const { View } = jest.requireActual('react-native');
    return {
        __esModule: true,
        default: ({ visible, onDismiss, children }: { visible?: boolean; onDismiss?: () => void; children?: React.ReactNode }) => {
            mockModal.dismiss = onDismiss;
            return visible ? <View>{children}</View> : null;
        },
    };
});

const { lineAt, lineWritten, pointAt, routeOf, sceneOf, BUTTON_MS, END_MS, LOOP_MS } = film;

// The UI thread, driven by hand: frames come only while the page asks for them.
type Frame = (info: { timeSincePreviousFrame: number | null }) => void;
let frame: Frame;
let running = false;

beforeAll(() => {
    initI18nEn();
    // Reanimated's Jest mock makes a new value on every render; the real one stays.
    const make = Reanimated.useSharedValue;
    jest.spyOn(Reanimated, 'useSharedValue').mockImplementation(((init: unknown) => React.useState(() => make(init))[0]) as typeof make);
    const callback = { setActive: (on: boolean) => void (running = on), isActive: false, callbackId: 1 };
    jest.spyOn(Reanimated, 'useFrameCallback').mockImplementation((run) => {
        frame = run as Frame;
        return callback;
    });
});
beforeEach(() => void useFakeClock('2026-01-01T00:00:00Z'));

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

interface Track { a: number; k: number[] | { t: number; s: number[] }[] }
interface Layer { nm: string; ind: number; parent?: number; ks: { p: Track; s: Track }; shapes: unknown[] }
/** What a Lottie track says at this time, as the phones' players work it out: straight between two keys. */
function at(track: Track, ms: number): number[] {
    if (!track.a) return track.k as number[];
    const keys = track.k as { t: number; s: number[] }[], frame = (ms * 60) / 1000, next = keys.findIndex((k) => k.t > frame);
    if (next <= 0) return next ? keys[keys.length - 1].s : keys[0].s;
    const a = keys[next - 1], b = keys[next];
    return a.s.map((v, n) => v + ((b.s[n] - v) * (frame - a.t)) / (b.t - a.t));
}

/** An iPhone, a small one, and the small one with the largest text, which scrolls: where the page's parts stand, in points. */
const PHONE = { width: 402, height: 874, area: 430, title: 48, titleWidth: 341, button: 772 };
const SMALL = { width: 375, height: 667, area: 366, title: 48, titleWidth: 315, button: 599 };
const LARGE = { width: 375, height: 667, area: 200, title: 130, titleWidth: 300, button: 1100 };
type Page = typeof PHONE;
const sceneFor = (p: Page, rtl: boolean) =>
    sceneOf({
        width: p.width, height: p.height, safeTop: 62, rtl, area: p.area, title: { top: p.area, height: p.title, width: p.titleWidth },
        button: { top: p.button, height: 52, width: p.width - 40 },
    });

const reel = () => screen.getByTestId('welcome-lottie', hidden).props;
/** Lottie says that the film is in. */
const loaded = () => act(async () => void (reel().onAnimationLoaded as () => void)());

/** Opens the page and gives it a layout, which Jest does not compute. */
async function open({ canUsePhone = true, playing = true, loads = true, shown = true, page = PHONE } = {}) {
    await render(<DisclaimerStage playing={playing} canUsePhone={canUsePhone} onSignedIn={jest.fn()} />);
    const lay = (props: Record<string, unknown>, y: number, height: number) =>
        (props.onLayout as (e: unknown) => void)({ nativeEvent: { layout: { x: 0, y, width: page.width, height } } });
    await act(async () => {
        lay(screen.getByTestId('auth-disclaimer', hidden).props, 0, page.height);
        lay(screen.getByTestId('welcome-area', hidden).props, 0, page.area);
        lay(title().props, page.area, page.title);
        lay(screen.getByTestId('welcome-words', hidden).props, page.area + page.title, page.button - page.area - page.title);
        lay(screen.getByTestId('welcome-button', hidden).props, page.button, 52);
        title().props.onTextLayout({ nativeEvent: { lines: [{ y: 0, height: page.title, width: page.titleWidth }] } });
    });
    await wait(1); // the film is made
    if (loads && screen.queryByTestId('welcome-lottie', hidden)) await loaded();
    if (shown) await ticks(1);
}

it('plays, answers from the fourth second, and goes on over the finished icon', async () => {
    await open();
    expect(screen.getByTestId('welcome-film', hidden).props.accessibilityElementsHidden).toBe(true);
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
    expect(screen.getByTestId('welcome-film', hidden)).toBeTruthy();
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

it('built ahead, it gets its first frame up and waits: no film, no timer, no status bar, until its turn', async () => {
    await open({ playing: false, shown: false });
    expect(running).toBe(true);
    await ticks(1);
    await wait(10_000);
    expect(running).toBe(false);
    expect(screen.queryByTestId('status-bar-light')).toBeNull();
    expect(screen.getByTestId('welcome-film', hidden)).toBeTruthy();
    expect(screen.queryByTestId('consent-accept')).toBeNull();
    await screen.rerender(<DisclaimerStage playing canUsePhone onSignedIn={jest.fn()} />);
    expect(running).toBe(true);
    expect(screen.getByTestId('status-bar-light')).toBeTruthy();
    await play(4000);
    expect(screen.getByTestId('consent-accept')).toBeTruthy();
});

it.each([
    ['is not made in time', () => jest.spyOn(lottie, 'makeFilm').mockReturnValue(() => undefined), 1500],
    ['is made, but never loads', () => null, 1500],
    ['cannot be made', () => jest.spyOn(film, 'routeOf').mockImplementation(() => { throw new Error('no route'); }), 0],
])('where the film %s, the finished picture and the button take over', async (_, spoil, ms) => {
    const spy = spoil();
    await open({ loads: false });
    await play(9000);
    if (ms) {
        expect(screen.queryByTestId('consent-accept')).toBeNull();
        await wait(ms - 50);
        expect(screen.queryByTestId('consent-accept')).toBeNull();
        await wait(50);
    }
    expect(screen.getByTestId('consent-accept')).toBeTruthy();
    expect(screen.getByTestId('welcome-still', hidden)).toBeTruthy();
    expect(screen.queryByTestId('welcome-film', hidden)).toBeNull();
    spy?.mockRestore();
});

it('where Lottie refuses the film, before it or in it, the finished picture and the button take over', async () => {
    for (const ms of [0, 1000]) {
        await open({ loads: ms > 0, shown: ms > 0 });
        await play(ms);
        await act(async () => void (reel().onAnimationFailure as (e: string) => void)('no'));
        expect(screen.getByTestId('consent-accept')).toBeTruthy();
        expect(screen.getByTestId('welcome-still', hidden)).toBeTruthy();
        expect(screen.queryByTestId('welcome-film', hidden)).toBeNull();
        await screen.unmount();
    }
});

it('Lottie is up before the film is made: iOS tells only a view that is already there', async () => {
    const make = jest.spyOn(lottie, 'makeFilm').mockReturnValue(() => undefined);
    await open({ loads: false });
    expect(reel().source.layers).toEqual([]);
    expect(reel().onAnimationLoaded).toBeUndefined();
    make.mockRestore();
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
    expect(screen.queryByTestId('welcome-film', hidden)).toBeNull();
    spy.mockRestore();
});

it('the loop stops with the page out of sight, and goes on when it is back', async () => {
    const seen = jest.spyOn(focus, 'useAnimationsActive').mockReturnValue(true);
    await open();
    await play(6000);
    for (const now of [false, true]) {
        seen.mockReturnValue(now);
        await screen.rerender(<DisclaimerStage playing canUsePhone onSignedIn={jest.fn()} />);
        expect(running).toBe(now);
    }
    await screen.unmount();
    seen.mockRestore();
});

it('a page that changes under the film goes to the end, and has its film again', async () => {
    await open();
    await play(1000);
    const first = reel().source;
    await act(async () => void screen.getByTestId('welcome-area', hidden).props.onLayout({ nativeEvent: { layout: { y: 0, height: 400 } } }));
    expect(screen.getByTestId('consent-accept')).toBeTruthy();
    await wait(1);
    expect(reel().source.layers.length).toBeGreaterThan(1);
    expect(reel().source).not.toBe(first);
    expect(running).toBe(true);
});

it('a button that moves up under the finished film, for a sign-in message, leaves the film alone', async () => {
    await open();
    await play(5000);
    const first = reel().source;
    await act(async () => void screen.getByTestId('welcome-button', hidden).props.onLayout({ nativeEvent: { layout: { y: 700, height: 52 } } }));
    await wait(1);
    expect(reel().source).toBe(first);
});

describe.each([['iPhone', PHONE], ['iPhone SE', SMALL], ['iPhone SE with the largest text', LARGE]])('on %s', (_, page) => {
    it.each(['en', 'ar'])('the button and the legal lines answer from the fourth second (%s)', async (appLanguage) => {
        const was = useAppLanguageStore.getState().appLanguage;
        useAppLanguageStore.setState({ appLanguage });
        await open({ page });
        await play(3950);
        expect(screen.queryByTestId('consent-accept')).toBeNull();
        await play(50);
        expect(screen.getByTestId('consent-accept')).toBeTruthy();
        expect(screen.getByTestId('auth-disclaimer-terms')).toBeTruthy();
        await screen.unmount();
        useAppLanguageStore.setState({ appLanguage: was });
    });

    it.each([false, true])('the line writes the title from its start and ends as the button (right to left: %s)', (rtl) => {
        const s = sceneFor(page, rtl), r = routeOf(s), [from, to] = r.under;
        const pen = { times: r.times.slice(from, to + 1), xs: r.xs.slice(from, to + 1) };
        expect(lineAt(s, pen, pen.times[0])).toBeNull();
        const first = lineAt(s, pen, pen.times[0] + 30)!, whole = lineAt(s, pen, pen.times[pen.times.length - 1])!, last = lineAt(s, pen, BUTTON_MS - 0.01)!;
        expect(first.width).toBeLessThan(whole.width / 2);
        expect(rtl ? first.x + first.width : first.x).toBeCloseTo(rtl ? whole.x + whole.width : whole.x, 3);
        expect([last.x, last.y, last.width, last.height].map((v) => Math.round(v * 10) / 10)).toEqual([20, page.button + 26, page.width - 40, 52]);
        expect(lineAt(s, pen, BUTTON_MS)).toBeNull();
    });

    it.each([false, true])('the film follows the pen, turns the page into the icon and closes its loop (right to left: %s)', async (rtl) => {
        const s = sceneFor(page, rtl), r = routeOf(s);
        const done = jest.fn(), failed = jest.fn();
        lottie.makeFilm(s, '#1E1E1E', done, failed);
        await jest.advanceTimersByTimeAsync(1);
        expect(failed).not.toHaveBeenCalled();
        const json = done.mock.calls[0][0].json, text = JSON.stringify(json), layers: Layer[] = json.layers;
        const named = (name: string) => layers.find((l) => l.nm === name)!;
        const half = (ms: number) => (512 * at(named('tile').ks.s, ms)[0]) / 100, middle = (ms: number) => at(named('tile').ks.p, ms);
        // The tile covers the whole page first, and is the app icon at the end.
        expect(half(0)).toBeGreaterThan(Math.max(middle(0)[0], page.width - middle(0)[0]));
        expect(half(0)).toBeGreaterThan(Math.max(middle(0)[1], page.height - middle(0)[1]));
        expect(half(END_MS)).toBeCloseTo(102 * s.u, 1);
        expect(middle(END_MS)[0]).toBeCloseTo(page.width / 2, 0);
        for (let ms = 0; ms <= 3200; ms += 100) {
            const [x, y] = pointAt(r, ms), dot = at(named('dot').ks.p, ms);
            expect(Math.hypot(dot[0] - x, dot[1] - y)).toBeLessThan(1);
        }
        // Every track that is animated is back where the loop began. The slack is the field's own: up to 9, for how far a shape is turned.
        const tracks: Track[] = [];
        JSON.parse(text, (_key, v) => (v?.a === 1 && tracks.push(v), v));
        // Android's player finds a layer's parent by number, and a layer without one is number 0: two alike lose their parents.
        const numbers = layers.map((l) => l.ind);
        expect(numbers.every(Number.isInteger)).toBe(true);
        expect(new Set(numbers).size).toBe(layers.length);
        for (const l of layers) if (l.nm !== 'tile' && l.nm !== 'null') expect(numbers).toContain(l.parent);
        // Two keys at one time are 0 / 0 there.
        for (const t of tracks) (t.k as { t: number }[]).reduce((was, k) => (expect(k.t).toBeGreaterThan(was), k.t), -1);
        for (const t of tracks) at(t, END_MS).forEach((v, n) => expect(Math.abs(v - at(t, END_MS + LOOP_MS)[n])).toBeLessThanOrEqual(9));
        // What old phones must draw, and what is handed to the player.
        expect(named('field').shapes.length).toBeLessThanOrEqual(300);
        expect(text.length).toBeLessThan(600_000);
        expect(text).not.toMatch(/null,|NaN|undefined/);
    });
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
    // The loop too.
    await play(6000);
    await act(async () => setAppState('background'));
    expect(running).toBe(false);
    await act(async () => setAppState('active'));
    expect(running).toBe(true);
    await screen.unmount();
    expect(running).toBe(false);
});

it('every moving style reads the clock itself', async () => {
    // Reanimated never runs a style again whose clock is hidden in a helper, and Jest does not show it.
    const spy = jest.spyOn(Reanimated, 'useAnimatedStyle'), props = jest.spyOn(Reanimated, 'useAnimatedProps');
    await open();
    expect(spy.mock.calls.length).toBeGreaterThan(5);
    expect(props).toHaveBeenCalled();
    const blind = [...spy.mock.calls, ...props.mock.calls].filter(([updater]) => !Object.values((updater as { __closure?: object }).__closure ?? {}).some((v) => typeof (v as { get?: unknown } | null)?.get === 'function'));
    expect(blind).toEqual([]);
    spy.mockRestore();
    props.mockRestore();
});

it('from the tap to the title the page renders nothing and only the film moves', async () => {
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

it('the protocol line opens the rules, the check closes them, and the full rules open once the dialog has gone', async () => {
    const browser = jest.spyOn(webBrowser, 'openInAppBrowser').mockResolvedValue({} as never);
    const gone = () => act(async () => void mockModal.dismiss?.());
    const name = 'Protected by Mera Protocol, Personal news, private profile';
    await open();
    // Out of reach until the button is.
    expect(screen.queryByRole('button', { name })).toBeNull();
    await play(4000);
    await fireEvent.press(screen.getByRole('button', { name }));
    expect(screen.getByText('Leaves your phone')).toBeTruthy();
    await fireEvent.press(screen.getByRole('button', { name: 'Done' }));
    expect(screen.queryByText('Leaves your phone')).toBeNull();
    await gone();
    expect(browser).not.toHaveBeenCalled();
    await fireEvent.press(screen.getByRole('button', { name }));
    await fireEvent.press(screen.getByRole('link', { name: 'Read the full rules' }));
    expect(screen.queryByText('Leaves your phone')).toBeNull();
    // iOS: a browser put over a dialog that is still leaving goes away with it.
    expect(browser).not.toHaveBeenCalled();
    await gone();
    expect(browser).toHaveBeenCalledTimes(1);
    expect(browser).toHaveBeenCalledWith('https://mera.news/en/docs/mera-protocol');
    browser.mockRestore();
});

it('evens out a two-line statement, and gives up if that needs a third line', async () => {
    await open();
    const statement = () => screen.getByText(/^By tapping Agree/, hidden);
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
