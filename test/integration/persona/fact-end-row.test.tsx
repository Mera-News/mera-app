/** The fact page's Ends row at its component seam: shows the end day, sets one, clears it. */
import { fireEvent, render, screen } from '@testing-library/react-native';
import React from 'react';
import { dayFromToday, FactEndRow } from '@/components/custom/facts/FactEndRow';
import { setFactEndsAt } from '@/lib/database/services/fact-expiry';
import { initI18nEn } from '@/test/helpers';

jest.mock('@/lib/database/services/fact-expiry', () => ({
    ...jest.requireActual('@/lib/database/services/fact-expiry'),
    setFactEndsAt: jest.fn().mockResolvedValue(undefined),
}));
// The chip's menu (Modal, measured placement) is not under test: its options and labels are.
jest.mock('@/components/custom/nav/InlineChoiceChip', () => {
    const R = jest.requireActual('react');
    const { View, Pressable, Text } = jest.requireActual('react-native');
    return {
        __esModule: true,
        default: ({ options, value, labelOf, onChange, testID }: any) =>
            R.createElement(
                View,
                { testID: `${testID}-toggle`, accessibilityValue: { text: labelOf(value) } },
                ...options.map((o: string) => R.createElement(Pressable, { key: o, testID: `${testID}-${o}`, onPress: () => onChange(o) }, R.createElement(Text, null, labelOf(o)))),
            ),
    };
});

const mount = (endsAt?: string) => render(<FactEndRow factId="f1" fact={{ metadata: endsAt ? { ends_at: [endsAt] } : {} } as never} />);
const shown = () => screen.getByTestId('fact-end-toggle').props.accessibilityValue.text;

beforeAll(initI18nEn);
beforeEach(() => jest.mocked(setFactEndsAt).mockClear());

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

    it('counts days in the local calendar', () => {
        expect(dayFromToday(7, new Date(2026, 11, 28, 23, 30))).toBe('2027-01-04');
    });
});
