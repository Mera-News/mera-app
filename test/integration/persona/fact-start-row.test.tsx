/** The fact page's Starts row at its component seam: now, a week before a dated event, or a picked day up to the end. */
import { fireEvent, render, screen } from '@testing-library/react-native';
import React from 'react';
import { FactStartRow } from '@/components/custom/facts/FactStartRow';
import { setFactStartsAt } from '@/lib/database/services/fact-expiry';
import { initI18nEn } from '@/test/helpers';

jest.mock('@/lib/database/services/fact-expiry', () => ({
    ...jest.requireActual('@/lib/database/services/fact-expiry'),
    setFactStartsAt: jest.fn().mockResolvedValue(undefined),
}));
// RN's Modal pulls an untransformed native spec.
jest.mock('react-native/Libraries/Modal/Modal', () => {
    const { View } = jest.requireActual('react-native');
    const R = jest.requireActual('react');
    return { __esModule: true, default: ({ visible, children }: { visible: boolean; children: unknown }) => (visible ? R.createElement(View, null, children) : null) };
});
// The chip's menu (Modal, measured placement) is not under test: its options and labels are.
jest.mock('@/components/custom/nav/InlineChoiceChip', () => {
    const R = jest.requireActual('react');
    const { View, Pressable, Text } = jest.requireActual('react-native');
    return {
        __esModule: true,
        default: ({ options, value, labelOf, onChange, onClosed, testID }: any) =>
            R.createElement(
                View,
                { testID: `${testID}-toggle`, accessibilityValue: { text: labelOf(value) } },
                ...options.map((o: string) => R.createElement(Pressable, { key: o, testID: `${testID}-${o}`, onPress: () => { onChange(o); onClosed?.(); } }, R.createElement(Text, null, labelOf(o)))),
            ),
    };
});

const RIO = 'Travelling to Rio de Janeiro from 19 to 30 January 2027';
const mount = (statement: string, metadata: Record<string, string[]> = {}, questionnaireAttribute: string | null = null) =>
    render(<FactStartRow factId="f1" fact={{ statement, metadata, questionnaireAttribute } as never} />);
const hidden = { includeHiddenElements: true };
const shown = () => screen.getByTestId('fact-start-toggle').props.accessibilityValue.text;

beforeAll(initI18nEn);
beforeEach(() => {
    // Only the clock is faked.
    jest.useFakeTimers({
        now: new Date(2026, 11, 23, 12),
        doNotFake: ['setTimeout', 'clearTimeout', 'setInterval', 'clearInterval', 'setImmediate', 'clearImmediate', 'nextTick', 'queueMicrotask', 'requestAnimationFrame', 'cancelAnimationFrame', 'requestIdleCallback', 'cancelIdleCallback', 'hrtime', 'performance'],
    });
});
afterEach(() => jest.useRealTimers());

it('a fact with no dates starts now and offers no week before', async () => {
    await mount('Likes jazz');
    expect(shown()).toBe('Now');
    expect(screen.queryByTestId('fact-start-weekBefore')).toBeNull();
});

it('a dated trip that starts now can wait until a week before its first day', async () => {
    await mount(RIO, { ends_at: ['2027-01-30'] });
    expect(shown()).toBe('Now');
    await fireEvent.press(screen.getByTestId('fact-start-weekBefore'));
    expect(setFactStartsAt).toHaveBeenCalledWith('f1', '2027-01-12');
});

it('shows a start day still ahead and goes back to now', async () => {
    await mount(RIO, { ends_at: ['2027-01-30'], starts_at: ['2027-01-12'] });
    expect(shown()).toBe('January 12, 2027');
    expect(screen.queryByTestId('fact-start-weekBefore')).toBeNull();
    await fireEvent.press(screen.getByTestId('fact-start-now'));
    expect(setFactStartsAt).toHaveBeenCalledWith('f1', null);
});

it('picks a day, never one after the end', async () => {
    await mount('Has exams', { ends_at: ['2026-12-28'] });
    await fireEvent.press(screen.getByTestId('fact-start-pick'));
    expect(screen.getByTestId('fact-start-calendar-day-2026-12-29', hidden).props.accessibilityState).toMatchObject({ disabled: true });
    await fireEvent.press(screen.getByTestId('fact-start-calendar-day-2026-12-28', hidden));
    expect(setFactStartsAt).toHaveBeenCalledWith('f1', '2026-12-28');
});
