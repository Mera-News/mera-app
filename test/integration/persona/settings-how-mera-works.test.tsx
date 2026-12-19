// Settings > How Mera works: one Help row that opens the tutorials; and the Developer group's Export
// reading history. The settings hook is faked (its account and support wiring is not this seam).
import { act, fireEvent, render, screen } from '@testing-library/react-native';
import React from 'react';

import AppPreferencesTab from '@/components/custom/config-mera/AppPreferencesTab';
import { initI18nEn } from '@/test/helpers';

// The RN Modal, with iOS's onDismiss once it hides (the explainer opens Learn more after it).
jest.mock('react-native/Libraries/Modal/Modal', () => {
    const { View } = jest.requireActual('react-native');
    const R = jest.requireActual('react');
    const Modal = ({ visible, children, onDismiss }: { visible: boolean; children: unknown; onDismiss?: () => void }) => {
        const was = R.useRef(visible);
        R.useEffect(() => {
            if (was.current && !visible) onDismiss?.();
            was.current = visible;
        }, [visible, onDismiss]);
        return visible ? <View>{children}</View> : null;
    };
    return { __esModule: true, default: Modal };
});
jest.mock('@/components/custom/config-mera/SettingsUsageCard', () => () => null);
let mockDevMode = false;
jest.mock('@/components/custom/config-mera/useAppPreferences', () => ({
    useAppPreferences: () => ({
        supportBusy: false,
        openSupport: jest.fn(),
        appLanguage: 'en',
        processingMode: 'Cloud',
        lockEnabled: false,
        confirmDeleteAccount: jest.fn(),
        confirmLogout: jest.fn(),
        devMode: mockDevMode,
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
const mockPush = jest.fn();
beforeEach(() => {
    mockDevMode = false;
    mockPush.mockClear();
    (jest.requireMock('expo-router').useRouter as jest.Mock).mockReturnValue({ push: mockPush });
});

describe('Settings > How Mera works', () => {
    it('is one row that opens the tutorials, with no per-page rows (owner)', async () => {
        await render(<AppPreferencesTab />);
        const row = screen.getByTestId('settings-row-tutorials');
        expect(screen.getByText('How Mera works')).toBeTruthy();
        expect(screen.queryByTestId('settings-group-how')).toBeNull();
        expect(screen.queryAllByTestId(/^settings-row-explainer-/)).toHaveLength(0);
        await act(async () => {
            fireEvent.press(row);
        });
        expect(mockPush).toHaveBeenCalledWith('/tutorials');
    });
});

describe('Settings > Developer', () => {
    it('holds Export reading history, not the on-device data screen, and only in developer mode', async () => {
        const first = await render(<AppPreferencesTab />);
        expect(screen.queryByTestId('settings-row-export-history')).toBeNull();
        first.unmount();

        mockDevMode = true;
        await render(<AppPreferencesTab />);
        expect(screen.getByTestId('settings-row-export-history')).toBeTruthy();
        expect(screen.queryByTestId('settings-row-observability')).toBeNull();
    });
});
