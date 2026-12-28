// Welcome back (owner): a reader whose account pays for a plan, or whose backup
// this phone can see, on a device that never opened the wizard (a reinstall, a
// new phone), is offered that backup instead of the wizard. The mark, one
// statement, the facts the app has, two buttons; the same flow on iOS and
// Android. The launch gate is the only way in (`awaitReturning`).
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
import { ScrollView, StyleSheet, TextInput, View } from 'react-native';
import { KeyboardStickyView } from 'react-native-keyboard-controller';
import { useTranslation } from 'react-i18next';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { Pressable } from '@/components/ui/pressable';
import { Spinner } from '@/components/ui/spinner';
import { Text } from '@/components/ui/text';
import { newestReachableBackup, type ReachableBackup } from '@/components/custom/backup/newestReachableBackup';
import { cloudProviderFor, icloudAvailable, useReachProvider, useRestoreFlow } from '@/components/custom/backup/useRestoreFlow';
import { useOnboardingDirection } from '@/components/custom/onboarding/flow/direction';
import { markOnboardingDone } from '@/components/custom/onboarding/onboarding-done';
import type { ReturningPlan } from '@/components/custom/onboarding/returning-plan';
import WelcomeBackCards from '@/components/custom/onboarding/WelcomeBackCards';
import MeraLogo from '@/components/custom/MeraLogo';
import { useRestartHold } from '@/lib/app-restart';
import type { BackupProviderId } from '@/lib/backup/backup-settings';
import { isGoogleDriveConfigured } from '@/lib/backup/providers/google-drive';
import { isICloudSupported } from '@/lib/backup/providers/icloud';
import logger from '@/lib/logger';
import { markWhatsNewSeen } from '@/lib/ota-notice';
import { useColors, useThemeMode } from '@/lib/theme/tokens';
import { toastManager } from '@/lib/toast-manager';

export default function WelcomeBackScreen({ plan, backup = null }: { plan: ReturningPlan | null; backup?: ReachableBackup | null }) {
  const { t } = useTranslation();
  const colors = useColors();
  const themeMode = useThemeMode();
  const dir = useOnboardingDirection();
  // Centred and button text keeps its alignment, and takes only the writing direction.
  const writing = dir.flip ? { writingDirection: dir.text.writingDirection } : null;
  const insets = useSafeAreaInsets();

  const [busy, setBusy] = useState<string | null>(null);
  const [icloudReady, setIcloudReady] = useState(false);
  const [driveReady, setDriveReady] = useState(false);
  const [checked, setChecked] = useState(false);
  const [late, setLate] = useState<ReachableBackup | null>(null);
  const known = backup ?? late;
  const hasBackup = backup !== null;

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

  // Not found in time by the gate (or not asked): look once, and add its card. After the check above:
  // two silent Google sign-ins at once make the library reject the first.
  useEffect(() => {
    if (hasBackup || !checked) return;
    let cancelled = false;
    void newestReachableBackup(() => cancelled).then((found) => {
      if (!cancelled) setLate(found);
    });
    return () => {
      cancelled = true;
    };
  }, [hasBackup, checked]);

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
    // The log out wiped the What's new mark, and nothing in it is news to a returning reader.
    beforeRestart: async () => {
      await markOnboardingDone();
      await markWhatsNewSeen();
    },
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
    // A backup already seen says where it is: no "where" question.
    if (known) {
      void lookForBackup(known.source);
      return;
    }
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
        <Text style={[{ color: disabled ? colors.ink3 : kind === 'primary' ? colors.onAccent : colors.ink, fontSize: 16, lineHeight: 23, fontWeight: '600' }, writing]}>
          {label}
        </Text>
      )}
    </Pressable>
  );

  const providerName = (id: BackupProviderId) => (id === 'icloud' ? t('backup.icloud') : t('backup.drive'));
  const restoring = rstep === 'restoring';

  // The brand stays on one line.
  const title = (
    plan
      ? t('welcomeBack.title', { plan: t(plan === 'professional' ? 'subscription.planProfessional' : 'subscription.planIndividual') })
      : t('welcomeBack.titleNoPlan')
  ).replace('Mera News', 'Mera\u00A0News');

  return (
    <View testID="welcome-back-screen" style={[styles.root, { backgroundColor: colors.base, paddingTop: insets.top, paddingBottom: insets.bottom + 24 }]}>
      {/* With a plan the block hangs from the top, so a card found late is added below and nothing moves. */}
      <ScrollView
        style={styles.scroll}
        contentContainerStyle={[styles.content, plan ? styles.fromTop : styles.centred]}
      >
        <View style={styles.logo}>
          <MeraLogo size={96} />
        </View>
        <Text accessibilityRole="header" style={[styles.title, { color: colors.ink }, writing]}>
          {title}
        </Text>
        {rstep === 'idle' ? <WelcomeBackCards plan={plan} backupAt={known?.at ?? null} /> : null}
      </ScrollView>

      <KeyboardStickyView offset={{ closed: 0, opened: insets.bottom + 8 }}>
        <View style={[styles.controls, { backgroundColor: colors.base }]}>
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
            <View testID="welcome-back-restoring" style={[styles.restoring, { flexDirection: dir.row }]} accessibilityLiveRegion="polite">
              <Spinner size="small" />
              <Text style={[{ color: colors.ink, fontSize: 14, lineHeight: 20 }, dir.text]}>{t('backup.restoredDescription', { count: restored })}</Text>
            </View>
          ) : null}

          {rstep === 'idle'
            ? button(t('welcomeBack.restore'), () => void onRestore(), 'welcome-back-restore', 'primary', !checked || busy !== null, !checked || busy === 'list')
            : null}
          {restoring
            ? null
            : button(t('welcomeBack.fresh'), () => router.replace('/logged-in/onboarding'), 'welcome-back-fresh', 'secondary', busy !== null)}
        </View>
      </KeyboardStickyView>
    </View>
  );
}

const styles = StyleSheet.create({
  root: { flex: 1, paddingHorizontal: 24 },
  scroll: { flex: 1 },
  content: { flexGrow: 1 },
  fromTop: { paddingTop: 24 },
  centred: { justifyContent: 'center' },
  logo: { alignItems: 'center' },
  title: { marginTop: 20, marginBottom: 24, textAlign: 'center', fontSize: 28, lineHeight: 40, fontWeight: '700' },
  controls: { gap: 12, paddingTop: 24 },
  button: { minHeight: 48, borderRadius: 999, alignItems: 'center', justifyContent: 'center', paddingHorizontal: 16 },
  input: { minHeight: 48, borderRadius: 12, borderWidth: 1, paddingHorizontal: 14, fontFamily: 'monospace', fontSize: 15 },
  restoring: { flexDirection: 'row', alignItems: 'center', gap: 10, minHeight: 48 },
});
