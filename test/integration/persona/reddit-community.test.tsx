// "Ask on Reddit" sits in both support menus for every plan (owner). The Reddit app opens through its
// own scheme; without it, the in-app browser shows the page.
import { act, fireEvent, render, screen, waitFor } from '@testing-library/react-native';
import * as WebBrowser from 'expo-web-browser';
import React from 'react';
import { Linking, Pressable } from 'react-native';
import { useArticleMenu } from '@/components/custom/cards/use-article-menu';
import AppPreferencesTab from '@/components/custom/config-mera/AppPreferencesTab';
import { useToast } from '@/components/ui/toast';
import { useSubscriptionStore } from '@/lib/stores/subscription-store';
import { toastManager } from '@/lib/toast-manager';
import { initI18nEn } from '@/test/helpers';

jest.mock('@/components/custom/config-mera/SettingsUsageCard', () => () => null);
jest.mock('@/components/custom/config-mera/useAppPreferences', () => ({
    useAppPreferences: () => ({
        supportBusy: false, openSupport: jest.fn(), appLanguage: 'en', processingMode: 'Cloud', lockEnabled: false,
        confirmDeleteAccount: jest.fn(), confirmLogout: jest.fn(), devMode: false, setDeveloperMode: jest.fn(),
        onVersionTap: jest.fn(), refreshOnFocus: () => undefined, backupOn: false, textStep: 0,
        faqOpening: false, openFaq: jest.fn(),
    }),
}));
jest.mock('react-native/Libraries/Modal/Modal', () => {
    const { View } = jest.requireActual('react-native');
    return { __esModule: true, default: ({ visible, children }: { visible?: boolean; children?: React.ReactNode }) => (visible ? <View>{children}</View> : null) };
});
jest.mock('react-native-reanimated', () => {
    const actual = jest.requireActual('react-native-reanimated/mock');
    return { ...actual, __esModule: true, default: actual.default ?? actual, useReducedMotion: () => true };
});
jest.mock('react-native-safe-area-context', () => ({
    ...jest.requireActual('react-native-safe-area-context/jest/mock').default,
    useSafeAreaInsets: () => ({ top: 47, bottom: 34, left: 0, right: 0 }),
    initialWindowMetrics: { insets: { top: 47, bottom: 34, left: 0, right: 0 }, frame: { x: 0, y: 0, width: 390, height: 844 } },
}));

const APP = 'reddit://www.reddit.com/r/meranews/';
const WEB = 'https://www.reddit.com/r/meranews/';
let openURL: jest.SpyInstance;
let browser: jest.SpyInstance;

beforeAll(initI18nEn, 60_000);
beforeEach(() => {
    openURL = jest.spyOn(Linking, 'openURL').mockResolvedValue(true as never);
    browser = jest.spyOn(WebBrowser, 'openBrowserAsync').mockResolvedValue({ type: 'dismiss' } as never);
});
afterEach(() => jest.restoreAllMocks());

function Card() {
    const toast = useToast();
    toastManager.setToastInstance(toast);
    const menu = useArticleMenu({ subject: { origin: 'article', surface: 'detail', articleId: 'a1', title: 'T' } as never });
    return (
        <>
            <Pressable testID="open-menu" onPress={() => menu.open()} />
            {menu.element}
        </>
    );
}
const press = async (id: string) => {
    await waitFor(() => expect(screen.getByTestId(id)).toBeTruthy());
    await act(async () => { fireEvent.press(screen.getByTestId(id)); });
};

describe.each(['none', 'professional'])('on the %s tier', (serverTier) => {
    beforeEach(() => useSubscriptionStore.setState({ serverTier } as never));

    it('Settings offers it right after Talk to support and opens the Reddit app', async () => {
        await render(<AppPreferencesTab />);
        const ids = screen.getAllByTestId(/^settings-row-/).map((n) => n.props.testID as string);
        expect(ids.indexOf('settings-row-reddit')).toBe(ids.indexOf('settings-row-support') + 1);
        const row = screen.getByTestId('settings-row-reddit');
        expect(row.props.accessibilityLabel).toBe('Ask on Reddit, r/meranews');
        await press('settings-row-reddit');
        expect(openURL).toHaveBeenCalledWith(APP);
        expect(browser).not.toHaveBeenCalled();
    });

    it('the article menu offers it and falls back to the in-app page', async () => {
        openURL.mockRejectedValue(new Error('no app'));
        await render(<Card />);
        await press('open-menu');
        // This build has no Intercom keys: no plan is promised a live chat the list lacks.
        expect(screen.getByText('Report a bug, Reddit, FAQ, tutorial')).toBeTruthy();
        await press('menu-support');
        expect(screen.getByText('r/meranews')).toBeTruthy();
        await press('menu-reddit');
        await waitFor(() => expect(browser).toHaveBeenCalledWith(WEB, expect.anything()));
    });
});
