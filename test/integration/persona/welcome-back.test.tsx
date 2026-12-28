/**
 * Welcome back and the Backup screen share ONE restore path (useRestoreFlow). Real key store (the
 * Map-backed keychain), real settings in the in-memory DB; faked at the edges: the cloud provider
 * modules, the backup engine (download and import), the store, the restart, the router.
 */
import { act, fireEvent, render, screen, waitFor } from '@testing-library/react-native';
import { router, useLocalSearchParams } from 'expo-router';
import React from 'react';
import WelcomeBackRoute from '@/app/logged-in/welcome-back';
import BackupSection from '@/components/custom/backup/BackupSection';
import WelcomeBackScreen from '@/components/custom/onboarding/WelcomeBackScreen';
import * as appRestart from '@/lib/app-restart';
import { listBackups, runRestore } from '@/lib/backup/backup-service';
import {
    backupProviderId,
    recordBackupRun,
    resetBackupSettingsMirror,
    scheduledBackupEnabled,
    scheduledBackupIsDue,
    setBackupCadence,
    setBackupProviderId,
} from '@/lib/backup/backup-settings';
import { clearBackupKey, ensureBackupKey, getRecoveryCode, isBackupConfigured } from '@/lib/backup/key-store';
import { connectGoogleDrive, googleDriveProvider } from '@/lib/backup/providers/google-drive';
import { icloudProvider } from '@/lib/backup/providers/icloud';
import { assertPersonaOwner, persistUserPersona } from '@/lib/database/services/user-persona-service';
import { deleteSetting, getSetting, setSetting } from '@/lib/database/services/setting-service';
import { showDialog } from '@/lib/dialog';
import * as revenueCat from '@/lib/revenuecat';
import { __setReadingPlansForTests } from '@/lib/subscription/reading-plans';
import { toastManager } from '@/lib/toast-manager';
import { initI18nEn, setAppState } from '@/test/helpers';
import { personaFor } from '@/test/mock-backend/fixtures/graphql/persona';

jest.mock('react-native-keyboard-controller', () => require('react-native-keyboard-controller/jest'));
jest.mock('react-native/Libraries/Modal/Modal', () => {
    const { View } = jest.requireActual('react-native');
    return {
        __esModule: true,
        default: ({ visible, children }: { visible?: boolean; children?: React.ReactNode }) => (visible ? <View>{children}</View> : null),
    };
});
jest.mock('@/lib/backup/backup-service', () => ({
    runBackup: jest.fn(),
    runRestore: jest.fn(),
    listBackups: jest.fn(async () => []),
    verifyProviderAccess: jest.fn(async () => undefined),
}));
let mockIcloudSupported = true;
let mockDriveConfigured = false;
jest.mock('@/lib/backup/providers/icloud', () => ({
    icloudProvider: { id: 'icloud', isAvailable: jest.fn(async () => true) },
    isICloudSupported: () => mockIcloudSupported,
}));
jest.mock('@/lib/backup/providers/google-drive', () => ({
    googleDriveProvider: { id: 'google-drive', isAvailable: jest.fn(async () => false) },
    isGoogleDriveConfigured: () => mockDriveConfigured,
    connectGoogleDrive: jest.fn(),
}));
jest.mock('@/lib/dialog', () => ({ showDialog: jest.fn(async () => true) }));
jest.mock('@/lib/background/backup-task', () => ({ backgroundBackupIsAvailable: async () => true }));
jest.mock('@/lib/toast-manager', () => ({
    toastManager: { showError: jest.fn(), showSuccess: jest.fn(), showInfo: jest.fn() },
}));

const BACKUP = 'mera-backup-2026-12-01T10-00-00-000Z.bin';
const restoreRun = jest.mocked(runRestore);
let restartCalls: { reason: string; doneAtRestart: string | null }[];
let canRestart: boolean;
/** The restart is refused at call time (the app went to the background, a cooldown, a hold). */
let restartBlocked: boolean;
const spies: jest.SpyInstance[] = [];

