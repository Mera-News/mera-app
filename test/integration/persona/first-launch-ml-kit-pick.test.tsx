// On iOS an ML Kit language downloads with no Apple sheet, so the first-launch list shows the loader
// while it downloads and a retry when it fails: never the dropped pick and the "not on this phone" toast.
// The translator's probe is the faked edge; the rest is the real track.
import React from 'react';
import { Platform } from 'react-native';
import { act, fireEvent, render, screen } from '@testing-library/react-native';
import AuthScreen from '@/components/custom/auth/AuthScreen';
import { fakeModels } from './browser/fake-language-models';
import { initI18nEn } from '@/test/helpers';

let mockProbe: () => Promise<string> = () => new Promise(() => {});
jest.mock('@/lib/translation-service', () => ({
    ...jest.requireActual('@/lib/translation-service'),
    probeTranslationLanguage: () => mockProbe(),
}));
jest.mock('@/components/custom/MeraLogo', () => ({ __esModule: true, default: () => null }));
jest.mock('react-native/Libraries/Modal/Modal', () => {
    const { View } = jest.requireActual('react-native');
    return { __esModule: true, default: ({ visible, children }: { visible?: boolean; children?: React.ReactNode }) => (visible ? <View>{children}</View> : null) };
});
jest.mock('@/components/ui/gluestack-ui-provider', () => ({ GluestackUIProvider: ({ children }: { children?: React.ReactNode }) => children }));
jest.mock('@/lib/translation/language-models', () => require('./browser/fake-language-models').fakeLanguageModelsModule());
jest.mock('@/modules/mera-device-attest', () => ({ ...jest.requireActual('@/modules/mera-device-attest'), isSupported: () => Promise.resolve(false) }));

// French is the phone's language, so it is listed first (the list only renders its first rows).
jest.mock('expo-localization', () => ({ getLocales: () => [{ languageCode: 'fr', regionCode: 'FR', languageTag: 'fr-FR' }] }));

beforeAll(initI18nEn);
beforeEach(() => {
    (Platform as { OS: string }).OS = 'ios';
    fakeModels.reset();
});

it('shows the loader while an ML Kit pick downloads, then a retry (no dropped pick) when it fails', async () => {
    let fail: (outcome: string) => void = () => {};
    mockProbe = () => new Promise((r) => (fail = r));
    await render(<AuthScreen />);
    await screen.findByTestId('auth-language-stage', undefined, { timeout: 3000 });
    await fireEvent.press(screen.getByTestId('auth-language-fr'));
    expect(await screen.findByTestId('auth-language-loader')).toBeTruthy();

    await act(async () => fail('failed'));
    expect(await screen.findByTestId('auth-language-retry')).toBeTruthy();
    expect(screen.getByTestId('auth-language-failed')).toBeTruthy();
    expect(screen.queryByText(/isn't on this phone/)).toBeNull();
});
