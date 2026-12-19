// Welcome back (owner): a reader whose account pays for a plan, on a device that
// never opened the wizard (a reinstall, a new phone), is offered their backup
// instead of the wizard. One statement, two buttons, the same flow on iOS and
// Android. The launch gate is the only way in (`awaitReturningPlan`).
//
// Restore is the Backup screen's own path (`useRestoreFlow`); here a key that
// survived in the keychain is tried before the code is asked for, there is no
// confirm (nothing on the phone to replace yet), and onboarding_done is written
// before the restart so the relaunch lands in the app. "Set up from scratch"
// opens the wizard, which stays the only mounter of OnboardingFlow.
//
// The automatic update reload is held here (the reader is deciding); the
// restore's own restart is not.

import { router } from 'expo-router';
import React, { useCallback, useEffect, useState } from 'react';
import { StyleSheet, TextInput, View } from 'react-native';
import { useTranslation } from 'react-i18next';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { Pressable } from '@/components/ui/pressable';
import { Spinner } from '@/components/ui/spinner';
import { Text } from '@/components/ui/text';
import { cloudProviderFor, useReachProvider, useRestoreFlow } from '@/components/custom/backup/useRestoreFlow';
import { markOnboardingDone } from '@/components/custom/onboarding/onboarding-done';
import type { ReturningPlan } from '@/components/custom/onboarding/returning-plan';
import { useRestartHold } from '@/lib/app-restart';
import type { BackupProviderId } from '@/lib/backup/backup-settings';
import { isGoogleDriveConfigured } from '@/lib/backup/providers/google-drive';
import { isICloudSupported } from '@/lib/backup/providers/icloud';
import logger from '@/lib/logger';
import { useColors, useThemeMode } from '@/lib/theme/tokens';
import { toastManager } from '@/lib/toast-manager';

/** iCloud can say unavailable for a moment after a cold launch: asked this many times, this far apart. */
export const ICLOUD_TRIES = 3;
export const ICLOUD_RETRY_MS = 1_000;

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

/** Asked again on every press too: the cold-launch lag after a reinstall can outlast the mount check. */
async function icloudAvailable(cancelled: () => boolean = () => false): Promise<boolean> {
  if (!isICloudSupported()) return false;
  for (let i = 0; i < ICLOUD_TRIES; i++) {
    if (i > 0) await sleep(ICLOUD_RETRY_MS);
    if (cancelled()) return false;
    if (await cloudProviderFor('icloud')!.isAvailable().catch(() => false)) return true;
  }
  return false;
}