beforeAll(initI18nEn);
beforeEach(async () => {
    restartCalls = [];
    canRestart = true;
    restartBlocked = false;
    mockIcloudSupported = true;
    mockDriveConfigured = false;
    spies.push(jest.spyOn(appRestart, 'restartIsAvailable').mockImplementation(() => canRestart));
    spies.push(jest.spyOn(appRestart, 'restartWouldReload').mockImplementation(() => canRestart && !restartBlocked));
    spies.push(jest.spyOn(appRestart, 'requestRestart').mockImplementation(async (reason) => {
        // What the relaunch will read: onboarding_done must already be on disk.
        if (restartBlocked) return; // dropped, as requestRestart drops a blocked request
        restartCalls.push({ reason, doneAtRestart: await getSetting('onboarding_done') });
        return true as never;
    }));
    jest.mocked(listBackups).mockResolvedValue([BACKUP]);
    jest.mocked(icloudProvider.isAvailable).mockResolvedValue(true);
    restoreRun.mockReset();
    restoreRun.mockResolvedValue({ rowsRestored: 12 } as never);
    await clearBackupKey();
    resetBackupSettingsMirror();
    __setReadingPlansForTests(null);
    for (const key of ['backup_cadence', 'backup_provider', 'backup_last_run_at']) await deleteSetting(key);
});
afterEach(() => {
    while (spies.length) spies.pop()?.mockRestore();
});

const press = async (id: string) => {
    await act(async () => {
        fireEvent.press(screen.getByTestId(id));
    });
};
const renderWelcome = async (plan: 'individual' | 'professional' = 'professional') => {
    await render(<WelcomeBackScreen plan={plan} />);
    await waitFor(() => expect(screen.getByTestId('welcome-back-restore').props.accessibilityState?.disabled).toBe(false));
};
/** A real recovery code that this phone's keychain does not hold. */
const outsideCode = async () => {
    await ensureBackupKey();
    const code = (await getRecoveryCode()) as string;
    await clearBackupKey();
    return code;
};

