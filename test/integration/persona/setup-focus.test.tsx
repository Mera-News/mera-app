// Where the reader looks during a setup question: the cover and its holes, and the bubble. Real: the host's
// layer over a screen and the setup store. The screens' own reports are tested with each screen.
import { act, fireEvent, render, screen } from '@testing-library/react-native';
import React from 'react';
import { AccessibilityInfo, StyleSheet } from 'react-native';
import * as Reanimated from 'react-native-reanimated';

let mockKeyboard = 0;
jest.mock('@/components/custom/onboarding/flow/use-keyboard-up', () => ({ useKeyboardHeight: () => mockKeyboard }));
let mockMotion = true;
jest.mock('@/lib/motion-gate', () => ({ ...jest.requireActual('@/lib/motion-gate'), useMotionAllowed: () => mockMotion }));

import SetupFocus, { coverPath } from '@/components/custom/setup/SetupFocus';
import { reportTabBarTop } from '@/lib/navigation/tab-bar';
import {
    beginSetup,
    endSetup,
    reportSetupHole,
    setSetupAsked,
    setSetupBubble,
    setSetupStep,
    useSetupAsked,
    type SetupHole,
    type SetupStep,
} from '@/lib/setup/setup-store';
import { toastManager } from '@/lib/toast-manager';
import { resetToastQueue, toastApi } from '@/lib/toast/toast-queue';
import { initI18nEn, useFakeClock } from '@/test/helpers';
import { toastLines } from './setup-holes';

const hidden = { includeHiddenElements: true };
const hole = (at: Partial<SetupHole> = {}): SetupHole => ({ x: 14, y: 60, w: 374, h: 46, r: 23, level: 'next', ...at });
const bubble = () => screen.queryByTestId('setup-bubble');
const styleOf = (id: string) => StyleSheet.flatten(screen.getByTestId(id, hidden).props.style);

const focus = (props: Partial<React.ComponentProps<typeof SetupFocus>> = {}) => <SetupFocus step="live" added={0} sheet={false} {...props} />;
const begin = (step: SetupStep) => {
    beginSetup('user-1');
    setSetupStep(step);
};

beforeAll(initI18nEn);
beforeEach(() => {
    mockKeyboard = 0;
    mockMotion = true;
    reportTabBarTop(83, 1334);
    begin('live');
});
afterEach(async () => {
    await act(async () => endSetup());
});

describe('the cover', () => {
    it('is the window less each hole, at the hole’s own corner', () => {
        expect(coverPath(402, 874, [])).toBe('M0 0h402v874h-402z');
        expect(coverPath(402, 874, [hole({ r: 10 })])).toBe(
            'M0 0h402v874h-402zM24 60h354a10 10 0 0 1 10 10v26a10 10 0 0 1 -10 10h-354a10 10 0 0 1 -10 -10v-26a10 10 0 0 1 10 -10z',
        );
        // A corner is never more than half the thing.
        expect(coverPath(402, 874, [hole({ w: 40, h: 40, r: 99 })])).toContain('a20 20');
    });

    it('takes no touch and is not read; the tab bar’s place does take them', async () => {
        await render(focus());
        expect(screen.getByTestId('setup-cover', hidden).props).toMatchObject({ pointerEvents: 'none', accessibilityElementsHidden: true });
        expect(styleOf('setup-tabs-off')).toMatchObject({ bottom: 0, height: 83 });
    });

    it('says so when a closed tab is tapped, one line at a time', async () => {
        toastManager.setToastInstance(toastApi);
        await render(focus());
        await fireEvent.press(screen.getByTestId('setup-tabs-off'));
        await fireEvent.press(screen.getByTestId('setup-tabs-off'));
        expect(toastLines()).toEqual(['You can use this tab after setup.']);
        resetToastQueue();
    });

    it('opens where a thing is reported, and closes with it or with the question', async () => {
        const cuts = () => (JSON.stringify(screen.toJSON()).match(/"d":"([^"]*)"/)?.[1].match(/M/g)?.length ?? 0) - 1;
        await render(focus());
        expect(cuts()).toBe(0);
        await act(async () => {
            reportSetupHole('field', hole());
            reportSetupHole('page', hole({ y: 150, h: 500, r: 0, level: null }));
        });
        expect(cuts()).toBe(2);
        await act(async () => reportSetupHole('field', null));
        expect(cuts()).toBe(1);
        await act(async () => setSetupStep('trust'));
        expect(cuts()).toBe(0);
    });
});

