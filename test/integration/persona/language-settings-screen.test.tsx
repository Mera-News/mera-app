// Settings > Language wears the first-launch list (big native names, the current one in ink) and keeps
// its own switch: a tap applies at once, Back and the list lock while a language gets ready, the banner
// shows while Apple's sheet would be up, and Cancel is the way out. Real switch hook, translation
// service, store and DB; the native translator (expo-translate-text) and the clock are the only fakes.
import React from 'react';
import { StyleSheet } from 'react-native';
import { act, fireEvent, render, screen } from '@testing-library/react-native';

import { initI18nEn, setAppState, useFakeClock } from '@/test/helpers';
import LanguageSettingsScreen from '@/components/custom/config-mera/LanguageSettingsScreen';
import { getLocales } from 'expo-localization';
import i18n from '@/lib/i18n';
import { useAppLanguageStore } from '@/lib/stores/app-language-store';
import { COLORS } from '@/lib/theme/tokens';
import { __resetTranslationStateForTests } from '@/lib/translation-service';

jest.mock('react-native/Libraries/Modal/Modal', () => {
    const { View } = jest.requireActual('react-native');
    return {
        __esModule: true,
        default: ({ visible, children }: { visible?: boolean; children?: React.ReactNode }) =>
            visible ? <View>{children}</View> : null,
    };
});
jest.mock('@/components/ui/gluestack-ui-provider', () => ({
    GluestackUIProvider: ({ children }: { children?: React.ReactNode }) => children,
}));

const mockOnTranslateTask: jest.Mock = jest.requireMock('expo-translate-text').onTranslateTask;
// Every native call hangs, standing in for Apple's sheet being up.
const nativeAnswers: ((v: { translatedTexts: string }) => void)[] = [];

const flushQueue = async () => {
    for (let i = 0; i < 20; i++) await new Promise((r) => setImmediate(r));
};

beforeAll(() => initI18nEn());
beforeEach(async () => {
    useFakeClock('2026-12-03T10:00:00Z');
    __resetTranslationStateForTests();
    nativeAnswers.length = 0;
    mockOnTranslateTask.mockReset();
    mockOnTranslateTask.mockImplementation(() => new Promise((resolve) => nativeAnswers.push(resolve)));
    setAppState('active');
    useAppLanguageStore.setState({ appLanguage: 'en' });
    await i18n.changeLanguage('en');
});

const color = (code: string) => StyleSheet.flatten(screen.getByTestId(`language-option-name-${code}`).props.style).color;

it('shows the current language picked, and tapping it does nothing', async () => {
    const onBack = jest.fn();
    await render(<LanguageSettingsScreen onBack={onBack} />);

    expect(screen.getByTestId('language-option-en').props.accessibilityState).toMatchObject({ checked: true });
    const other = screen.getAllByTestId(/^language-option-name-/).find((n) => n.props.testID !== 'language-option-name-en');
    expect(other).toBeTruthy();
    expect(color('en')).not.toBe(StyleSheet.flatten(other!.props.style).color);
    expect(screen.getByTestId('language-phone-guide')).toBeTruthy();

    await fireEvent.press(screen.getByTestId('language-option-en'));
    await act(flushQueue);
    expect(nativeAnswers).toHaveLength(0);

    await fireEvent.press(screen.getByTestId('language-back'));
    expect(onBack).toHaveBeenCalledTimes(1);
});

it('a pick locks Back, shows the banner (the Apple sheet, zh-TW on iOS) and Cancel, and Cancel leaves the language as it was', async () => {
    const onBack = jest.fn();
    // Phone languages lead the list, which keeps Traditional Chinese inside the rendered window.
    jest.mocked(getLocales).mockReturnValue([{ languageTag: 'zh-Hant-TW' }] as never);
    await render(<LanguageSettingsScreen onBack={onBack} />);

    await fireEvent.press(screen.getByTestId('language-option-zh-Hant'));
    await act(flushQueue);
    expect(nativeAnswers).toHaveLength(1);

    // The picked name moves to French while it gets ready; Back is locked and the guide gives way to Cancel.
    expect(screen.getByTestId('language-option-zh-Hant').props.accessibilityState).toMatchObject({ checked: true });
    expect(screen.queryByTestId('language-phone-guide')).toBeNull();
    await fireEvent.press(screen.getByTestId('language-back'));
    expect(onBack).not.toHaveBeenCalled();
    await act(() => jest.advanceTimersByTime(400));
    expect(screen.getByTestId('language-banner')).toBeTruthy();

    await fireEvent.press(screen.getByTestId('language-switch-cancel'));
    await act(flushQueue);
    expect(useAppLanguageStore.getState().appLanguage).toBe('en');
    expect(screen.queryByTestId('language-switch-cancel')).toBeNull();
    // The banner follows Apple's sheet, not the switch: it leaves when the native call ends.
    expect(screen.getByTestId('language-banner')).toBeTruthy();
    await act(async () => {
        nativeAnswers[0]({ translatedTexts: 'bonjour' });
        await flushQueue();
    });
    expect(screen.queryByTestId('language-banner')).toBeNull();
    expect(useAppLanguageStore.getState().appLanguage).toBe('en');
    expect(screen.getByTestId('language-option-en').props.accessibilityState).toMatchObject({ checked: true });
    expect(color('en')).toBe(COLORS.dark.ink);
});

it('opened from onboarding, the phone-language guide line is not shown', async () => {
    await render(<LanguageSettingsScreen onBack={jest.fn()} showPhoneGuide={false} />);
    expect(screen.getByTestId('language-option-en')).toBeTruthy();
    expect(screen.queryByTestId('language-phone-guide')).toBeNull();
});
