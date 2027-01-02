// The ONE restore path, shared by the Backup screen (`useBackupSection`) and the
// Welcome back screen: where the backup is, the newest one there, the recovery
// code, then the restore and the restart. A finished restore leaves backup ON, in
// the place it came from and as often as before (owner): nobody goes back to turn it on.
//
// Welcome back adds three things through options, nothing else differs:
// `trustStoredKey` (a key that survived the reinstall in the keychain is tried
// before the code is asked for; the importer refuses a wrong key before it
// touches any data), `confirm: false` (nothing on the phone to replace yet) and
// `beforeRestart` (writes onboarding_done so the relaunch lands in the app).

import { Q } from '@nozbe/watermelondb';
import { useCallback, useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { AppState } from 'react-native';

import {
  BACKUP_CADENCE_KEY,
  backupCadence,
  backupProviderId,
  setBackupCadence,
  setBackupProviderId,
  type BackupProviderId,
} from '@/lib/backup/backup-settings';
import { listBackups, runRestore, verifyProviderAccess } from '@/lib/backup/backup-service';
import { adoptRecoveryCode, getBackupKey, markRecoveryCodeConfirmed } from '@/lib/backup/key-store';
import { connectGoogleDrive, googleDriveProvider, type DriveConnectResult } from '@/lib/backup/providers/google-drive';
import { icloudProvider, isICloudSupported } from '@/lib/backup/providers/icloud';
import { backupKeyTag } from '@/lib/backup/crypto';
import { createdAtFromRemoteFilename } from '@/lib/backup/remote-names';
import type { BackupProvider } from '@/lib/backup/types';
import { requestRestart, restartIsAvailable, restartWouldReload } from '@/lib/app-restart';
import database from '@/lib/database';
import { loadFeedMetadata, persistFeedMetadata } from '@/lib/database/services/article-suggestion-lifecycle';
import { deleteSetting, getSetting, setSetting } from '@/lib/database/services/setting-service';
import { showDialog } from '@/lib/dialog';
import logger from '@/lib/logger';
import { AppScheduler } from '@/lib/scheduler/AppScheduler';
import { useSchedulerStore } from '@/lib/scheduler/scheduler-store';
import { useForYouStore } from '@/lib/stores/for-you-store';
import { useUserStore } from '@/lib/stores/user-store';
import { reloadMeraAiOff } from '@/lib/subscription/use-mera-ai';
import { toastManager } from '@/lib/toast-manager';

export type RestoreStep = 'idle' | 'where' | 'code' | 'restoring';
export type FoundBackup = { source: BackupProviderId; path: string; at: number | null };

export function cloudProviderFor(id: BackupProviderId): BackupProvider | null {
  if (id === 'icloud') return icloudProvider;
  if (id === 'google-drive') return googleDriveProvider;
  return null;
}

/** iCloud can say unavailable for a moment after a cold launch: asked this many times, this far apart. */
export const ICLOUD_TRIES = 3;
export const ICLOUD_RETRY_MS = 1_000;

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

/** iCloud availability with the cold-launch retry; shared by the Backup screen and Welcome back. */
export async function icloudAvailable(cancelled: () => boolean = () => false): Promise<boolean> {
  if (!isICloudSupported()) return false;
  for (let i = 0; i < ICLOUD_TRIES; i++) {
    if (i > 0) await sleep(ICLOUD_RETRY_MS);
    if (cancelled()) return false;
    if (await icloudProvider.isAvailable().catch(() => false)) return true;
  }
  return false;
}

/** Connect (if needed) and prove the credential really works, so a Drive
 *  scope problem surfaces as an error and never as "no backups". */
export function useReachProvider(driveReady: boolean, setDriveReady: (ready: boolean) => void) {
  const { t } = useTranslation();
  const tRef = useRef(t);
  tRef.current = t;

  const reportDriveFailure = useCallback((result: Exclude<DriveConnectResult, { ok: true }>) => {
    if (result.reason === 'cancelled') return; // a choice, not an error
    const key =
      result.reason === 'play-services'
        ? 'backup.drivePlayServices'
        : result.reason === 'misconfigured'
          ? 'backup.driveMisconfigured'
          : 'backup.driveFailed';
    const detail = 'detail' in result ? result.detail : '';
    if (detail) {
      logger.captureException(new Error(`Drive connect failed: ${detail}`), {
        tags: { screen: 'backup', action: 'connect-drive', reason: result.reason },
      });
    }
    toastManager.showError(
      tRef.current('backup.driveFailedTitle'),
      __DEV__ && detail ? `${tRef.current(key)} (${detail})` : tRef.current(key),
    );
  }, []);

  return useCallback(
    async (id: BackupProviderId): Promise<BackupProvider | null> => {
      if (id === 'google-drive' && !driveReady) {
        const result = await connectGoogleDrive();
        if (!result.ok) {
          reportDriveFailure(result);
          return null;
        }
        setDriveReady(true);
      }
      const cloud = cloudProviderFor(id);
      if (cloud) await verifyProviderAccess(cloud);
      return cloud;
    },
    [driveReady, setDriveReady, reportDriveFailure],
  );
}

/** A refusal that means "this key does not open that backup", raised before any data is touched. */
function isKeyRefusal(err: unknown): boolean {
  const reason = (err as { reason?: string } | null)?.reason;
  return reason === 'wrong-key' || reason === 'no-key';
}

/**
 * The backup's persona row carries the account that made it. After an iOS reinstall this
 * sign-in is a NEW account, and the gate reads a foreign `user_personas` row as evidence of
 * a cross-user leak and wipes everything just restored. The row is rebuilt from the server
 * (`fetchUserPersona`), so a foreign one is dropped; the gate's check stays as it is.
 */
async function dropForeignPersona(): Promise<void> {
  const me = await getSetting('cached_user_id');
  await database.write(async () => {
    const col = database.get('user_personas');
    const rows = await (me ? col.query(Q.where('user_id', Q.notEq(me))) : col.query()).fetch();
    if (rows.length > 0) await database.batch(rows.map((r) => r.prepareDestroyPermanently()));
  });
}

const SYNC_WAIT_MS = 10_000;

/** A sync that was already running writes both notes back when it ends, so wait for it, but not for
 *  ever. Returns its end if it outlasted the wait; boxed, or the `await` would wait for that too. */
async function waitForFeedSync(): Promise<{ ended: Promise<void> } | null> {
  const running = () => useSchedulerStore.getState().isRunning('feed-sync');
  if (!running()) return null;
  const ended = new Promise<void>((resolve) => {
    const unsubscribe = useSchedulerStore.subscribe(() => {
      if (running()) return;
      unsubscribe();
      resolve();
    });
  });
  let timer: ReturnType<typeof setTimeout> | undefined;
  await Promise.race([ended, new Promise<void>((resolve) => { timer = setTimeout(resolve, SYNC_WAIT_MS); })]);
  clearTimeout(timer);
  return running() ? { ended } : null;
}

/** This phone's own "a run finished" and "synced just now" notes outlive a restore: with them the restored,
 *  empty Feed reads as final and waits out the sync interval. The store too: it rewrites the row whole. */
async function forgetFeedRun(): Promise<void> {
  useForYouStore.setState({ lastProcessingRunFinishedAt: null });
  const meta = await loadFeedMetadata();
  if (meta) await persistFeedMetadata({ ...meta, lastProcessingRunFinishedAt: null });
  await deleteSetting('scheduler_last_run_feed-sync');
}

/** requestRestart drops a refused request (app in the background, cooldown, a hold): ask again at the next return. */
function restartOnNextReturn(): void {
  // shortcut: one retry; a return that is still refused leaves the stores stale until the next restart.
  const sub = AppState.addEventListener('change', (state) => {
    if (state !== 'active') return;
    sub.remove();
    void requestRestart('restore');
  });
}

/** Settings row `<key tag>:<file name>`: the backup last restored on this phone, so setup knows an
 *  older untagged name there is this key's own. In no backup allowlist, so a backup never carries it. */
const RESTORED_BACKUP_KEY = 'backup_restored_from';

const fileName = (path: string) => path.slice(path.lastIndexOf('/') + 1);

async function recordRestored(path: string): Promise<void> {
  const key = await getBackupKey();
  if (key) await setSetting(RESTORED_BACKUP_KEY, `${backupKeyTag(key)}:${fileName(path)}`);
}

/** True when `path` is the backup last restored here with the key whose tag is `heldTag`. */
export async function wasRestoredWith(path: string, heldTag: string): Promise<boolean> {
  return (await getSetting(RESTORED_BACKUP_KEY)) === `${heldTag}:${fileName(path)}`;
}

/** Backup on, with the key that just opened this backup. The schedule comes from the backup itself;
 *  one written before backups carried it, or a phone where backup was off, gets every day. */
async function turnBackupOn(source: BackupProviderId): Promise<void> {
  const before = await getSetting(BACKUP_CADENCE_KEY);
  // Only an acknowledged code ever uploads, so the key that opened this one has been written down.
  await markRecoveryCodeConfirmed();
  await setBackupProviderId(source);
  await setBackupCadence(before === 'weekly' || before === 'manual' ? before : 'daily');
}

/** The backup came from a newer app, so what this version does not know was left out. Backing that up on
 *  a schedule would replace the complete copies: backup stays off, or on by hand where it was already on. */
async function holdSchedule(): Promise<void> {
  // From memory: the row already holds the schedule the backup carried.
  await setBackupCadence(backupProviderId() && backupCadence() !== 'off' ? 'manual' : 'off');
}

export function useRestoreFlow(opts: {
  reachProvider: (id: BackupProviderId) => Promise<BackupProvider | null>;
  setBusy: (busy: string | null) => void;
  fail: (err: unknown, where: string) => void;
  trustStoredKey?: boolean;
  confirm?: boolean;
  beforeRestart?: () => Promise<void>;
  /** The data is back and backup is on, for a screen that shows it when no restart follows. */
  onRestored?: () => void;
  /** No reload now (an inert build, or refused at that moment); default: a toast saying to reopen the app. */
  onNoRestart?: () => void;
}) {
  const { t } = useTranslation();
  const tRef = useRef(t);
  tRef.current = t;
  // Callers pass fresh closures each render; the callbacks below read the latest.
  const optsRef = useRef(opts);
  optsRef.current = opts;

  const [rstep, setRstep] = useState<RestoreStep>('idle');
  const [rsource, setRsource] = useState<BackupProviderId | null>(null);
  const [found, setFound] = useState<FoundBackup | null>(null);
  const [typedCode, setTypedCode] = useState('');
  const [restored, setRestored] = useState(0);
  // One look-or-restore at a time: two would share the scratch file and the tables.
  const inFlight = useRef(false);

  /** Runs the restore with the key in the keychain. False when it did not finish. */
  const run = useCallback(async (target: FoundBackup, quietOnKeyRefusal: boolean): Promise<boolean> => {
    const { fail, beforeRestart, onNoRestart } = optsRef.current;
    const cloud = cloudProviderFor(target.source);
    if (!cloud) return false;
    setRestored(0);
    setRstep('restoring');
    try {
      // The backup carries the reader's Mera AI switch: in force before any sync, also when the restore fails late.
      const result = await runRestore(cloud, target.path, (p) => setRestored(p.rowsRestored)).finally(reloadMeraAiOff);
      toastManager.showSuccess(
        tRef.current('backup.restoredTitle'),
        tRef.current('backup.restoredDescription', { count: result.rowsRestored }),
      );
      setFound(null);
      try {
        await recordRestored(target.path);
      } catch (err) {
        // Costs only a question at the next setup in this place, never data.
        logger.captureException(err, { tags: { screen: 'backup', action: 'record-restored' } });
      }
      try {
        await (result.fromNewerSchema ? holdSchedule() : turnBackupOn(target.source));
      } catch (err) {
        // The data is back; the Backup screen shows backup off and can turn it on.
        logger.captureException(err, { tags: { screen: 'backup', action: 'turn-on-after-restore' } });
      }
      try {
        await dropForeignPersona();
      } catch (err) {
        logger.captureException(err, { tags: { screen: 'backup', action: 'drop-foreign-persona' } });
      }
      const forget = () =>
        forgetFeedRun().catch((err) =>
          // The data is back; the next sync writes both notes again.
          logger.captureException(err, { tags: { screen: 'backup', action: 'forget-feed-run' } }),
        );
      const lateSync = await waitForFeedSync();
      await forget();
      // Outlasted the wait: clear again when it does end. A reload first kills it, which is as good.
      const clearedAgain = lateSync?.ended.then(forget);
      if (beforeRestart) {
        try {
          await beforeRestart();
        } catch (err) {
          // The data is back; a missed row costs the wizard on relaunch, never data.
          logger.captureException(err, { tags: { screen: 'backup', action: 'before-restart' } });
        }
      }
      // RELOAD rather than re-hydrate: the restore replaced rows under every
      // store. Through the one restart authority. Checked in the same tick as the
      // call, so a true answer is the reload; the screen stays on 'restoring'.
      if (restartWouldReload('restore')) {
        await requestRestart('restore');
        return true;
      }
      if (restartIsAvailable()) restartOnNextReturn();
      // The scheduler still holds the old sync time in memory. With no persona loaded a run can only fail.
      const sync = () => {
        if (!useUserStore.getState().userPersona) return;
        void AppScheduler.trigger('feed-sync', undefined, { bypassDebounce: true }).catch((err) =>
          logger.captureException(err, { tags: { screen: 'backup', action: 'sync-after-restore' } }),
        );
      };
      sync();
      // A sync still running answers 'busy' above, so ask again once it is over.
      void clearedAgain?.then(sync);
      setRstep('idle');
      optsRef.current.onRestored?.();
      if (onNoRestart) onNoRestart();
      else toastManager.showSuccess(tRef.current('backup.restoredTitle'), tRef.current('backup.restartNeeded'));
      return true;
    } catch (err) {
      // A late failure may already have written the backup's schedule: put this phone's own back.
      await setBackupCadence(backupCadence()).catch(() => {});
      if (!(quietOnKeyRefusal && isKeyRefusal(err))) fail(err, 'run-restore');
      setRstep('code');
      return false;
    }
  }, []);

  const lookForBackup = useCallback(
    async (source?: BackupProviderId) => {
      const id = source ?? rsource;
      if (!id || inFlight.current) return;
      inFlight.current = true;
      const { reachProvider, setBusy, fail, trustStoredKey } = optsRef.current;
      try {
        let target: FoundBackup;
        let storedKey = false;
        try {
          setBusy('list');
          const cloud = await reachProvider(id);
          if (!cloud) return;
          const paths = await listBackups(cloud); // newest first
          if (paths.length === 0) {
            toastManager.showInfo(tRef.current('backup.restoreEmpty'));
            return;
          }
          target = { source: id, path: paths[0], at: createdAtFromRemoteFilename(paths[0]) };
          setFound(target);
          // A key that survived a reinstall may already open it: ask for the code only when it does not.
          // Decided before busy clears, so no control turns back on in between.
          storedKey = !!trustStoredKey && !!(await getBackupKey().catch(() => null));
          if (storedKey) setRstep('restoring');
        } catch (err) {
          fail(err, 'choose-source');
          return;
        } finally {
          setBusy(null);
        }
        if (storedKey) await run(target, true);
        else setRstep('code');
      } finally {
        inFlight.current = false;
      }
    },
    [rsource, run],
  );

  const restoreWithCode = async (target: FoundBackup) => {
    const { setBusy, fail, confirm = true } = optsRef.current;
    try {
      setBusy('adopt');
      // Crockford already forgives case, hyphens and I/L/O, so a refusal really
      // means the code is wrong.
      const ok = await adoptRecoveryCode(typedCode);
      if (!ok) {
        toastManager.showError(tRef.current('backup.codeWrongTitle'), tRef.current('backup.codeWrong'));
        return;
      }
    } catch (err) {
      fail(err, 'adopt-code');
      return;
    } finally {
      setBusy(null);
    }
    if (confirm) {
      const confirmed = await showDialog({
        title: tRef.current('backup.restoreConfirmTitle'),
        body: tRef.current('backup.restoreConfirmDescription'),
        confirmLabel: tRef.current('backup.restoreConfirmAction'),
        cancelLabel: tRef.current('common.cancel'),
        destructive: true,
      });
      if (!confirmed) return;
    }
    // Cleared first: the typed code holds a hard restart hold that would block the restart.
    setTypedCode('');
    await run(target, false);
  };

  const restore = useCallback(async () => {
    const target = found;
    if (!target || !cloudProviderFor(target.source) || inFlight.current) return;
    inFlight.current = true;
    try {
      await restoreWithCode(target);
    } finally {
      inFlight.current = false;
    }
  // restoreWithCode is rebuilt with typedCode; listed through it.
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [found, typedCode, run]);

  return {
    rstep,
    setRstep,
    rsource,
    setRsource,
    found,
    setFound,
    typedCode,
    setTypedCode,
    restored,
    lookForBackup,
    restore,
  };
}