describe('the bubble', () => {
    it('comes with the first pick of a question, once', async () => {
        const view = await render(focus());
        expect(bubble()).toBeNull();
        await view.rerender(focus({ added: 1 }));
        expect(screen.getByText('Tap here to add more places')).toBeTruthy();
        await act(async () => setSetupBubble(null));
        await view.rerender(focus({ added: 0 }));
        await view.rerender(focus({ added: 1 }));
        expect(bubble()).toBeNull();
    });

    it('does not come for an answer the question opened with, and goes when the last one is taken back', async () => {
        const view = await render(focus({ added: null }));
        await view.rerender(focus({ added: 2 }));
        await view.rerender(focus({ added: 3 }));
        expect(bubble()).toBeNull();
        await act(async () => setSetupStep('trust'));
        await view.rerender(focus({ step: 'trust', added: 0 }));
        await view.rerender(focus({ step: 'trust', added: 1 }));
        expect(bubble()).toBeTruthy();
        await view.rerender(focus({ step: 'trust', added: 0 }));
        expect(bubble()).toBeNull();
    });

    it('on Stories stands under the follow button, once its sheet is gone', async () => {
        await act(async () => begin('follow'));
        reportSetupHole('follow', hole({ x: 240, y: 62, w: 148, h: 32, r: 16 }));
        const view = await render(focus({ step: 'follow', sheet: true }));
        await view.rerender(focus({ step: 'follow', added: 1, sheet: true }));
        expect(bubble()).toBeNull();
        await view.rerender(focus({ step: 'follow', added: 1 }));
        expect(screen.getByText('Tap here to follow more stories')).toBeTruthy();
        expect(styleOf('setup-bubble')).toMatchObject({ top: 62 + 32 + 12, width: 178, end: 14 });
    });

    it.each(['facts', 'feed', 'notifications'] as const)('none on %s', async (step) => {
        await act(async () => begin(step));
        const view = await render(focus({ step }));
        await view.rerender(focus({ step, added: 1 }));
        expect(bubble()).toBeNull();
    });
});

describe('"are you sure"', () => {
    const seen = { asked: false };
    const Asked = () => {
        const asked = useSetupAsked();
        React.useLayoutEffect(() => {
            seen.asked = asked;
        });
        return null;
    };
    const both = (props: Partial<React.ComponentProps<typeof SetupFocus>> = {}) => (
        <>
            {focus({ step: 'follow', ...props })}
            <Asked />
        </>
    );

    it('is taken back when a sheet opens or a field gets the keyboard', async () => {
        await act(async () => begin('follow'));
        const view = await render(both());
        await act(async () => setSetupAsked(true));
        expect(seen.asked).toBe(true);
        await view.rerender(both({ sheet: true }));
        expect(seen.asked).toBe(false);
        // Asked again on the sheet's own card.
        await act(async () => setSetupAsked(true));
        expect(seen.asked).toBe(true);
        mockKeyboard = 300;
        await view.rerender(both({ sheet: true }));
        expect(seen.asked).toBe(false);
    });
});

describe('the glows', () => {
    const glows = () => screen.queryAllByTestId(/^setup-glow-/, hidden).map((n) => String(n.props.testID).slice('setup-glow-'.length)).sort();
    const three = () => {
        reportSetupHole('addTab', hole({ x: 340, w: 44, h: 44, r: 22 }));
        reportSetupHole('check', hole({ level: 'marked' }));
        reportSetupHole('page', hole({ level: null }));
    };

    it('lie on each lit thing in window points, and none at "are you sure" or under a sheet', async () => {
        three();
        const view = await render(focus());
        expect(glows()).toEqual(['addTab-next', 'check-marked']);
        expect(styleOf('setup-glow-addTab-next')).toMatchObject({ left: 340, top: 60, width: 44, height: 44, pointerEvents: 'none' });
        await act(async () => setSetupAsked(true));
        expect(glows()).toEqual([]);
        await act(async () => setSetupAsked(false));
        await view.rerender(focus({ sheet: true }));
        expect(glows()).toEqual([]);
    });

    it('breathe from one clock with the bubble; with Reduce Motion or Lite nothing breathes', async () => {
        const repeat = jest.spyOn(Reanimated, 'withRepeat');
        three();
        const view = await render(focus());
        await view.rerender(focus({ added: 1 }));
        expect(glows()).toEqual(['addTab-next', 'bubble-next', 'check-marked']);
        expect(repeat).toHaveBeenCalled();
        repeat.mockClear();
        await view.unmount();
        mockMotion = false;
        await render(focus());
        expect(glows()).toContain('addTab-next');
        expect(repeat).not.toHaveBeenCalled();
        repeat.mockRestore();
    });
});

describe('the bubble’s time', () => {
    const wait = (ms: number) => act(() => jest.advanceTimersByTimeAsync(ms));
    const pick = async () => {
        const view = await render(focus());
        await view.rerender(focus({ added: 1 }));
        expect(bubble()).toBeTruthy();
    };

    it('is 4 s', async () => {
        useFakeClock('2026-12-28T12:00:00Z');
        await pick();
        await wait(3900);
        expect(bubble()).toBeTruthy();
        await wait(100);
        expect(bubble()).toBeNull();
    });

    it('has no end with a screen reader on', async () => {
        jest.spyOn(AccessibilityInfo, 'isScreenReaderEnabled').mockResolvedValue(true);
        useFakeClock('2026-12-28T12:00:00Z');
        await pick();
        await wait(60_000);
        expect(bubble()).toBeTruthy();
    });
});
