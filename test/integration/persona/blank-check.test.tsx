// The round check beside every question field: it hands in what was typed, as Return does, for a reader who does
// not know the Return key. The real field and app sheets; model faked.
import { act, fireEvent, render, screen } from '@testing-library/react-native';
import React from 'react';
import { Keyboard, StyleSheet } from 'react-native';
import { GestureHandlerRootView } from 'react-native-gesture-handler';

import { TrialButton } from '@/components/custom/for-you/locked/trial-offer';
import BlankSentence from '@/components/custom/onboarding/parts/BlankSentence';
import AppSheetHost from '@/components/custom/sheets/AppSheetHost';
import { openAddFactSheet, openFollowSheet, useAppSheet } from '@/components/custom/sheets/sheet-store';
import { useAppLanguageStore } from '@/lib/stores/app-language-store';
import { COLORS } from '@/lib/theme/tokens';
import { initI18nEn } from '@/test/helpers';

jest.mock('@/components/custom/MeraLogo', () => ({ __esModule: true, default: () => null }));
jest.mock('react-native/Libraries/Modal/Modal', () => {
    const { View } = jest.requireActual('react-native');
    return { __esModule: true, default: ({ visible, children }: { visible: boolean; children: React.ReactNode }) => (visible ? <View>{children}</View> : null) };
});
jest.mock('react-native-reanimated', () => {
    const actual = jest.requireActual('react-native-reanimated/mock');
    return { ...actual, __esModule: true, default: actual.default ?? actual, useReducedMotion: () => false };
});
const mockReturnKeys: unknown[] = [];
jest.mock('react-native/Libraries/Components/TextInput/TextInput', () => {
    const { createElement } = jest.requireActual('react');
    const Actual = jest.requireActual('react-native/Libraries/Components/TextInput/TextInput').default;
    return {
        __esModule: true,
        default: (props: { returnKeyType?: string }) => {
            mockReturnKeys.push(props.returnKeyType);
            return createElement(Actual, props);
        },
    };
});
const mockClean = jest.fn(async (): Promise<unknown> => null);
const mockComplete = jest.fn(async (_input: unknown): Promise<unknown> => null);
jest.mock('@/components/custom/onboarding/flow/deps', () => ({
    ...jest.requireActual('@/components/custom/onboarding/flow/deps'),
    cleanFact: () => mockClean(),
    completeFollow: (input: unknown) => mockComplete(input),
    warmWorldStories: () => undefined,
    suggestFollowIdeas: async () => null,
    useOnboardingModelReach: () => 'cloud',
    useOnboardingCounts: () => ({ country: 'NL', follows: 0, facts: 1, sources: 0 }),
}));

const wait = (ms: number) => act(async () => { await new Promise((resolve) => setTimeout(resolve, ms)); });
const press = (id: string) => act(async () => { await fireEvent.press(screen.getByTestId(id)); });
const input = (prefix: string) => screen.getByTestId(`${prefix}-input`);
const type = async (prefix: string, text: string) => {
    await fireEvent(input(prefix), 'focus');
    await fireEvent.changeText(input(prefix), text);
};
const style = (id: string) => StyleSheet.flatten(screen.getByTestId(id).props.style);

function Field(props: Partial<React.ComponentProps<typeof BlankSentence>>) {
    const [value, setValue] = React.useState('');
    return <BlankSentence template="I like {blank}" value={value} onChangeText={setValue} fieldLabel="Thing" testID="f" {...props} />;
}

let dismiss: jest.SpyInstance;
beforeAll(initI18nEn);
beforeEach(() => {
    dismiss = jest.spyOn(Keyboard, 'dismiss').mockImplementation(() => undefined);
    jest.clearAllMocks();
    useAppSheet.setState({ sheet: null, closing: false });
});
afterEach(() => useAppLanguageStore.setState({ appLanguage: 'en' }));

describe('the field', () => {
    // iOS keeps the plain return key when a recycled one-line field with "done" becomes this multiline one. Two
    // updates before the native field is on screen are mounted as one, so the key waits for its layout.
    it('gets its return key once it is on screen, so the native field takes it', async () => {
        await render(<Field returnKeyType="done" />);
        expect(mockReturnKeys.at(-1)).toBeUndefined();
        await fireEvent(input('f'), 'layout');
        expect(mockReturnKeys.at(-1)).toBe('done');
    });

    it('empty and at rest: an outlined check, disabled; focused it only puts the keyboard away', async () => {
        const hand = jest.fn();
        await render(<Field onSubmitEditing={hand} />);
        const check = screen.getByTestId('f-check');
        expect(check.props.accessibilityLabel).toBe('Done');
        expect(check.props.accessibilityState.disabled).toBe(true);
        expect(style('f-check-circle')).toMatchObject({ width: 40, height: 40, borderColor: COLORS.dark.ink3 });
        expect(style('f-check-circle').backgroundColor).toBeUndefined();
        await fireEvent(input('f'), 'focus');
        expect(screen.getByTestId('f-check').props.accessibilityState.disabled).toBe(false);
        await press('f-check');
        expect(dismiss).toHaveBeenCalled();
        expect(hand).not.toHaveBeenCalled();
    });

    it('with text: filled, and a press does exactly what Return does', async () => {
        const hand = jest.fn();
        await render(<Field onSubmitEditing={hand} />);
        await type('f', 'tea');
        expect(style('f-check-circle').backgroundColor).toBe(COLORS.dark.ink);
        await act(async () => { await fireEvent(input('f'), 'submitEditing', { nativeEvent: { text: 'tea' } }); });
        expect(hand.mock.calls).toEqual([[]]);
        await press('f-check');
        expect(hand.mock.calls).toEqual([[], []]);
        expect(dismiss).not.toHaveBeenCalled();
    });

    it('with text and no handler it puts the keyboard away, unfilled and not a second "Done"', async () => {
        await render(<Field />);
        await type('f', 'tea');
        expect(style('f-check-circle').backgroundColor).toBeUndefined();
        expect(screen.getByTestId('f-check').props.accessibilityLabel).toBe('Hide keyboard');
        await press('f-check');
        expect(dismiss).toHaveBeenCalled();
    });

    it('not ready: unfilled, and a press only puts the keyboard away', async () => {
        const hand = jest.fn();
        await render(<Field onSubmitEditing={hand} ready={false} />);
        await type('f', 'I live in');
        expect(style('f-check-circle').backgroundColor).toBeUndefined();
        await press('f-check');
        expect(dismiss).toHaveBeenCalled();
        expect(hand).not.toHaveBeenCalled();
    });

    it('the caret blinks on a half second timer that stops with it', async () => {
        const start = jest.spyOn(global, 'setInterval');
        const stop = jest.spyOn(global, 'clearInterval');
        const view = await render(<Field />);
        const at = start.mock.calls.findIndex(([, ms]) => ms === 500);
        expect(at).toBeGreaterThanOrEqual(0);
        await view.unmount();
        expect(stop).toHaveBeenCalledWith(start.mock.results[at].value);
        start.mockRestore();
        stop.mockRestore();
    });

    it('a field that cannot be edited has no button', async () => {
        await render(<Field editable={false} />);
        expect(screen.queryByTestId('f-check')).toBeNull();
    });

    it('right to left puts the button on the left', async () => {
        useAppLanguageStore.setState({ appLanguage: 'ar' });
        await render(<Field />);
        expect(style('f-line').flexDirection).toBe('row-reverse');
    });
});

