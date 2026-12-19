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
import { backupProviderId, resetBackupSettingsMirror } from '@/lib/backup/backup-settings';
import { listBackups, runRestore } from '@/lib/backup/backup-service';
import { clearBackupKey, ensureBackupKey, getRecoveryCode } from '@/lib/backup/key-store';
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
    isGoogleDriveConfigured: () => false,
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

    it('Restore it opens the restore at the code step, restores the newest, and leaves backup off', async () => {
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
        expect(backupProviderId()).toBeNull();
        expect(screen.queryByTestId('backup-steps')).toBeNull();
    });

    it('restore stays reachable while backup is off', async () => {
        await render(<BackupSection />);
        expect(await screen.findByTestId('restore-start')).toBeTruthy();
    });
});
