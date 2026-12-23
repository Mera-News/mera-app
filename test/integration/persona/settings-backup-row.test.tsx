// Settings' "Your data" row follows backup as it changes (restore, turn on, turn off, focus),
// with the Backup screen's own rule. Real hook, settings rows and key store.
import { act, renderHook, waitFor } from '@testing-library/react-native';

import { useAppPreferences } from '@/components/custom/config-mera/useAppPreferences';
import {
    hydrateBackupSettings,
    resetBackupSettingsMirror,
    setBackupCadence,
    setBackupProviderId,
} from '@/lib/backup/backup-settings';
import { clearBackupKey, ensureBackupKey, markRecoveryCodeConfirmed } from '@/lib/backup/key-store';
import { setSetting } from '@/lib/database/services/setting-service';

jest.mock('@/lib/background/backup-task', () => ({ syncBackupTaskRegistration: jest.fn(async () => undefined) }));

beforeEach(async () => {
    await clearBackupKey();
    resetBackupSettingsMirror();
});

const turnOn = async () => {
    await ensureBackupKey();
    await setBackupProviderId('icloud');
    await markRecoveryCodeConfirmed();
    await setBackupCadence('daily');
};

it('turned on, then off, with no focus event', async () => {
    const { result } = await renderHook(() => useAppPreferences());
    await waitFor(() => expect(result.current.backupOn).toBe(false));
    await act(turnOn);
    await waitFor(() => expect(result.current.backupOn).toBe(true));
    // The Backup screen's own order: the schedule first, then the key.
    await act(async () => {
        await setBackupCadence('off');
        await clearBackupKey();
    });
    await waitFor(() => expect(result.current.backupOn).toBe(false));
});

it('drawn before the settings were loaded', async () => {
    await ensureBackupKey();
    await markRecoveryCodeConfirmed();
    await setSetting('backup_provider', 'icloud');
    await setSetting('backup_cadence', 'daily');
    const { result } = await renderHook(() => useAppPreferences());
    await waitFor(() => expect(result.current.backupOn).toBe(false));
    await act(hydrateBackupSettings);
    await waitFor(() => expect(result.current.backupOn).toBe(true));
});

it('reads again on return to the screen, and needs the key', async () => {
    await turnOn();
    const { result } = await renderHook(() => useAppPreferences());
    await waitFor(() => expect(result.current.backupOn).toBe(true));
    const { secureStore } = require('@/lib/utils/secure-store-adapter');
    const { BACKUP_KEY_ITEM } = require('@/lib/backup/key-store');
    await secureStore.deleteItemAsync(BACKUP_KEY_ITEM); // gone without anyone being told
    await act(async () => result.current.refreshOnFocus());
    await waitFor(() => expect(result.current.backupOn).toBe(false));
});

it('a logout wipe clears it', async () => {
    await turnOn();
    const { result } = await renderHook(() => useAppPreferences());
    await waitFor(() => expect(result.current.backupOn).toBe(true));
    const { platform } = require('@/lib/platform');
    await act(async () => platform('test').resetHostState());
    await waitFor(() => expect(result.current.backupOn).toBe(false));
});