describe('the app sheets', () => {
    const sheets = async (open: () => void) => {
        await render(
            <GestureHandlerRootView>
                <AppSheetHost />
            </GestureHandlerRootView>,
        );
        await act(async () => open());
        await wait(100);
    };

    it.each([
        ['What should Mera know?', openAddFactSheet, 'onboarding-fact', mockClean],
        ['Follow a story', openFollowSheet, 'onboarding-follow-field', mockComplete],
    ])('%s: the check hands in at once', async (_name, open, prefix, asked) => {
        await sheets(open);
        await type(prefix, 'alpha story');
        await press(`${prefix}-check`);
        await wait(50);
        expect(asked).toHaveBeenCalledTimes(1);
    });
});

describe('hand-ins that did nothing', () => {
    const sheet = async (open: () => void) => {
        await render(
            <GestureHandlerRootView>
                <AppSheetHost />
            </GestureHandlerRootView>,
        );
        await act(async () => open());
        await wait(100);
    };

    it.each(['F1', '\u95a2\u7a0e'])('a short story (%s) is offered in the reader\'s words, never followed unasked', async (words) => {
        await sheet(openFollowSheet);
        await type('onboarding-follow-field', words);
        expect(screen.queryByTestId('onboarding-follow-pick-own')).toBeNull();
        await press('onboarding-follow-field-check');
        await wait(50);
        expect(screen.getByTestId('onboarding-follow-pick-own')).toBeTruthy();
        expect(screen.queryByTestId('sheet-follow-followed')).toBeNull();
    });

    it('one Latin letter is no story: the check stays unfilled', async () => {
        await sheet(openFollowSheet);
        await type('onboarding-follow-field', 'F');
        expect(style('onboarding-follow-field-check-circle').backgroundColor).toBeUndefined();
        await press('onboarding-follow-field-check');
        expect(screen.queryByTestId('onboarding-follow-pick-own')).toBeNull();
    });

    it('a skipped fact card comes back on the check', async () => {
        mockClean.mockResolvedValue([{ statement: 'Teaches at a school', skillId: 'topics/job' }]);
        await sheet(openAddFactSheet);
        await type('onboarding-fact', 'i teach at a school');
        await press('onboarding-fact-check');
        await wait(100);
        await press('fact-choice-dismiss-0');
        expect(screen.queryByTestId('fact-choice-add-0')).toBeNull();
        await press('onboarding-fact-check');
        await wait(100);
        expect(screen.getByTestId('fact-choice-add-0')).toBeTruthy();
    });

    it.each([['the check', () => press('onboarding-fact-check')], ['Return', () => act(async () => { await fireEvent(input('onboarding-fact'), 'submitEditing', { nativeEvent: {} }); })]])(
        'a two-character fact is read by Mera on %s, not while typing',
        async (_how, handIn) => {
            mockClean.mockResolvedValue([{ statement: 'Works as a teacher', skillId: 'topics/job' }]);
            await sheet(openAddFactSheet);
            await type('onboarding-fact', '\u6559\u5e2b');
            await wait(700);
            expect(mockClean).not.toHaveBeenCalled();
            await handIn();
            await wait(100);
            expect(mockClean).toHaveBeenCalledTimes(1);
            expect(screen.getByTestId('fact-choice-option-0-0').props.accessibilityLabel).toBe('Works as a teacher');
        },
    );

    it.each(['I live in', 'a'])('Add a fact: "%s" alone leaves the check unfilled', async (words) => {
        await sheet(openAddFactSheet);
        await type('onboarding-fact', words);
        expect(style('onboarding-fact-check-circle').backgroundColor).toBeUndefined();
    });
});

it.each([false, true])('the trial buttons stop growing with the sheet text (secondary: %s)', async (secondary) => {
    await render(<TrialButton testID="t" label="Try free" secondary={secondary} onPress={jest.fn()} />);
    expect(screen.getByText('Try free').props.maxFontSizeMultiplier).toBe(1.4);
});
