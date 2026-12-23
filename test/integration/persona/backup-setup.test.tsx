/**
 * Turning backup on, Settings > Your data > Backup. Real key store (the Map-backed keychain) and
 * real settings in the in-memory DB; faked at the edges: the cloud provider modules, the backup
 * engine (list, upload, download), the dialog and the toasts.
 *
 * B1: no control spins while nothing is in progress, and iCloud availability settles by itself.
 * B2: setup looks in the chosen place first. Backups already there are offered for restore, and a
 * new backup (new recovery code, older copies pruned) needs an explicit confirm.
 */
import { act, fireEvent, render, screen, waitFor, within } from '@testing-library/react-native';
import React from 'react';
import BackupSection from '@/components/custom/backup/BackupSection';
import * as appRestart from '@/lib/app-restart';
import { backupProviderId, resetBackupSettingsMirror, setBackupCadence, setBackupProviderId } from '@/lib/backup/backup-settings';
import { listBackups, runRestore } from '@/lib/backup/backup-service';
import { backupKeyTag } from '@/lib/backup/crypto';
import { clearBackupKey, ensureBackupKey, getBackupKey, getRecoveryCode, markRecoveryCodeConfirmed } from '@/lib/backup/key-store';
import { remoteFilenameFor } from '@/lib/backup/remote-names';
import { googleDriveProvider, isGoogleDriveConfigured } from '@/lib/backup/providers/google-drive';
import { icloudProvider } from '@/lib/backup/providers/icloud';
import { showDialog } from '@/lib/dialog';
import { initI18nEn } from '@/test/helpers';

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
jest.mock('@/lib/backup/providers/icloud', () => ({
    icloudProvider: { id: 'icloud', isAvailable: jest.fn(async () => true) },
    isICloudSupported: () => true,
}));
jest.mock('@/lib/backup/providers/google-drive', () => ({
    googleDriveProvider: { id: 'google-drive', isAvailable: jest.fn(async () => false) },
    isGoogleDriveConfigured: jest.fn(() => false),
    connectGoogleDrive: jest.fn(),
}));
jest.mock('@/lib/dialog', () => ({ showDialog: jest.fn(async () => true) }));
jest.mock('@/lib/background/backup-task', () => ({ backgroundBackupIsAvailable: async () => true }));
jest.mock('@/lib/toast-manager', () => ({
    toastManager: { showError: jest.fn(), showSuccess: jest.fn(), showInfo: jest.fn() },
}));

const BACKUP = 'mera-backup-2026-12-01T10-00-00-000Z.bin';
const spies: jest.SpyInstance[] = [];

beforeAll(initI18nEn);
beforeEach(async () => {
    resetBackupSettingsMirror();
    jest.mocked(listBackups).mockResolvedValue([]);
    jest.mocked(icloudProvider.isAvailable).mockResolvedValue(true);
    jest.mocked(showDialog).mockResolvedValue(true);
    jest.mocked(runRestore).mockResolvedValue({ rowsRestored: 3 } as never);
    jest.mocked(isGoogleDriveConfigured).mockReturnValue(false);
    jest.mocked(googleDriveProvider.isAvailable).mockResolvedValue(false);
    spies.push(jest.spyOn(appRestart, 'restartIsAvailable').mockReturnValue(false));
    spies.push(jest.spyOn(appRestart, 'restartWouldReload').mockReturnValue(false));
    await clearBackupKey();
});
afterEach(() => {
    while (spies.length) spies.pop()?.mockRestore();
});

const press = async (id: string) => {
    await act(async () => {
        fireEvent.press(screen.getByTestId(id));
    });
};
const turnOn = async () => {
    await render(<BackupSection />);
    await act(async () => {
        fireEvent(await screen.findByTestId('backup-switch'), 'valueChange', true);
    });
};
const spins = (id: string) => within(screen.getByTestId(id)).queryByLabelText('loading') !== null;