describe('Welcome back', () => {
    it('names the plan the account pays for', async () => {
        await renderWelcome('professional');
        expect(screen.getByText('Welcome back to Mera News Professional')).toBeTruthy();
        expect(screen.getByTestId('welcome-back-fresh')).toBeTruthy();
    });

    it('a key that survived in the keychain restores at once, writes onboarding_done, then restarts', async () => {
        await ensureBackupKey();
        await renderWelcome();
        await press('welcome-back-restore');

        await waitFor(() => expect(restartCalls).toEqual([{ reason: 'restore', doneAtRestart: 'true' }]));
        expect(restoreRun).toHaveBeenCalledWith(icloudProvider, BACKUP, expect.any(Function));
        expect(screen.queryByTestId('welcome-back-code-input')).toBeNull();
        // A log out wiped the What's new mark; a returning reader is not shown it again.
        expect(await getSetting('whats_new_seen')).toBe('1.5.2');
        // Nothing on the phone to replace yet: no confirm.
        expect(showDialog).not.toHaveBeenCalled();
    });

    it('no key on the phone: asks for the recovery code, then restores', async () => {
        const code = await outsideCode();
        await renderWelcome();
        await press('welcome-back-restore');

        await act(async () => {
            fireEvent.changeText(screen.getByTestId('welcome-back-code-input'), code);
        });
        await press('welcome-back-code-run');

        await waitFor(() => expect(restartCalls).toEqual([{ reason: 'restore', doneAtRestart: 'true' }]));
        expect(await getRecoveryCode()).toBe(code);
    });

    it('a stored key that cannot open the newest backup asks for the code, with no error', async () => {
        await ensureBackupKey();
        restoreRun.mockRejectedValueOnce(Object.assign(new Error('wrong key'), { reason: 'wrong-key' }));
        await renderWelcome();
        await press('welcome-back-restore');

        expect(await screen.findByTestId('welcome-back-code-input')).toBeTruthy();
        expect(toastManager.showError).not.toHaveBeenCalled();
        expect(restartCalls).toEqual([]);
        expect(await getSetting('onboarding_done')).toBeNull();
    });

    it('no backup found: says so and keeps both buttons', async () => {
        jest.mocked(listBackups).mockResolvedValue([]);
        await renderWelcome();
        await press('welcome-back-restore');

        expect(toastManager.showInfo).toHaveBeenCalledWith(expect.stringMatching(/^No backups found here/));
        expect(screen.getByTestId('welcome-back-restore')).toBeTruthy();
        expect(screen.getByTestId('welcome-back-fresh')).toBeTruthy();
        expect(restoreRun).not.toHaveBeenCalled();
    });

    it('Set up from scratch opens the wizard', async () => {
        await renderWelcome();
        await press('welcome-back-fresh');
        expect(router.replace).toHaveBeenCalledWith('/logged-in/onboarding');
    });

    it('a build that cannot restart hands the reader to the launch gate, which now opens the app', async () => {
        canRestart = false;
        await ensureBackupKey();
        await renderWelcome();
        await press('welcome-back-restore');

        await waitFor(() => expect(router.replace).toHaveBeenCalledWith('/logged-in'));
        expect(await getSetting('onboarding_done')).toBe('true');
    });

    it('iCloud unavailable right after launch is asked again before the button turns on', async () => {
        jest.mocked(icloudProvider.isAvailable).mockResolvedValueOnce(false).mockResolvedValue(true);
        await render(<WelcomeBackScreen plan="individual" />);
        await waitFor(() => expect(screen.getByTestId('welcome-back-restore').props.accessibilityState?.disabled).toBe(false), {
            timeout: 4000,
        });
        // The mount check, its retry, and the screen's own backup lookup.
        expect(icloudProvider.isAvailable).toHaveBeenCalledTimes(3);
    });

    it('a restored persona from the old account is re-owned before the restart, so the gate finds nothing foreign', async () => {
        // iOS reinstall: this sign-in minted a NEW account; the backup came from the old one.
        await setSetting('cached_user_id', 'new-account');
        restoreRun.mockImplementation(async () => {
            await persistUserPersona('old-account', personaFor(Date.now()));
            return { rowsRestored: 12 } as never;
        });
        await ensureBackupKey();
        let foreignAtRestart: boolean | null = null;
        jest.mocked(appRestart.requestRestart).mockImplementation(async (reason) => {
            foreignAtRestart = await assertPersonaOwner('new-account');
            restartCalls.push({ reason, doneAtRestart: await getSetting('onboarding_done') });
        });
        await renderWelcome();
        await press('welcome-back-restore');

        await waitFor(() => expect(restartCalls).toEqual([{ reason: 'restore', doneAtRestart: 'true' }]));
        expect(foreignAtRestart).toBe(false);
    });

    it('a restart refused at that moment (app in the background) opens the app now and restarts at the next return', async () => {
        restartBlocked = true;
        await ensureBackupKey();
        await renderWelcome();
        await press('welcome-back-restore');

        await waitFor(() => expect(router.replace).toHaveBeenCalledWith('/logged-in'));
        expect(await getSetting('onboarding_done')).toBe('true');
        expect(restartCalls).toEqual([]);

        restartBlocked = false;
        await act(async () => {
            setAppState('background');
            setAppState('active');
        });
        await waitFor(() => expect(restartCalls).toEqual([{ reason: 'restore', doneAtRestart: 'true' }]));
    });

    it('a double tap on Restore runs one restore', async () => {
        await ensureBackupKey();
        let finish = () => {};
        restoreRun.mockImplementation(() => new Promise((r) => {
            finish = () => r({ rowsRestored: 1 } as never);
        }));
        await renderWelcome();
        await act(async () => {
            fireEvent.press(screen.getByTestId('welcome-back-restore'));
            fireEvent.press(screen.getByTestId('welcome-back-restore'));
        });
        await waitFor(() => expect(restoreRun).toHaveBeenCalledTimes(1));
        await act(async () => {
            await new Promise((r) => setTimeout(r, 50));
        });
        expect(restoreRun).toHaveBeenCalledTimes(1);
        await act(async () => finish());
        await waitFor(() => expect(restartCalls).toHaveLength(1));
    });

    it('iCloud still settling after the mount check is asked again on the press', async () => {
        jest.mocked(icloudProvider.isAvailable)
            .mockResolvedValueOnce(false)
            .mockResolvedValueOnce(false)
            .mockResolvedValueOnce(false)
            .mockResolvedValue(true);
        await ensureBackupKey();
        await render(<WelcomeBackScreen plan="individual" />);
        await waitFor(() => expect(screen.getByTestId('welcome-back-restore').props.accessibilityState?.disabled).toBe(false), {
            timeout: 4000,
        });
        await press('welcome-back-restore');

        await waitFor(() => expect(restoreRun).toHaveBeenCalledWith(icloudProvider, BACKUP, expect.any(Function)));
    }, 10000);

    it('Android: Drive is the one choice, connects on the press, then restores', async () => {
        mockIcloudSupported = false;
        mockDriveConfigured = true;
        jest.mocked(connectGoogleDrive).mockResolvedValue({ ok: true } as never);
        await ensureBackupKey();
        await renderWelcome();
        await press('welcome-back-restore');

        await waitFor(() => expect(restartCalls).toEqual([{ reason: 'restore', doneAtRestart: 'true' }]));
        expect(connectGoogleDrive).toHaveBeenCalled();
        expect(restoreRun).toHaveBeenCalledWith(googleDriveProvider, BACKUP, expect.any(Function));
    });

    it('Android: a cancelled Drive sign-in is a choice, no error, both buttons stay', async () => {
        mockIcloudSupported = false;
        mockDriveConfigured = true;
        jest.mocked(connectGoogleDrive).mockResolvedValue({ ok: false, reason: 'cancelled' } as never);
        await renderWelcome();
        await press('welcome-back-restore');

        await waitFor(() => expect(connectGoogleDrive).toHaveBeenCalled());
        expect(toastManager.showError).not.toHaveBeenCalled();
        expect(restoreRun).not.toHaveBeenCalled();
        expect(screen.getByTestId('welcome-back-restore')).toBeTruthy();
        expect(screen.getByTestId('welcome-back-fresh')).toBeTruthy();
    });

    it('Android already signed in: the late lookup never overlaps the first silent check', async () => {
        mockIcloudSupported = false;
        mockDriveConfigured = true;
        // As the library behaves: a second silent sign-in rejects the one still running.
        let pending: ((ok: boolean) => void) | null = null;
        jest.mocked(googleDriveProvider.isAvailable).mockImplementation(
            () =>
                new Promise((resolve) => {
                    pending?.(false);
                    pending = resolve;
                    setTimeout(() => {
                        if (pending === resolve) pending = null;
                        resolve(true);
                    }, 10);
                }),
        );
        jest.mocked(connectGoogleDrive).mockResolvedValue({ ok: false, reason: 'cancelled' } as never);
        await ensureBackupKey();
        await renderWelcome();
        expect(await screen.findByText('December 1, 2026')).toBeTruthy();
        await press('welcome-back-restore');

        await waitFor(() => expect(restartCalls).toHaveLength(1));
        expect(connectGoogleDrive).not.toHaveBeenCalled();
        jest.mocked(googleDriveProvider.isAvailable).mockResolvedValue(false);
    });

    it('blocks the automatic update reload while open, never the restore restart', async () => {
        await renderWelcome();
        expect(appRestart.activeHolds('ota')).toContain('welcome-back');
        expect(appRestart.activeHolds('restore')).not.toContain('welcome-back');
    });
});

