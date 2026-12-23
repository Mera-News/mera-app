import { useFocusEffect } from 'expo-router';
import { useCallback, useEffect, useRef, useState } from 'react';
import { AppState, Share } from 'react-native';
import { useTranslation } from 'react-i18next';

import {
  backupCadence,
  backupLastFailedAt,
  backupLastRunAt,
  backupProviderId,
  hydrateBackupSettings,
  recordBackupFailure,
  recordBackupRun,
  setBackupCadence,
  setBackupProviderId,
  type BackupProviderId,
} from '@/lib/backup/backup-settings';
import { listBackups, runBackup } from '@/lib/backup/backup-service';
import {
  clearBackupKey,
  ensureBackupKey,
  getBackupKey,
  getRecoveryCode,
  isBackupConfigured,
  isRecoveryCodeConfirmed,
  markRecoveryCodeConfirmed,
} from '@/lib/backup/key-store';
import { googleDriveProvider, isGoogleDriveConfigured } from '@/lib/backup/providers/google-drive';
import { backupKeyTag } from '@/lib/backup/crypto';
import { createdAtFromRemoteFilename, keyTagFromRemoteFilename } from '@/lib/backup/remote-names';
import { backgroundBackupIsAvailable } from '@/lib/background/backup-task';
import type { BackupCadence, BackupProvider } from '@/lib/backup/types';
import { showDialog } from '@/lib/dialog';
import { hapticSuccess } from '@/lib/haptics';
import logger from '@/lib/logger';
import { toastManager } from '@/lib/toast-manager';
import {
  cloudProviderFor,
  icloudAvailable,
  useReachProvider,
  useRestoreFlow,
  wasRestoredWith,
  type FoundBackup,
  type RestoreStep,
} from './useRestoreFlow';

type BackupState = 'loading' | 'off' | 'setup' | 'on';
// Where comes first: setup looks there for backups already made before it mints a key.
type BackupStep = 'where' | 'code' | 'when';

/** Backups not written by the confirmed key on this phone, newest first. An untagged (older) name
 *  counts as foreign unless it is the one restored here with that key: nothing else says which key wrote it. */
async function foreignBackups(paths: readonly string[]): Promise<string[]> {
  const key = (await isRecoveryCodeConfirmed()) ? await getBackupKey() : null;
  if (!key) return [...paths];
  const held = backupKeyTag(key);
  const foreign: string[] = [];
  for (const p of paths) {
    if (keyTagFromRemoteFilename(p) !== held && !(await wasRestoredWith(p, held))) foreign.push(p);
  }
  return foreign;
}

// The settings mirror is a module read the React Compiler would cache forever,
// so the screen reads this snapshot from state, re-taken by refresh().
function readSettings() {
  return {
    providerId: backupProviderId(),
    cadence: backupCadence(),
    lastRunAt: backupLastRunAt(),
    lastFailedAt: backupLastFailedAt(),
  };
}