describe('Backup setup: B1, nothing spins without work', () => {
    it('the Continue under the places is not a spinner before a place is picked', async () => {
        await turnOn();
        await screen.findByTestId('backup-pick-icloud');
        expect(spins('backup-where-continue')).toBe(false);
        expect(within(screen.getByTestId('backup-where-continue')).getByText('Continue')).toBeTruthy();
    });

    it('iCloud reading unavailable right after launch turns usable on its own, with no press', async () => {
        jest.mocked(icloudProvider.isAvailable).mockResolvedValueOnce(false).mockResolvedValue(true);
        await turnOn();
        await waitFor(() => expect(screen.getByTestId('backup-pick-icloud').props.accessibilityState?.disabled).toBe(false), {
            timeout: 4000,
        });
    });
});

describe('Backup setup: B2, existing backups come first', () => {
    it('no backups there: straight on to the recovery code, then the schedule, and backup is on', async () => {
        await turnOn();
        await press('backup-pick-icloud');
        await press('backup-where-continue');

        expect(await screen.findByTestId('backup-code-saved')).toBeTruthy();
        expect(showDialog).not.toHaveBeenCalled();
        expect(await getRecoveryCode()).not.toBeNull();
        await press('backup-code-saved');
        await press('backup-code-continue');
        await press('backup-finish');
        expect(await screen.findByTestId('backup-status')).toBeTruthy();
        expect(backupProviderId()).toBe('icloud');
    });

    it('backups there: offers the newest for restore, and mints no new code', async () => {
        jest.mocked(listBackups).mockResolvedValue([BACKUP]);
        await turnOn();
        await press('backup-pick-icloud');
        await press('backup-where-continue');

        expect(await screen.findByTestId('backup-found')).toBeTruthy();
        expect(screen.getByText(/already have a backup in iCloud from (Dec 1|1 Dec)/)).toBeTruthy();
        expect(screen.getByTestId('backup-found-restore')).toBeTruthy();
        expect(screen.getByTestId('backup-found-new')).toBeTruthy();
        expect(screen.queryByTestId('backup-code-saved')).toBeNull();
        expect(await getRecoveryCode()).toBeNull();
        expect(backupProviderId()).toBeNull();
    });

    it('a new backup over existing ones needs the confirm: cancelled, nothing changes', async () => {
        jest.mocked(listBackups).mockResolvedValue([BACKUP]);
        jest.mocked(showDialog).mockResolvedValue(false);
        await turnOn();
        await press('backup-pick-icloud');
        await press('backup-where-continue');
        await press('backup-found-new');

        expect(showDialog).toHaveBeenCalledWith(expect.objectContaining({ destructive: true }));
        expect(screen.getByTestId('backup-found')).toBeTruthy();
        expect(screen.queryByTestId('backup-code-saved')).toBeNull();
        expect(await getRecoveryCode()).toBeNull();
        expect(backupProviderId()).toBeNull();
    });

    it('a new backup over existing ones, confirmed: the recovery code step follows', async () => {
        jest.mocked(listBackups).mockResolvedValue([BACKUP]);
        await turnOn();
        await press('backup-pick-icloud');
        await press('backup-where-continue');
        await press('backup-found-new');

        expect(await screen.findByTestId('backup-code-saved')).toBeTruthy();
        expect(await getRecoveryCode()).not.toBeNull();
    });

    it('Restore it opens the restore at the code step, restores the newest, and leaves backup on there', async () => {
        jest.mocked(listBackups).mockResolvedValue([BACKUP]);
        await ensureBackupKey();
        const code = (await getRecoveryCode()) as string;
        await clearBackupKey();
        await turnOn();
        await press('backup-pick-icloud');
        await press('backup-where-continue');
        await press('backup-found-restore');

        await act(async () => {
            fireEvent.changeText(await screen.findByTestId('restore-code-input'), code);
        });
        await press('restore-run');

        await waitFor(() => expect(runRestore).toHaveBeenCalledWith(icloudProvider, BACKUP, expect.any(Function)));
        await waitFor(() => expect(backupProviderId()).toBe('icloud'));
        expect(await getRecoveryCode()).toBe(code);
    });

    it('restore stays reachable while backup is off', async () => {
        await render(<BackupSection />);
        expect(await screen.findByTestId('restore-start')).toBeTruthy();
    });
});

