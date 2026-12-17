// Settings > How Mera works: Tutorials, then one row per page explainer (the only door to them), each
// opening the explainer card; and the Developer group's Export reading history. The settings hook is
// faked (its account and support wiring is not this seam); the registry and the card are real.
import { act, fireEvent, render, screen } from '@testing-library/react-native';
import React from 'react';

import AppPreferencesTab from '@/components/custom/config-mera/AppPreferencesTab';
import { PAGE_META } from '@/components/custom/nav/page-registry';
import { openTutorial } from '@/components/custom/tutorials/open-tutorial';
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
jest.mock('@/components/custom/tutorials/open-tutorial', () => ({ openTutorial: jest.fn() }));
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

const explainerPages = Object.entries(PAGE_META).filter(([, m]) => m.explainer);

beforeAll(initI18nEn);
beforeEach(() => {
    mockDevMode = false;
});

describe('Settings > How Mera works', () => {
    it('lists Tutorials, then one row per page explainer', async () => {
        await render(<AppPreferencesTab />);
        expect(screen.getByTestId('settings-group-how')).toBeTruthy();
        expect(screen.getByTestId('settings-row-tutorials')).toBeTruthy();
        expect(explainerPages.length).toBeGreaterThan(0);
        for (const [id] of explainerPages) expect(screen.getByTestId(`settings-row-explainer-${id}`)).toBeTruthy();
        expect(screen.queryAllByTestId(/^settings-row-explainer-/)).toHaveLength(explainerPages.length);
    });

    it("a row opens its page's explainer; Got it closes it; Learn more opens the chapter after it closes", async () => {
        await render(<AppPreferencesTab />);
        expect(screen.queryByTestId('page-explainer')).toBeNull();

        await act(async () => {
            fireEvent.press(screen.getByTestId('settings-row-explainer-feed'));
        });
        expect(screen.getByText(/News picked for you from the facts Mera knows about you/)).toBeTruthy();
        await act(async () => {
            fireEvent.press(screen.getByTestId('page-explainer-close'));
        });
        expect(screen.queryByText(/News picked for you from the facts/)).toBeNull();
        expect(openTutorial).not.toHaveBeenCalled();

        await act(async () => {
            fireEvent.press(screen.getByTestId('settings-row-explainer-feed'));
        });
        await act(async () => {
            fireEvent.press(screen.getByTestId('page-explainer-learn-more'));
        });
        expect(screen.queryByText(/News picked for you from the facts/)).toBeNull();
        expect(openTutorial).toHaveBeenCalledWith('feed', undefined);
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