const AT = Date.parse('2026-12-22T10:00:00.000Z');
const FOUND = { source: 'icloud' as const, at: AT };
const SIZES = { starter: 10, individual: 30, professional: 90 };
/** The store's active entitlement, or nothing. */
const storeSays = (id: string | null, over: object = {}) =>
    spies.push(
        jest.spyOn(revenueCat, 'getCustomerInfoSafe').mockResolvedValue(
            (id ? { entitlements: { active: { [id]: { identifier: id, expirationDate: '2027-01-14T12:00:00Z', willRenew: true, ...over } } } } : null) as never,
        ),
    );
const card = (name: string) => screen.queryByTestId(`welcome-back-card-${name}`);

describe('Welcome back cards', () => {
    it('plan and backup: reading, renewal date and backup date', async () => {
        __setReadingPlansForTests(SIZES);
        storeSays('professional');
        await render(<WelcomeBackScreen plan="professional" backup={FOUND} />);
        expect(screen.getByText('Welcome back to Mera News Professional')).toBeTruthy();
        expect(await screen.findByText('January 14, 2027')).toBeTruthy();
        expect(screen.getByText('Renews on')).toBeTruthy();
        expect(screen.getByText('Reading each day')).toBeTruthy();
        expect(screen.getByText('Mera News Individual')).toBeTruthy();
        expect(screen.getByText('Mera News Professional')).toBeTruthy();
        expect(screen.getByText('Backup')).toBeTruthy();
        expect(screen.getByText('December 22, 2026')).toBeTruthy();
    });

    it('a plan that will not renew expires; Individual is compared with Free', async () => {
        __setReadingPlansForTests(SIZES);
        storeSays('individual', { willRenew: false });
        await render(<WelcomeBackScreen plan="individual" />);
        expect(await screen.findByText('Expires on')).toBeTruthy();
        expect(screen.getByText('Free')).toBeTruthy();
        expect(screen.getByText('Mera News Individual')).toBeTruthy();
    });

    it('no date and no reading sizes leave their cards out', async () => {
        storeSays(null);
        jest.mocked(listBackups).mockResolvedValue([]);
        await renderWelcome();
        expect(card('reading')).toBeNull();
        expect(card('renewal')).toBeNull();
        expect(card('backup')).toBeNull();
    });

    it('backup only: no plan name anywhere, the backup card alone', async () => {
        __setReadingPlansForTests(SIZES);
        storeSays('individual');
        await render(<WelcomeBackScreen plan={null} backup={FOUND} />);
        expect(screen.getByText('Welcome back to Mera News')).toBeTruthy();
        expect(card('backup')).toBeTruthy();
        expect(card('reading')).toBeNull();
        expect(card('renewal')).toBeNull();
        expect(screen.queryByText(/Individual|Professional|Free/)).toBeNull();
    });

    it('the route does not turn a missing plan into Individual', async () => {
        jest.mocked(useLocalSearchParams).mockReturnValue({ backupSource: 'icloud', backupAt: String(AT) });
        await render(<WelcomeBackRoute />);
        expect(screen.getByText('Welcome back to Mera News')).toBeTruthy();
        expect(screen.getByText('December 22, 2026')).toBeTruthy();
        jest.mocked(useLocalSearchParams).mockReturnValue({});
    });

    it('a found backup skips the place question', async () => {
        mockDriveConfigured = true;
        await ensureBackupKey();
        await render(<WelcomeBackScreen plan={null} backup={FOUND} />);
        await waitFor(() => expect(screen.getByTestId('welcome-back-restore').props.accessibilityState?.disabled).toBe(false));
        await press('welcome-back-restore');
        expect(screen.queryByTestId('welcome-back-pick-icloud')).toBeNull();
        await waitFor(() => expect(restoreRun).toHaveBeenCalledWith(icloudProvider, BACKUP, expect.any(Function)));
    });

    it('a backup found after the screen opened adds its card', async () => {
        let release = (_: readonly string[]) => {};
        jest.mocked(listBackups).mockReturnValue(new Promise((r) => { release = r; }));
        await renderWelcome();
        expect(card('backup')).toBeNull();
        await act(async () => release([BACKUP]));
        expect(await screen.findByText('December 1, 2026')).toBeTruthy();
    });

    it('the cards give way while the code is typed; logo and title stay', async () => {
        await outsideCode();
        await render(<WelcomeBackScreen plan={null} backup={FOUND} />);
        await waitFor(() => expect(screen.getByTestId('welcome-back-restore').props.accessibilityState?.disabled).toBe(false));
        await press('welcome-back-restore');
        expect(await screen.findByTestId('welcome-back-code-input')).toBeTruthy();
        expect(card('backup')).toBeNull();
        expect(screen.getByText('Welcome back to Mera News')).toBeTruthy();
    });
});

