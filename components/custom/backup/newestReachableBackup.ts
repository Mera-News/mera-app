// The newest backup this phone can see without asking anyone anything, for Welcome back.
// iCloud needs no sign-in; Drive is listed only where a Google sign-in already exists
// (`isAvailable` is silent; this never calls `connectGoogleDrive`). Read-only, so it is
// harmless beside a second listing from a tap on Restore. A listing cannot be cancelled and
// may block for a minute: the caller bounds the wait. Never rejects.
//
// An empty answer is not proof: on a first launch iCloud may not have synced its file list.

import { cloudProviderFor, icloudAvailable } from '@/components/custom/backup/useRestoreFlow';
import { listBackups } from '@/lib/backup/backup-service';
import type { BackupProviderId } from '@/lib/backup/backup-settings';
import { googleDriveProvider, isGoogleDriveConfigured } from '@/lib/backup/providers/google-drive';
import { createdAtFromRemoteFilename } from '@/lib/backup/remote-names';

export type ReachableBackup = { source: BackupProviderId; at: number };

async function newestIn(source: BackupProviderId, available: () => Promise<boolean> | boolean): Promise<ReachableBackup | null> {
  try {
    if (!(await available())) return null;
    for (const path of await listBackups(cloudProviderFor(source)!)) { // newest first
      const at = createdAtFromRemoteFilename(path);
      if (at !== null) return { source, at };
    }
  } catch {
    // Every error is "none".
  }
  return null;
}

export async function newestReachableBackup(cancelled: () => boolean = () => false): Promise<ReachableBackup | null> {
  const found = await Promise.all([
    newestIn('icloud', () => icloudAvailable(cancelled)),
    newestIn('google-drive', () => isGoogleDriveConfigured() && googleDriveProvider.isAvailable()),
  ]);
  return found.reduce((best, b) => (b && (!best || b.at > best.at) ? b : best), null);
}
