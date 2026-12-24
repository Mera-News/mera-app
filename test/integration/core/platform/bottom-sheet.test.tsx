/**
 * The one BottomSheet's geometry (Sheet board): edge to edge, top corners only, a top hairline,
 * 20pt content sides, the safe-area bottom plus 8, no grab handle. Mocked: the RN Modal native
 * spec, Reanimated's reduced-motion read and the safe-area insets (a home-indicator phone).
 */
import React from 'react';
import { StyleSheet, Text } from 'react-native';
import { act, fireEvent, render, screen } from '@testing-library/react-native';
import { State } from 'react-native-gesture-handler';
import { fireGestureHandler, getByGestureTestId } from 'react-native-gesture-handler/jest-utils';
import { BottomSheet, BottomSheetScrollView, nextPull } from '@/components/ui/bottom-sheet';
import { EASE, MOTION } from '@/lib/motion';
import { initI18nEn } from '@/test/helpers';

const mockTimings: { duration?: number; easing?: unknown }[] = [];

jest.mock('react-native/Libraries/Modal/Modal', () => {
    const { View } = jest.requireActual('react-native');
    return {
        __esModule: true,
        default: ({ visible, children }: { visible?: boolean; children?: React.ReactNode }) =>
            visible ? <View>{children}</View> : null,
    };
});
jest.mock('react-native-reanimated', () => {
    const actual = jest.requireActual('react-native-reanimated/mock');
    return { ...actual, __esModule: true, default: actual.default ?? actual, useReducedMotion: () => true,
        withTiming: (to: unknown, config: { duration?: number; easing?: unknown }, end?: (done: boolean) => void) => {
            mockTimings.push(config);
            return actual.withTiming(to, config, end);
        },
        // The stock mock's scroll handler is a no-op: run the worklet on the event so scrollY moves.
        useAnimatedScrollHandler: (h: { onScroll: (e: unknown) => void }) => (e: { nativeEvent: unknown }) => h.onScroll(e.nativeEvent),
    };
});
// The sheet pads for the WINDOW's bottom inset (initialWindowMetrics), not the mounting screen's.
jest.mock('react-native-safe-area-context', () => ({
    ...jest.requireActual('react-native-safe-area-context/jest/mock').default,
    useSafeAreaInsets: () => ({ top: 47, bottom: 34, left: 0, right: 0 }),
    initialWindowMetrics: { insets: { top: 47, bottom: 34, left: 0, right: 0 }, frame: { x: 0, y: 0, width: 390, height: 844 } },
}));

beforeAll(initI18nEn);

const styleOf = (id: string) => StyleSheet.flatten(screen.getByTestId(id).props.style);

async function sheet(fullHeight?: boolean) {
    await render(
        <BottomSheet open onClose={() => {}} testID="s" fullHeight={fullHeight}>
            <Text>Body</Text>
        </BottomSheet>,
    );
}

it('spans the screen with no side or bottom inset', async () => {
    await sheet();
    const outer = styleOf('s');
    expect(outer.marginHorizontal ?? 0).toBe(0);
    expect(outer.marginBottom ?? 0).toBe(0);
    expect(outer.marginLeft ?? 0).toBe(0);
    expect(outer.marginRight ?? 0).toBe(0);
});

it('rounds the top corners only, with a 1pt top hairline', async () => {
    await sheet();
    const surface = styleOf('s-surface');
    expect(surface).toMatchObject({ borderTopLeftRadius: 24, borderTopRightRadius: 24, borderTopWidth: 1, overflow: 'hidden' });
    expect(surface.borderRadius).toBeUndefined();
    expect(surface.borderBottomLeftRadius ?? 0).toBe(0);
    expect(surface.borderBottomRightRadius ?? 0).toBe(0);
    expect(surface.borderWidth).toBeUndefined();
});

it('pads content 20 at the sides and the safe-area bottom plus 8', async () => {
    await sheet();
    expect(styleOf('s-content')).toMatchObject({ paddingHorizontal: 20, paddingBottom: 42 });
    expect(screen.queryByTestId('s-handle')).toBeNull();
});

it('a full-height sheet gives its content the full width', async () => {
    await sheet(true);
    expect(styleOf('s-content').paddingHorizontal).toBeUndefined();
    expect(styleOf('s-content').paddingBottom).toBe(42);
});

// The chat closes on EASE.leave (ChatPopover), and a sheet leaves the same way.
it('closes on the same curve as the chat', async () => {
    const view = await render(<BottomSheet open onClose={() => {}} testID="s"><Text>Body</Text></BottomSheet>);
    await fireEvent(screen.getByTestId('s'), 'layout', {});
    await act(async () => new Promise((r) => setTimeout(r, 200)));
    mockTimings.length = 0;
    await view.rerender(<BottomSheet open={false} onClose={() => {}} testID="s"><Text>Body</Text></BottomSheet>);
    expect(mockTimings.at(-1)).toMatchObject({ duration: MOTION.sheet.reduce });
    expect(mockTimings.at(-1)!.easing).toBe(EASE.leave);
});

describe('pulling the scrolling body', () => {
    async function scrolling() {
        const onClose = jest.fn();
        await render(
            <BottomSheet open onClose={onClose} testID="s" fullHeight dragHandleOnly>
                <BottomSheetScrollView testID="body">
                    <Text>Body</Text>
                </BottomSheetScrollView>
            </BottomSheet>,
        );
        return onClose;
    }
    const pull = (translationY: number, velocityY = 0) =>
        act(() =>
            fireGestureHandler(getByGestureTestId('bottom-sheet-body-pan'), [
                { state: State.BEGAN, translationY: 0 },
                { state: State.ACTIVE, translationY: 0 },
                { state: State.ACTIVE, translationY },
                { state: State.END, translationY, velocityY },
            ]),
        );

    it('dismisses on a pull down from the top of the content', async () => {
        const onClose = await scrolling();
        await pull(150);
        expect(onClose).toHaveBeenCalledTimes(1);
    });

    it('does not dismiss while the content is scrolled down, even on a flick', async () => {
        const onClose = await scrolling();
        await fireEvent.scroll(screen.getByTestId('body'), { nativeEvent: { contentOffset: { y: 200 } } });
        await pull(150, 1500);
        expect(onClose).not.toHaveBeenCalled();
    });
});

describe('nextPull', () => {
    it('follows a finger that reverses while the sheet is out, even if the content scrolled a little', () => {
        // Pulled 80 from the top, then the content lagged a frame and scrolled 5pt: the sheet keeps following.
        let p = nextPull(0, 0, 80, 0);
        expect(p.drag).toBe(80);
        p = nextPull(p.drag, 5, 40, p.anchor);
        expect(p.drag).toBe(40);
    });

    it('waits for the content to reach its top, then moves from there', () => {
        let p = nextPull(0, 120, 60, 0);
        expect(p).toEqual({ drag: 0, anchor: 60 });
        p = nextPull(p.drag, 0, 100, p.anchor);
        expect(p.drag).toBe(40);
    });

    it('counts a fractional offset as the top', () => {
        expect(nextPull(0, 0.33, 30, 0).drag).toBe(30);
    });
});