describe('a finished restore leaves backup on', () => {
    /** What the relaunch reads: the rows on disk when the restart is asked for. */
    const restoreAndRead = async () => {
        let atRestart: (string | null)[] = [];
        jest.mocked(appRestart.requestRestart).mockImplementation(async (reason) => {
            atRestart = [await getSetting('backup_provider'), await getSetting('backup_cadence')];
            restartCalls.push({ reason, doneAtRestart: null });
        });
        await renderWelcome();
        await press('welcome-back-restore');
        await waitFor(() => expect(restartCalls).toHaveLength(1));
        return atRestart;
    };

    /** The restore writes the backup's own schedule row before it ends or throws. */
    const restoresDaily = (end: object | Error) =>
        restoreRun.mockImplementation(async () => {
            await setSetting('backup_cadence', 'daily');
            if (end instanceof Error) throw end;
            return { rowsRestored: 12, ...end } as never;
        });

    it('in the place it came from, every day when the backup does not say how often, due at once', async () => {
        await ensureBackupKey();
        expect(await isBackupConfigured()).toBe(false);

        expect(await restoreAndRead()).toEqual(['icloud', 'daily']);
        expect(await isBackupConfigured()).toBe(true);
        expect(scheduledBackupIsDue(Date.now())).toBe(true);
    });

    it.each(['weekly', 'manual'])('keeps the schedule the backup carried: %s', async (cadence) => {
        restoreRun.mockImplementation(async () => {
            await setSetting('backup_cadence', cadence);
            return { rowsRestored: 12 } as never;
        });
        await ensureBackupKey();
        expect(await restoreAndRead()).toEqual(['icloud', cadence]);
        expect(await isBackupConfigured()).toBe(true);
    });

    it('a backup from a newer app, restored with parts left out, is never replaced on a schedule', async () => {
        restoresDaily({ fromNewerSchema: true });
        await ensureBackupKey();
        expect(await restoreAndRead()).toEqual([null, 'off']);
        expect(scheduledBackupEnabled()).toBe(false);
    });

    it('the same where backup was turned off: it stays off', async () => {
        restoresDaily({ fromNewerSchema: true });
        await ensureBackupKey();
        await setBackupProviderId('icloud');
        await setBackupCadence('off');
        expect(await restoreAndRead()).toEqual(['icloud', 'off']);
    });

    it('the same on a phone already backing up every day: by hand only from then on', async () => {
        restoreRun.mockResolvedValue({ rowsRestored: 12, fromNewerSchema: true } as never);
        await ensureBackupKey();
        await setBackupProviderId('icloud');
        await setBackupCadence('daily');
        expect(await restoreAndRead()).toEqual(['icloud', 'manual']);
        expect(scheduledBackupEnabled()).toBe(false);
    });

    it('a phone that backed up somewhere else is due at once in the new place', async () => {
        await ensureBackupKey();
        await setBackupProviderId('google-drive');
        await recordBackupRun(Date.now());
        expect(await restoreAndRead()).toEqual(['icloud', 'daily']);
        expect(scheduledBackupIsDue(Date.now())).toBe(true);
        expect(await getSetting('backup_last_run_at')).toBeNull();
    });

    it('a restore that fails turns nothing on', async () => {
        restoreRun.mockRejectedValue(new Error('offline'));
        await ensureBackupKey();
        await renderWelcome();
        await press('welcome-back-restore');
        await waitFor(() => expect(toastManager.showError).toHaveBeenCalled());
        expect(backupProviderId()).toBeNull();
        expect(await isBackupConfigured()).toBe(false);
    });

    it('a restore that fails after writing the settings leaves backup off where it was off', async () => {
        restoresDaily(new Error('late'));
        await ensureBackupKey();
        await setBackupProviderId('icloud');
        await setBackupCadence('off');
        await renderWelcome();
        await press('welcome-back-restore');
        await waitFor(() => expect(toastManager.showError).toHaveBeenCalled());
        await waitFor(async () => expect(await getSetting('backup_cadence')).toBe('off'));
    });

    it('with no restart, the Backup screen shows backup on', async () => {
        canRestart = false;
        const code = await outsideCode();
        await render(<BackupSection />);
        await press((await screen.findByTestId('restore-start')).props.testID);
        await press('restore-pick-icloud');
        await press('restore-where-continue');
        await act(async () => {
            fireEvent.changeText(await screen.findByTestId('restore-code-input'), code);
        });
        await press('restore-run');
        expect(await screen.findByText('Backing up to iCloud')).toBeTruthy();
    });
});

describe('Backup screen restore, through the same path', () => {
    it('finds the newest backup, adopts the code, confirms, restores and restarts', async () => {
        const code = await outsideCode();
        await render(<BackupSection />);
        await screen.findByTestId('restore-start');
        await press('restore-start');
        await press('restore-pick-icloud');
        await press('restore-where-continue');

        await act(async () => {
            fireEvent.changeText(await screen.findByTestId('restore-code-input'), code);
        });
        await press('restore-run');

        await waitFor(() => expect(restartCalls.map((c) => c.reason)).toEqual(['restore']));
        expect(showDialog).toHaveBeenCalled();
        expect(restoreRun).toHaveBeenCalledWith(icloudProvider, BACKUP, expect.any(Function));
        // The Backup screen restores the data only: the onboarding row is not its business.
        expect(restartCalls[0].doneAtRestart).toBeNull();
    });
});
