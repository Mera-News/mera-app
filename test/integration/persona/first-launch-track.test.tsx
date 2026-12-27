// The first-launch track as AuthScreen renders it for a device with no remembered account: the
// language list, Continue in the chosen language, the disclaimer, and "Agree" as the phone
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
    // Straight to the disclaimer: first launch offers no page-language downloads (owner).
    expect(screen.queryByTestId('auth-page-languages')).toBeNull();
    expect(fakeModels.getAllModels).not.toHaveBeenCalled();
    await screen.findByTestId('auth-disclaimer');
    // Jest lays nothing out, so there is no film to make: after its wait the page is the finished one.
    await screen.findByTestId('consent-accept', undefined, { timeout: 4000 });
}

it('language tap, Continue, the disclaimer, then Agree signs the phone in', async () => {
    const posts: unknown[] = [];
    server.use(http.post(DEV_SIGN_IN, () => void posts.push(1)));

    await openDisclaimer();

    expect(StyleSheet.flatten(screen.getByRole('header', { name: 'Welcome to Mera News' }).props.style)).toMatchObject({ fontSize: 33, fontWeight: '700' });
    expect(screen.getByText('Protected by Mera Protocol')).toBeTruthy();
    expect(screen.getByText('Personal news, private profile')).toBeTruthy();
    expect(screen.getByRole('button', { name: 'Agree' })).toBeTruthy();
    await fireEvent.press(screen.getByRole('button', { name: /^Protected by/ }));
    await fireEvent.press(screen.getByRole('button', { name: 'Done' }));
    expect(screen.queryByText('Leaves your phone')).toBeNull();
    expect(screen.queryByTestId('welcome-film', { includeHiddenElements: true })).toBeNull();

    await fireEvent.press(screen.getByTestId('consent-accept'));

    await act(async () => {
        await new Promise((resolve) => setTimeout(resolve, 300));
    });
    expect(posts).toHaveLength(1);
    expect(screen.getByTestId('auth-disclaimer-privacy')).toBeTruthy();
    expect(screen.queryByText(/phone's ID/)).toBeNull();
    expect(screen.getByText('By tapping Agree, you accept the Terms of use and Privacy policy.')).toBeTruthy();
    expect(screen.queryByTestId('auth-consent-device-notice')).toBeNull();
    expect(router.replace).toHaveBeenCalledWith('/logged-in');
});

it('builds the welcome page under the language list, out of reach until Continue', async () => {
    await render(<AuthScreen />);
    await screen.findByTestId('auth-language-stage', undefined, { timeout: 3000 });
    await screen.findByTestId('auth-disclaimer', { includeHiddenElements: true });
    expect(screen.queryByTestId('auth-disclaimer')).toBeNull();
    expect(screen.queryByTestId('consent-accept')).toBeNull();
    await fireEvent.press(screen.getByTestId('auth-language-en'));
    await fireEvent.press(await screen.findByTestId('auth-language-continue'));
    expect(await screen.findByTestId('consent-accept', undefined, { timeout: 4000 })).toBeTruthy();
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

    await fireEvent.press(screen.getByTestId('consent-accept'));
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