export function useBackupSection({ autoOpenRecover }: { autoOpenRecover: boolean }) {
  const { t } = useTranslation();
  const tRef = useRef(t);
  tRef.current = t;

  // ── backup state ──────────────────────────────────────────────────────────
  const [state, setState] = useState<BackupState>('loading');
  const [step, setStep] = useState<BackupStep>('where');
  /** Backups already in the place picked during setup: offered for restore before a new key. */
  const [existing, setExisting] = useState<FoundBackup | null>(null);
  /** A folded step reopened from the on state ("Change"). */
  const [editing, setEditing] = useState<'where' | 'when' | null>(null);
  const [code, setCode] = useState<string | null>(null);
  const [codeSaved, setCodeSaved] = useState(false);
  const [pickedProvider, setPickedProvider] = useState<BackupProviderId | null>(null);
  const [pickedCadence, setPickedCadence] = useState<Exclude<BackupCadence, 'off'>>('daily');
  const [busy, setBusy] = useState<string | null>(null);
  /** null while the check (with its cold-launch retries) is still running. */
  const [icloudReady, setIcloudReady] = useState<boolean | null>(null);
  const [driveReady, setDriveReady] = useState(false);
  const [bgAvailable, setBgAvailable] = useState(true);
  const [showCode, setShowCode] = useState(false);
  const [earned, setEarned] = useState(false);
  // Newest backup in the cloud, for a device that never stamped one itself.
  const [cloudLastAt, setCloudLastAt] = useState<number | null>(null);
  const [version, setVersion] = useState(0);
  const [settings, setSettings] = useState(readSettings);
  const refresh = useCallback(() => {
    setSettings(readSettings());
    setVersion((v) => v + 1);
  }, []);

  // A scheduled run stamps the mirror while this screen stays mounted behind the app or another tab.
  const rereadSettings = useCallback(() => setSettings(readSettings()), []);
  useFocusEffect(rereadSettings);
  useEffect(() => {
    const sub = AppState.addEventListener('change', (next) => {
      if (next === 'active') rereadSettings();
    });
    return () => sub.remove();
  }, [rereadSettings]);

  const fail = useCallback((err: unknown, where: string) => {
    logger.captureException(err, { tags: { screen: 'backup', action: where } });
    toastManager.showError(tRef.current('backup.errorTitle'), tRef.current('backup.errorDescription'));
  }, []);

  // Provider availability is a RUNTIME question, re-asked on every entry:
  // iCloud reports unavailable for a window right after launch.
  useEffect(() => {
    let cancelled = false;
    void (async () => {
      try {
        await hydrateBackupSettings();
        if (!cancelled) setSettings(readSettings());
        // Settles on its own, retries included, without holding the rest of the load.
        void icloudAvailable(() => cancelled).then((ic) => {
          if (!cancelled) setIcloudReady(ic);
        });
        const [gd, bg] = await Promise.all([
          isGoogleDriveConfigured() ? googleDriveProvider.isAvailable() : Promise.resolve(false),
          backgroundBackupIsAvailable(),
        ]);
        if (cancelled) return;
        setDriveReady(gd);
        setBgAvailable(bg);
        const configured = await isBackupConfigured();
        if (cancelled) return;
        setState((prev) => (prev === 'setup' && !configured ? prev : configured ? 'on' : 'off'));
        const id = backupProviderId();
        const cloud = id ? cloudProviderFor(id) : null;
        if (configured && cloud && backupLastRunAt() === null) {
          listBackups(cloud)
            .then((paths) => {
              if (cancelled) return;
              setCloudLastAt(paths.map(createdAtFromRemoteFilename).find((ms) => ms !== null) ?? null);
            })
            .catch(() => {});
        }
      } catch (err) {
        if (!cancelled) {
          fail(err, 'load');
          setState('off');
        }
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [fail, version]);

  const reachProvider = useReachProvider(driveReady, setDriveReady);

  // ── restore (the one path, shared with Welcome back) ─────────────────────
  const {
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
  } = useRestoreFlow({ reachProvider, setBusy, fail, onRestored: refresh });

  // ── backup actions ────────────────────────────────────────────────────────
  // No key yet: the place is picked and looked in first (confirmProvider).
  const turnOn = useCallback(() => {
    setCodeSaved(false);
    setPickedProvider(null);
    setExisting(null);
    setStep('where');
    setState('setup');
  }, []);

  const turnOff = useCallback(async () => {
    const ok = await showDialog({
      title: tRef.current('backup.turnOff'),
      body: tRef.current('backup.turnOffConfirm'),
      confirmLabel: tRef.current('backup.turnOffAction'),
      cancelLabel: tRef.current('common.cancel'),
      destructive: true,
    });
    if (!ok) return;
    try {
      setBusy('off');
      await setBackupCadence('off');
      // The key goes too. Copies already saved stay where they are and stay
      // readable only with the written-down code.
      await clearBackupKey();
      setEditing(null);
      setState('off');
      refresh();
    } catch (err) {
      // The cadence write may have landed before the key step failed.
      rereadSettings();
      fail(err, 'turn-off');
    } finally {
      setBusy(null);
    }
  }, [fail, refresh, rereadSettings]);

  const onSwitch = (on: boolean) => {
    if (busy || rstep === 'restoring') return;
    if (on) {
      // Setup and an open restore never show side by side.
      setRstep('idle');
      setFound(null);
      setTypedCode('');
      turnOn();
    }
    else if (state === 'on') void turnOff();
    else {
      // Setup not finished: nothing runs yet, so off is just leaving it.
      setState('off');
      refresh();
    }
  };

  const acknowledgeCode = useCallback(async () => {
    try {
      await markRecoveryCodeConfirmed();
      setStep('when');
    } catch (err) {
      fail(err, 'acknowledge-code');
    }
  }, [fail]);

  /** Setup past the place: the key (idempotent, so a key already here is kept), then the code step,
   *  skipped when the reader already holds this key's code (a restore adopted it). */
  const startNewBackup = useCallback(
    async (id: BackupProviderId) => {
      setCode(await ensureBackupKey());
      setCodeSaved(false);
      await setBackupProviderId(id);
      setExisting(null);
      rereadSettings();
      setStep((await isRecoveryCodeConfirmed()) ? 'when' : 'code');
    },
    [rereadSettings],
  );

  const confirmStartNew = useCallback(async (source: BackupProviderId) => {
    const place = tRef.current(source === 'icloud' ? 'backup.icloud' : 'backup.drive');
    return showDialog({
      title: tRef.current('backup.startNewConfirmTitle'),
      body: tRef.current('backup.startNewConfirm', { provider: place }),
      confirmLabel: tRef.current('backup.startNewAction'),
      cancelLabel: tRef.current('common.cancel'),
      destructive: true,
    });
  }, []);

  const confirmProvider = useCallback(async () => {
    const id = pickedProvider;
    if (!id) return;
    try {
      setBusy(id);
      const cloud = await reachProvider(id);
      if (!cloud) return; // reported (or cancelled)
      const paths = await listBackups(cloud); // newest first
      if (state === 'on') {
        // Runs to the new place prune it to the newest three, so another key's backups there go.
        // This key's own (a switch back) stay readable and need no question.
        const foreign = await foreignBackups(paths);
        if (id !== settings.providerId && foreign.length > 0 && !(await confirmStartNew(id))) return;
        await setBackupProviderId(id);
        setEditing(null);
        refresh();
        return;
      }
      // Backups written by the key the reader holds (after a restore, the key of the backup just
      // restored) stay readable. Any other key's, or an older untagged one, would be pruned
      // (newest three kept) and is unknown: the reader decides first.
      const foreign = await foreignBackups(paths);
      if (foreign.length > 0) {
        setExisting({ source: id, path: foreign[0], at: createdAtFromRemoteFilename(foreign[0]) });
        return;
      }
      await startNewBackup(id);
    } catch (err) {
      fail(err, 'choose-provider');
    } finally {
      setBusy(null);
    }
  }, [pickedProvider, reachProvider, state, settings.providerId, fail, refresh, startNewBackup, confirmStartNew]);

  const confirming = useRef(false);
  /** "Start a new backup" over existing ones: only after an explicit, destructive confirm. */
  const confirmNewBackup = useCallback(async () => {
    const target = existing;
    if (!target || confirming.current) return;
    // A ref, not busy: a second tap lands before the first render, and two confirms could mint two keys.
    confirming.current = true;
    try {
      if (!(await confirmStartNew(target.source))) return;
      setBusy('new');
      await startNewBackup(target.source);
    } catch (err) {
      fail(err, 'begin-setup');
    } finally {
      confirming.current = false;
      setBusy(null);
    }
  }, [existing, startNewBackup, confirmStartNew, fail]);

  const finishCadence = useCallback(async () => {
    try {
      await setBackupCadence(pickedCadence);
      const firstTime = state !== 'on';
      setEditing(null);
      setState('on');
      if (firstTime) {
        void hapticSuccess();
        setEarned(true);
      }
      refresh();
    } catch (err) {
      fail(err, 'choose-cadence');
    }
  }, [pickedCadence, state, fail, refresh]);

  const backUpNow = useCallback(async () => {
    const id = backupProviderId();
    if (!id) return;
    try {
      setBusy('run');
      const result = await runBackup(cloudProviderFor(id) as BackupProvider);
      const rows = result.header.tables.reduce((n, tb) => n + tb.rows, 0);
      toastManager.showSuccess(tRef.current('backup.doneTitle'), tRef.current('backup.doneDescription', { count: rows }));
      // Its own catch: the upload DID happen; a failed stamp must not read as
      // a failed backup.
      try {
        await recordBackupRun(result.header.createdAt ?? Date.now());
      } catch (err) {
        logger.captureException(err, { tags: { screen: 'backup', action: 'stamp-run' } });
      }
      refresh();
    } catch (err) {
      fail(err, 'run-backup');
      try {
        await recordBackupFailure(Date.now());
      } catch {
        // The toast already told the user; the status line is best effort.
      }
      refresh();
    } finally {
      setBusy(null);
    }
  }, [fail, refresh]);

  const openRecoveryCode = useCallback(async () => {
    try {
      setCode(await getRecoveryCode());
      setShowCode(true);
    } catch (err) {
      fail(err, 'show-code');
    }
  }, [fail]);

  const shareCode = useCallback(async () => {
    if (!code) return;
    try {
      await Share.share({ message: code });
    } catch {
      // Dismissing the sheet is not an error.
    }
  }, [code]);


  /** "Restore it": leave setup (nothing was written) for the restore steps, at the code. */
  const restoreExisting = useCallback(() => {
    const target = existing;
    if (!target) return;
    setExisting(null);
    setState('off');
    setRsource(target.source);
    setFound(target);
    setRstep('code');
  }, [existing, setRsource, setFound, setRstep]);

  // `?restore=1` opens the restore steps once the load settled, ONCE.
  const autoOpened = useRef(false);
  useEffect(() => {
    if (!autoOpenRecover || autoOpened.current || state === 'loading') return;
    autoOpened.current = true;
    setRstep('where');
  }, [autoOpenRecover, state, setRstep]);

  return {
    settings,
    state,
    step,
    existing,
    setExisting,
    confirmNewBackup,
    restoreExisting,
    editing,
    setEditing,
    code,
    codeSaved,
    setCodeSaved,
    pickedProvider,
    setPickedProvider,
    pickedCadence,
    setPickedCadence,
    busy,
    icloudReady,
    driveReady,
    bgAvailable,
    showCode,
    setShowCode,
    earned,
    setEarned,
    cloudLastAt,
    refresh,
    onSwitch,
    acknowledgeCode,
    confirmProvider,
    finishCadence,
    backUpNow,
    openRecoveryCode,
    shareCode,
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

export type { BackupStep, RestoreStep };
