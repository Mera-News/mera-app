// Settings > Help > Share Mera News: after Rate, shares the website link, no referral.
import { fireEvent, render, screen } from '@testing-library/react-native';
import React from 'react';
import { Share } from 'react-native';

import AppPreferencesTab from '@/components/custom/config-mera/AppPreferencesTab';
import { WEBSITE_URL } from '@/lib/config/branding';
import { useSubscriptionStore } from '@/lib/stores/subscription-store';
import { initI18nEn } from '@/test/helpers';

jest.mock('@/components/custom/config-mera/SettingsUsageCard', () => () => null);
jest.mock('@/components/custom/config-mera/useAppPreferences', () => ({
    useAppPreferences: () => ({
        supportBusy: false,
        openSupport: jest.fn(),
        appLanguage: 'en',
        processingMode: 'Cloud',
        lockEnabled: false,
        confirmDeleteAccount: jest.fn(),
        confirmLogout: jest.fn(),
        devMode: false,
        setDeveloperMode: jest.fn(),
        onVersionTap: jest.fn(),
        refreshOnFocus: () => undefined,
        backupOn: false,
        textStep: 0,
        faqOpening: false,
        openFaq: jest.fn(),
    }),
}));

beforeAll(initI18nEn);

it('has a Share Mera News row right after Rate that shares the site link', async () => {
    const share = jest.spyOn(Share, 'share').mockResolvedValue({ action: 'sharedAction' } as never);
    await render(<AppPreferencesTab />);
    const ids = screen.getAllByTestId(/^settings-row-/).map((n) => n.props.testID as string);
    expect(ids.indexOf('settings-row-share')).toBe(ids.indexOf('settings-row-rate') + 1);
    expect(screen.getByText('Share Mera News')).toBeTruthy();
    await fireEvent.press(screen.getByTestId('settings-row-share'));
    expect(share).toHaveBeenCalledWith({ message: WEBSITE_URL });
});

it('a plan bought in another store is never called an App Store plan', async () => {
    const id = 'mera-news-individual-plan';
    useSubscriptionStore.setState({ customerInfo: { entitlements: { active: { [id]: { identifier: id, store: 'PLAY_STORE' } } } } as never });
    await render(<AppPreferencesTab />);
    expect(screen.getByText(/billed through the store where you bought it/)).toBeTruthy();
    expect(screen.getByText(/keeps running until you cancel it where you bought it/)).toBeTruthy();
    expect(screen.queryByText(/App Store|Apple/)).toBeNull();
    useSubscriptionStore.getState().reset();
});