describe('Backup setup: left before choosing how often', () => {
    it('reads off, and turning it on again goes to the schedule with the same code', async () => {
        await turnOn();
        await press('backup-pick-icloud');
        await press('backup-where-continue');
        await press('backup-code-saved');
        await press('backup-code-continue');
        const code = await getRecoveryCode();
        await screen.unmount();

        await render(<BackupSection />);
        const toggle = await screen.findByTestId('backup-switch');
        expect(toggle.props.value).toBe(false);
        expect(screen.queryByTestId('backup-status')).toBeNull();
        await act(async () => {
            fireEvent(toggle, 'valueChange', true);
        });
        await press('backup-pick-icloud');
        await press('backup-where-continue');
        await press('backup-finish');
        expect(await screen.findByTestId('backup-status')).toBeTruthy();
        expect(await getRecoveryCode()).toBe(code);
    });
});

describe('Backup setup: review fixes', () => {
    const backupOnInIcloud = async () => {
        jest.mocked(isGoogleDriveConfigured).mockReturnValue(true);
        jest.mocked(googleDriveProvider.isAvailable).mockResolvedValue(true);
        await ensureBackupKey();
        await markRecoveryCodeConfirmed();
        await setBackupProviderId('icloud');
        await setBackupCadence('daily');
        await render(<BackupSection />);
        await screen.findByTestId('backup-status');
    };
    const changePlaceToDrive = async () => {
        await press('backup-steps-where-action');
        await press('backup-pick-drive');
        await press('backup-where-continue');
    };

    it('changing the place while on, to one holding backups, asks first: cancelled, the place stays', async () => {
        await backupOnInIcloud();
        jest.mocked(listBackups).mockResolvedValue([BACKUP]);
        jest.mocked(showDialog).mockResolvedValue(false);
        await changePlaceToDrive();
        expect(showDialog).toHaveBeenCalledWith(expect.objectContaining({ destructive: true }));
        expect(backupProviderId()).toBe('icloud');
    });

    it('changing the place while on, to an empty one, saves with no question', async () => {
        await backupOnInIcloud();
        await changePlaceToDrive();
        expect(showDialog).not.toHaveBeenCalled();
        expect(backupProviderId()).toBe('google-drive');
    });

    it('after a restore, turning backup on in the same place skips the found step and the code step', async () => {
        jest.mocked(listBackups).mockResolvedValue([BACKUP]);
        await ensureBackupKey();
        const code = (await getRecoveryCode()) as string;
        await clearBackupKey();
        await render(<BackupSection />);
        await press('restore-start');
        await press('restore-pick-icloud');
        await press('restore-where-continue');
        await act(async () => {
            fireEvent.changeText(await screen.findByTestId('restore-code-input'), code);
        });
        await press('restore-run');
        await waitFor(() => expect(runRestore).toHaveBeenCalled());
        await waitFor(() => expect(screen.queryByTestId('restore-card')).toBeNull());

        jest.mocked(showDialog).mockClear(); // the restore's own Replace confirm
        await act(async () => {
            fireEvent(screen.getByTestId('backup-switch'), 'valueChange', true);
        });
        await press('backup-pick-icloud');
        await press('backup-where-continue');

        expect(screen.queryByTestId('backup-found')).toBeNull();
        expect(showDialog).not.toHaveBeenCalled();
        expect(await screen.findByTestId('backup-finish')).toBeTruthy();
        expect(await getRecoveryCode()).toBe(code);
        expect(backupProviderId()).toBe('icloud');
    });

    it('the found step has a way back to the places', async () => {
        jest.mocked(listBackups).mockResolvedValue([BACKUP]);
        await turnOn();
        await press('backup-pick-icloud');
        await press('backup-where-continue');
        await press('backup-found-other');
        expect(screen.queryByTestId('backup-found')).toBeNull();
        expect(screen.getByTestId('backup-pick-icloud')).toBeTruthy();
    });

    it('turning backup on closes an open restore card, so the two never show side by side', async () => {
        await render(<BackupSection />);
        await press('restore-start');
        expect(screen.getByTestId('restore-card')).toBeTruthy();
        await act(async () => {
            fireEvent(screen.getByTestId('backup-switch'), 'valueChange', true);
        });
        expect(screen.queryByTestId('restore-card')).toBeNull();
        expect(screen.getByTestId('backup-steps')).toBeTruthy();
    });

    it('a second tap on Start a new backup while its confirm is up asks nothing more', async () => {
        jest.mocked(listBackups).mockResolvedValue([BACKUP]);
        let answer: (ok: boolean) => void = () => {};
        jest.mocked(showDialog).mockImplementation(() => new Promise((r) => (answer = r)));
        await turnOn();
        await press('backup-pick-icloud');
        await press('backup-where-continue');
        await press('backup-found-new');
        await press('backup-found-new');
        expect(showDialog).toHaveBeenCalledTimes(1);
        await act(async () => answer(false));
    });

    it('while iCloud is still being checked it is not shown as unavailable', async () => {
        jest.mocked(icloudProvider.isAvailable).mockImplementation(() => new Promise(() => {}));
        await turnOn();
        const icloud = await screen.findByTestId('backup-pick-icloud');
        expect(icloud.props.accessibilityState?.disabled).toBeFalsy();
        expect(screen.queryByText('Sign in to iCloud on this device to use this')).toBeNull();
    });
});