export default function WelcomeBackScreen({ plan }: { plan: ReturningPlan }) {
  const { t } = useTranslation();
  const colors = useColors();
  const themeMode = useThemeMode();
  const insets = useSafeAreaInsets();

  const [busy, setBusy] = useState<string | null>(null);
  const [icloudReady, setIcloudReady] = useState(false);
  const [driveReady, setDriveReady] = useState(false);
  const [checked, setChecked] = useState(false);

  useRestartHold(true, 'welcome-back', 'auto');

  useEffect(() => {
    let cancelled = false;
    void (async () => {
      const [ic, gd] = await Promise.all([
        icloudAvailable(() => cancelled),
        isGoogleDriveConfigured() ? cloudProviderFor('google-drive')!.isAvailable().catch(() => false) : false,
      ]);
      if (cancelled) return;
      setIcloudReady(ic);
      setDriveReady(gd);
      setChecked(true);
    })();
    return () => {
      cancelled = true;
    };
  }, []);

  const fail = useCallback((err: unknown, where: string) => {
    logger.captureException(err, { tags: { screen: 'welcome-back', action: where } });
    toastManager.showError(t('backup.errorTitle'), t('backup.errorDescription'));
  }, [t]);

  const reachProvider = useReachProvider(driveReady, setDriveReady);
  const { rstep, setRstep, typedCode, setTypedCode, restored, lookForBackup, restore } = useRestoreFlow({
    reachProvider,
    setBusy,
    fail,
    trustStoredKey: true,
    confirm: false,
    beforeRestart: markOnboardingDone,
    // No restart in this build: the gate reads onboarding_done and opens the app.
    onNoRestart: () => router.replace('/logged-in'),
  });
  useRestartHold(typedCode.trim().length > 0, 'draft:backup-code', 'hard');

  const choices: BackupProviderId[] = [
    ...(isICloudSupported() ? (['icloud'] as const) : []),
    ...(isGoogleDriveConfigured() ? (['google-drive'] as const) : []),
  ];
  const usable = (id: BackupProviderId) => id !== 'icloud' || icloudReady;

  /** iCloud not ready yet: ask again before treating it as unusable. */
  const recheckIcloud = async (): Promise<boolean> => {
    if (icloudReady || !choices.includes('icloud')) return icloudReady;
    setBusy('list');
    const ready = await icloudAvailable();
    setBusy(null);
    if (ready) setIcloudReady(true);
    return ready;
  };

  const onRestore = async () => {
    if (choices.length === 0) {
      toastManager.showInfo(t('backup.restoreEmpty'));
      return;
    }
    const icloudNow = await recheckIcloud();
    const ok = (id: BackupProviderId) => id !== 'icloud' || icloudNow;
    if (choices.length === 1 && ok(choices[0])) void lookForBackup(choices[0]);
    else setRstep('where');
  };

  const onPick = async (id: BackupProviderId) => {
    if (id === 'icloud' && !(await recheckIcloud())) {
      toastManager.showInfo(t('backup.icloudUnavailable'));
      return;
    }
    void lookForBackup(id);
  };

  const button = (label: string, onPress: () => void, testID: string, kind: 'primary' | 'secondary', disabled = false, spin = false) => (
    <Pressable
      testID={testID}
      onPress={onPress}
      disabled={disabled}
      accessibilityRole="button"
      accessibilityLabel={label}
      accessibilityState={{ disabled }}
      style={[
        styles.button,
        disabled
          ? { backgroundColor: colors.surface, borderWidth: 1, borderColor: colors.line }
          : kind === 'primary'
            ? { backgroundColor: colors.accent }
            : { borderWidth: 1, borderColor: colors.line },
      ]}
    >
      {spin ? (
        <Spinner size="small" />
      ) : (
        <Text style={{ color: disabled ? colors.ink3 : kind === 'primary' ? colors.onAccent : colors.ink, fontSize: 16, lineHeight: 23, fontWeight: '600' }}>
          {label}
        </Text>
      )}
    </Pressable>
  );

  const providerName = (id: BackupProviderId) => (id === 'icloud' ? t('backup.icloud') : t('backup.drive'));
  const restoring = rstep === 'restoring';

  return (
    <View testID="welcome-back-screen" style={[styles.root, { backgroundColor: colors.base, paddingTop: insets.top + 48, paddingBottom: insets.bottom + 24 }]}>
      <Text accessibilityRole="header" style={[styles.title, { color: colors.ink }]}>
        {t('welcomeBack.title', { plan: t(plan === 'professional' ? 'subscription.planProfessional' : 'subscription.planIndividual') })}
      </Text>

      <View style={styles.controls}>
        {rstep === 'where'
          ? choices.map((id) =>
              button(
                usable(id) ? providerName(id) : `${providerName(id)}, ${t('backup.icloudUnavailable')}`,
                () => void onPick(id),
                id === 'icloud' ? 'welcome-back-pick-icloud' : 'welcome-back-pick-drive',
                'secondary',
                busy !== null,
                busy === 'list',
              ),
            )
          : null}

        {rstep === 'code' ? (
          <>
            <TextInput
              testID="welcome-back-code-input"
              value={typedCode}
              onChangeText={setTypedCode}
              placeholder={t('backup.adoptPlaceholder')}
              placeholderTextColor={colors.ink3}
              autoCapitalize="characters"
              autoCorrect={false}
              keyboardAppearance={themeMode}
              accessibilityLabel={t('backup.adoptTitle')}
              style={[styles.input, { color: colors.ink, backgroundColor: colors.surfaceRaised, borderColor: colors.line }]}
            />
            {button(t('welcomeBack.restore'), () => void restore(), 'welcome-back-code-run', 'primary', typedCode.trim().length === 0 || busy !== null, busy === 'adopt')}
          </>
        ) : null}

        {restoring ? (
          <View testID="welcome-back-restoring" style={styles.restoring} accessibilityLiveRegion="polite">
            <Spinner size="small" />
            <Text style={{ color: colors.ink, fontSize: 14, lineHeight: 20 }}>{t('backup.restoredDescription', { count: restored })}</Text>
          </View>
        ) : null}

        {rstep === 'idle'
          ? button(t('welcomeBack.restore'), () => void onRestore(), 'welcome-back-restore', 'primary', !checked || busy !== null, !checked || busy === 'list')
          : null}
        {restoring
          ? null
          : button(t('welcomeBack.fresh'), () => router.replace('/logged-in/onboarding'), 'welcome-back-fresh', 'secondary', busy !== null)}
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  root: { flex: 1, paddingHorizontal: 24, justifyContent: 'space-between' },
  title: { fontSize: 28, lineHeight: 40, fontWeight: '700' },
  controls: { gap: 12 },
  button: { minHeight: 48, borderRadius: 999, alignItems: 'center', justifyContent: 'center', paddingHorizontal: 16 },
  input: { minHeight: 48, borderRadius: 12, borderWidth: 1, paddingHorizontal: 14, fontFamily: 'monospace', fontSize: 15 },
  restoring: { flexDirection: 'row', alignItems: 'center', gap: 10, minHeight: 48 },
});
