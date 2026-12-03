// The first-launch track as AuthScreen renders it for a device with no remembered account: the
// language list, Continue in the chosen language, the disclaimer, and "I agree" as the phone
// sign-in. Real hook, auth client and DB; faked at the network edge (MSW) and the attestation SDK.
import React from 'react';
import { StyleSheet } from 'react-native';
import { act, fireEvent, render, screen, within } from '@testing-library/react-native';
import { router } from 'expo-router';
import AuthScreen from '@/components/custom/auth/AuthScreen';
import { fakeModels } from './browser/fake-language-models';
import { HttpResponse, http, initI18nEn, server } from '@/test/helpers';

// The live mark animates on reanimated shared values the test renderer does not drive.
jest.mock('@/components/custom/MeraLogo', () => ({ __esModule: true, default: () => null }));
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

jest.mock('@/lib/translation/language-models', () => require('./browser/fake-language-models').fakeLanguageModelsModule());
jest.mock('@/modules/mera-device-attest', () => ({
    ...jest.requireActual('@/modules/mera-device-attest'),
    isSupported: () => Promise.resolve(false),
}));

const DEV_SIGN_IN = '*/api/auth/device/sign-in/dev';

beforeAll(() => {
    initI18nEn();
    process.env.EXPO_PUBLIC_DEVICE_ATTEST_DEV_TOKEN = 'dev-token';
});
afterAll(() => {
    delete process.env.EXPO_PUBLIC_DEVICE_ATTEST_DEV_TOKEN;
});

async function openDisclaimer() {
    await render(<AuthScreen />);
    // A tap is always needed before Continue.
    await screen.findByTestId('auth-language-stage', undefined, { timeout: 3000 });
    expect(screen.queryByTestId('auth-language-continue')).toBeNull();
    await fireEvent.press(screen.getByTestId('auth-language-en'));
    await fireEvent.press(await screen.findByTestId('auth-language-continue'));
    // The page-language notice sits between the language pick and the disclaimer; Continue downloads nothing.
    await screen.findByTestId('auth-page-languages');
    expect(screen.queryByTestId('auth-disclaimer')).toBeNull();
    await fireEvent.press(screen.getByTestId('auth-page-languages-continue'));
    expect(fakeModels.getAllModels).not.toHaveBeenCalled();
    await screen.findByTestId('auth-disclaimer');
}

const showDisclaimerLinks = () => screen.findByTestId('consent-accept', undefined, { timeout: 4500 });

it('language tap, Continue, the disclaimer, then I agree signs the phone in', async () => {
    const posts: unknown[] = [];
    server.use(http.post(DEV_SIGN_IN, () => void posts.push(1)));

    await openDisclaimer();

    // Only the line at first (no eyebrow); the terms, links and I agree fade in after 2.5 s.
    expect(screen.getByText("Hi, I'm Mera, and I find the news that matters to you while keeping your private data on your phone.")).toBeTruthy();
    expect(screen.queryByText('DISCLAIMER')).toBeNull();
    // 28 pt on a 40 pt line: 1.4 times the size keeps every script whole.
    expect(StyleSheet.flatten(screen.getByText(/^Hi, I'm Mera/).props.style)).toMatchObject({ fontSize: 28, lineHeight: 40, fontWeight: '600' });
    expect(screen.queryByTestId('consent-accept')).toBeNull();

    await fireEvent.press(await showDisclaimerLinks());

    await act(async () => {
        await new Promise((resolve) => setTimeout(resolve, 300));
    });
    expect(posts).toHaveLength(1);
    expect(screen.getByTestId('auth-disclaimer-privacy')).toBeTruthy();
    // Two separate small lines, the phone's ID first.
    expect(screen.getByText("This phone's ID is used to keep your account safe.")).toBeTruthy();
    expect(screen.getByText('By tapping I agree, you accept the Terms of use and Privacy policy.')).toBeTruthy();
    expect(screen.queryByTestId('auth-consent-device-notice')).toBeNull();
    expect(router.replace).toHaveBeenCalledWith('/logged-in');
});

it('a failed sign-in shows the line and Try again, and the retry signs in', async () => {
    let attempts = 0;
    server.use(
        http.post(DEV_SIGN_IN, () => {
            attempts += 1;
            if (attempts === 1) return HttpResponse.json({ code: 'SERVICE_UNAVAILABLE', message: 'x' }, { status: 503 });
            return undefined;
        }),
    );
    await openDisclaimer();

    await fireEvent.press(await showDisclaimerLinks());
    expect(await screen.findByTestId('auth-device-failure')).toBeTruthy();

    await fireEvent.press(screen.getByTestId('auth-device-retry'));
    await screen.findByTestId('auth-disclaimer');
    await act(async () => {
        await new Promise((resolve) => setTimeout(resolve, 300));
    });
    expect(attempts).toBe(2);
    expect(router.replace).toHaveBeenCalledWith('/logged-in');
});

it('the language list ends above the bottom line, and its own ends fade', async () => {
    await render(<AuthScreen />);
    const list = await screen.findByTestId('auth-language-list');
    expect(within(list).queryByText('Choose your language')).toBeNull();
    expect(screen.getByText('Choose your language')).toBeTruthy();
    await fireEvent(list, 'layout', { nativeEvent: { layout: { x: 0, y: 0, width: 390, height: 600 } } });
    expect(await screen.findByTestId('auth-language-fade-top')).toBeTruthy();
    expect(screen.getByTestId('auth-language-fade-bottom')).toBeTruthy();
});

it('no language name is clipped: every row’s line height is at least 1.4 times its size', async () => {
    await render(<AuthScreen />);
    const names = await screen.findAllByTestId(/^auth-language-name-/);
    expect(names.length).toBeGreaterThan(5);
    for (const name of names) {
        const { fontSize, lineHeight } = StyleSheet.flatten(name.props.style);
        expect(lineHeight).toBeGreaterThanOrEqual(1.4 * fontSize);
    }
});