describe('Backup setup: a held key is trusted only where its own backups are', () => {
    /** A backup name tagged with the key on this phone. */
    const ownBackup = async () => remoteFilenameFor(Date.UTC(2026, 11, 2, 10), backupKeyTag((await getBackupKey()) as Uint8Array));
    const OTHER_KEY = remoteFilenameFor(Date.UTC(2026, 11, 3, 10), '0123456789abcdef');
    const holdConfirmedKey = async () => {
        await ensureBackupKey();
        await markRecoveryCodeConfirmed();
    };

    it('a held key and a backup from another key there: the found step, no silent start', async () => {
        await holdConfirmedKey();
        jest.mocked(listBackups).mockResolvedValue([OTHER_KEY, await ownBackup()]);
        await turnOn();
        await press('backup-pick-icloud');
        await press('backup-where-continue');
        expect(await screen.findByTestId('backup-found')).toBeTruthy();
        expect(backupProviderId()).toBeNull();
    });

    it('a held key and an older backup with no tag there: unknown, so the found step', async () => {
        await holdConfirmedKey();
        jest.mocked(listBackups).mockResolvedValue([BACKUP]);
        await turnOn();
        await press('backup-pick-icloud');
        await press('backup-where-continue');
        expect(await screen.findByTestId('backup-found')).toBeTruthy();
        expect(backupProviderId()).toBeNull();
    });

    it('a held key and only its own backups there: straight on, nothing asked', async () => {
        await holdConfirmedKey();
        jest.mocked(listBackups).mockResolvedValue([await ownBackup()]);
        await turnOn();
        await press('backup-pick-icloud');
        await press('backup-where-continue');
        expect(await screen.findByTestId('backup-finish')).toBeTruthy();
        expect(screen.queryByTestId('backup-found')).toBeNull();
        expect(showDialog).not.toHaveBeenCalled();
        expect(backupProviderId()).toBe('icloud');
    });

    const backupOnInIcloud = async () => {
        jest.mocked(isGoogleDriveConfigured).mockReturnValue(true);
        jest.mocked(googleDriveProvider.isAvailable).mockResolvedValue(true);
        await holdConfirmedKey();
        await setBackupProviderId('icloud');
        await setBackupCadence('daily');
        await render(<BackupSection />);
        await screen.findByTestId('backup-status');
    };
    const changePlaceToDrive = async () => {
        await press('backup-steps-where-action');
        await press('backup-pick-drive');
        await press('backup-where-continue');
    };

    it('while on, switching back to a place holding only this key\'s backups asks nothing', async () => {
        await backupOnInIcloud();
        jest.mocked(listBackups).mockResolvedValue([await ownBackup()]);
        await changePlaceToDrive();
        expect(showDialog).not.toHaveBeenCalled();
        expect(backupProviderId()).toBe('google-drive');
    });

    it('while on, a place holding another key\'s backups still asks first', async () => {
        await backupOnInIcloud();
        jest.mocked(listBackups).mockResolvedValue([await ownBackup(), OTHER_KEY]);
        jest.mocked(showDialog).mockResolvedValue(false);
        await changePlaceToDrive();
        expect(showDialog).toHaveBeenCalledWith(expect.objectContaining({ destructive: true }));
        expect(backupProviderId()).toBe('icloud');
    });
});
