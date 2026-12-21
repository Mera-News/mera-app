/** The fact page's Ends row at its component seam: shows the end day, sets one, picks a day, clears it. */
import { fireEvent, render, screen, waitFor } from '@testing-library/react-native';
import React from 'react';
import { dayFromToday, FactEndRow } from '@/components/custom/facts/FactEndRow';
import { setFactEndsAt } from '@/lib/database/services/fact-expiry';
import { initI18nEn } from '@/test/helpers';

jest.mock('@/lib/database/services/fact-expiry', () => ({
    ...jest.requireActual('@/lib/database/services/fact-expiry'),
    setFactEndsAt: jest.fn().mockResolvedValue(undefined),
}));
// RN's Modal pulls an untransformed native spec; this one reports its dismissal like iOS does.
jest.mock('react-native/Libraries/Modal/Modal', () => {
    const { View } = jest.requireActual('react-native');
    const R = jest.requireActual('react');
    const Modal = ({ visible, children, onDismiss }: { visible: boolean; children: unknown; onDismiss?: () => void }) => {
        const was = R.useRef(visible);
        R.useEffect(() => {
            if (was.current && !visible) onDismiss?.();
            was.current = visible;
        }, [visible, onDismiss]);
        return visible ? R.createElement(View, null, children) : null;
    };
    return { __esModule: true, default: Modal };
});
// The chip's menu (Modal, measured placement) is not under test: its options and labels are.
jest.mock('@/components/custom/nav/InlineChoiceChip', () => {
    const R = jest.requireActual('react');
    const { View, Pressable, Text } = jest.requireActual('react-native');
    return {
        __esModule: true,
        // A row press closes the menu, so the menu reports itself gone right after the change.
        default: ({ options, value, labelOf, onChange, onClosed, testID }: any) =>
            R.createElement(
                View,
                { testID: `${testID}-toggle`, accessibilityValue: { text: labelOf(value) } },
                ...options.map((o: string) => R.createElement(Pressable, { key: o, testID: `${testID}-${o}`, onPress: () => { onChange(o); onClosed?.(); } }, R.createElement(Text, null, labelOf(o)))),
            ),
    };
});

const mount = (endsAt?: string) => render(<FactEndRow factId="f1" fact={{ metadata: endsAt ? { ends_at: [endsAt] } : {} } as never} />);
const hidden = { includeHiddenElements: true };
const shown = () => screen.getByTestId('fact-end-toggle').props.accessibilityValue.text;

beforeAll(initI18nEn);
beforeEach(() => jest.mocked(setFactEndsAt).mockClear());
afterEach(() => jest.useRealTimers());
const NOT_THE_CLOCK: import('@jest/types').Config.FakeableAPI[] = ['setTimeout', 'clearTimeout', 'setInterval', 'clearInterval', 'setImmediate', 'clearImmediate', 'nextTick', 'queueMicrotask', 'requestAnimationFrame', 'cancelAnimationFrame', 'requestIdleCallback', 'cancelIdleCallback', 'hrtime', 'performance'];

describe('FactEndRow', () => {
    it('a fact with no end day reads No end date and can get one', async () => {
        await mount();
        expect(shown()).toBe('No end date');
        expect(screen.queryByTestId('fact-end-current')).toBeNull();
        await fireEvent.press(screen.getByTestId('fact-end-week'));
        expect(setFactEndsAt).toHaveBeenCalledWith('f1', dayFromToday(7));
    });

    it('shows the end day and clears it', async () => {
        await mount('2027-03-05');
        expect(shown()).toBe(new Date(2027, 2, 5).toLocaleDateString('en', { day: 'numeric', month: 'long', year: 'numeric' }));
        await fireEvent.press(screen.getByTestId('fact-end-current'));
        expect(setFactEndsAt).not.toHaveBeenCalled();
        await fireEvent.press(screen.getByTestId('fact-end-never'));
        expect(setFactEndsAt).toHaveBeenCalledWith('f1', null);
    });

    it('picks an exact day from the calendar and stores it as the local day', async () => {
        await mount();
        expect(screen.queryByTestId('fact-end-calendar-month', hidden)).toBeNull();
        await fireEvent.press(screen.getByTestId('fact-end-pick'));
        const now = new Date();
        expect(screen.getByTestId('fact-end-calendar-month', hidden).props.children).toBe(
            now.toLocaleDateString('en', { month: 'long', year: 'numeric' }),
        );
        await fireEvent.press(screen.getByTestId('fact-end-calendar-next', hidden));
        const next = new Date(now.getFullYear(), now.getMonth() + 1, 15);
        const day = dayFromToday(0, next);
        await fireEvent.press(screen.getByTestId(`fact-end-calendar-day-${day}`, hidden));
        expect(setFactEndsAt).toHaveBeenCalledWith('f1', day);
        await waitFor(() => expect(screen.queryByTestId('fact-end-calendar-month', hidden)).toBeNull());
    });

    it('refuses a past day and allows today', async () => {
        // Only the clock is faked: mid-month, so yesterday is in the month shown.
        jest.useFakeTimers({ now: new Date(2026, 11, 15, 12), doNotFake: NOT_THE_CLOCK });
        await mount();
        await fireEvent.press(screen.getByTestId('fact-end-pick'));
        expect(screen.getByTestId('fact-end-calendar-prev', hidden).props.accessibilityState).toMatchObject({ disabled: true });
        const yesterday = dayFromToday(-1);
        const past = screen.getByTestId(`fact-end-calendar-day-${yesterday}`, hidden);
        expect(past.props.accessibilityState).toMatchObject({ disabled: true });
        await fireEvent.press(past);
        expect(setFactEndsAt).not.toHaveBeenCalled();
        await fireEvent.press(screen.getByTestId(`fact-end-calendar-day-${dayFromToday(0)}`, hidden));
        expect(setFactEndsAt).toHaveBeenCalledWith('f1', '2026-12-15');
    });

    it('lays a month out from the week\'s first day', () => {
        const { monthWeeks } = jest.requireActual('@/components/custom/facts/month-grid');
        // 1 Feb 2026 is a Sunday: no lead on a Sunday week, six blanks on a Monday week.
        expect(monthWeeks(2026, 1, 0)[0]).toEqual([1, 2, 3, 4, 5, 6, 7]);
        expect(monthWeeks(2026, 1, 1)[0]).toEqual([null, null, null, null, null, null, 1]);
        expect(monthWeeks(2026, 1, 1).flat().filter(Boolean)).toHaveLength(28);
    });

    it('takes the week start from the phone calendar when the engine has no Intl.Locale', () => {
        const intlLocale = Intl.Locale;
        jest.isolateModules(() => {
            jest.doMock('expo-localization', () => ({ getLocales: () => [{ regionCode: 'GB' }], getCalendars: () => [{ firstWeekday: 2 }] }));
            (Intl as { Locale?: unknown }).Locale = undefined;
            try {
                const { firstDayOfWeek } = jest.requireActual('@/components/custom/facts/month-grid');
                expect(firstDayOfWeek('en')).toBe(1);
            } finally {
                (Intl as { Locale?: unknown }).Locale = intlLocale;
            }
        });
    });

    it('counts days in the local calendar', () => {
        expect(dayFromToday(7, new Date(2026, 11, 28, 23, 30))).toBe('2027-01-04');
    });
});
