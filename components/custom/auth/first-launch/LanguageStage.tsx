import * as Device from 'expo-device';
import React, { useCallback, useEffect, useMemo, useState, useSyncExternalStore } from 'react';
import { Platform, Pressable, StyleSheet, Text, View, useWindowDimensions } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { useTranslation } from 'react-i18next';

import AuthAppearanceToggle from '@/components/custom/auth/AuthAppearanceToggle';
import { offeredLanguages } from '@/components/custom/auth/language-options';
import LanguageNameList, { LanguageBanner } from '@/components/custom/auth/LanguageNameList';
import { useLanguageDownloadNotice } from '@/components/custom/auth/use-language-download-notice';
import { PhoneUnsupported } from '@/components/custom/auth/stages/parts';
import DeterminateBar from '@/components/custom/toast/DeterminateBar';
import IndeterminateBar from '@/components/custom/toast/IndeterminateBar';
import MeraToast from '@/components/custom/toast/MeraToast';
import { Appear } from '@/components/ui/appear';
import { useToast } from '@/components/ui/toast';
import { languageCheckStatus } from '@/lib/algorithms/system-check';
import { useLanguageSwitch, type LanguageSwitchResult } from '@/lib/hooks/use-language-switch';
import { phoneLanguage, useAppLanguageStore } from '@/lib/stores/app-language-store';
import { downloadsSilently, getModels, mlkitCodeOf, noteSwitchTarget, runFraction, switchFraction, useLanguageModels, usesMlKit } from '@/lib/translation/language-models';
import { useStartupModels } from '@/lib/translation/use-startup-models';
import { useColors } from '@/lib/theme/tokens';
import {
    getNativeLanguageName,
    isTranslationVerified,
    subscribeTranslationAvailability,
    useTranslationBlocked,
} from '@/lib/translation-service';

const RTL_CODES = new Set(['ar', 'he']);
const BAR_INSET = 40;
/** The list box starts under the theme toggle's row. */
const LIST_TOP = 72;

interface LanguageStageProps {
    canUsePhone: boolean;
    /** Continue: saves the language row, then the track shows the disclaimer. */
    onContinue: () => void | Promise<void>;
    starting: boolean;
}

/**
 * Screens 01 to 04 of the first launch: only the language names, each in its
 * own script, the phone's language first. A tap is always needed before
 * Continue. Android: the tapped name stays ink, the rest fade, and a thin loader
 * stands in for the faint line until the pack is ready (a failure offers Try
 * again). iOS: a top banner while Apple's sheet is up; closing the sheet
 * returns quietly to the list. The pack work is today's: useLanguageSwitch
 * (preview off, so the page turns only once the language is ready), the
 * startup-probe English fallback and the shared download-notice timing.
 */
export default function LanguageStage({ canUsePhone, onContinue, starting }: LanguageStageProps) {
    const { t } = useTranslation();
    const colors = useColors();
    const insets = useSafeAreaInsets();
    const { width } = useWindowDimensions();
    const appLanguage = useAppLanguageStore((s) => s.appLanguage);
    const phone = useMemo(() => phoneLanguage(), []);
    const languages = useMemo(() => offeredLanguages(phone, null), [phone]);
    const toast = useToast();
    const android = Platform.OS === 'android';

    const [picked, setPicked] = useState<string | null>(null);
    const [failedCode, setFailedCode] = useState<string | null>(null);

    const showMissing = useCallback(
        (code: string) => {
            const language = getNativeLanguageName(code) ?? code;
            const id = `auth-language-missing-${code}`;
            if (toast.isActive(id)) return;
            toast.show({
                id,
                render: () => <MeraToast tone="info" title={t('auth.track.notHereTitle', { language })} body={t('auth.track.notHereBody')} />,
            });
        },
        [toast, t],
    );
    const onResult = useCallback(
        (r: LanguageSwitchResult) => {
            // Closing Apple's sheet is the reader's choice: back to the list, no message.
            if (r.outcome === 'cancelled') return setPicked(null);
            // An ML Kit pack is a download the app starts itself: a failed or slow one is retryable.
            if (downloadsSilently(r.code) && (r.outcome === 'failed' || r.outcome === 'timeout')) return setFailedCode(r.code);
            setPicked(null);
            showMissing(r.code);
        },
        [showMissing],
    );
    const { requestSwitch, busy } = useLanguageSwitch({ preview: false, onResult });

    // The startup probe for the preselected language (never a second probe).
    const blocked = useTranslationBlocked(appLanguage) != null;
    const verified = useSyncExternalStore(subscribeTranslationAvailability, () => isTranslationVerified(appLanguage));
    const startup = languageCheckStatus({ appLanguage, verified, blocked, isPhysicalDevice: Device.isDevice !== false });

    // A preselected language this phone turns out not to have: English, with a toast (owner rule: no continue-anyway).
    useEffect(() => {
        if (startup !== 'needs-english' || appLanguage === 'en' || busy) return;
        showMissing(appLanguage);
        void useAppLanguageStore.getState().setAppLanguage('en');
    }, [startup, appLanguage, busy, showMissing]);

    const { noticeCode } = useLanguageDownloadNotice();
    const fraction = useLanguageModels((s) => (picked ? switchFraction(s, picked) : runFraction(s)));

    // The preselected language's models download on their own at launch: a loader while they do, a retry if they fail.
    const startupModels = useStartupModels(appLanguage, startup === 'checking');
    // The startup failure belongs to the phone's language; once the reader picks another, its own state shows.
    const failed = failedCode ?? (startupModels.failed && (picked === null || picked === appLanguage) ? appLanguage : null);

    // Locks at once, never on the delayed notice: a second tap would start a second sheet.
    const waiting = busy || (startup === 'checking' && !startupModels.failed);
    const ready = picked !== null && !waiting && failed === null && appLanguage === picked;

    const pick = useCallback(
        (code: string) => {
            if (waiting) return;
            setFailedCode(null);
            setPicked(code);
            // The language the phone started in, its models failed at launch: ask for them again.
            if (code === appLanguage && startupModels.failed) return startupModels.retry();
            // No Apple sheet on the ML Kit path: the model downloads in the background while the page turns.
            const model = usesMlKit(code) ? mlkitCodeOf(code) : null;
            if (code !== appLanguage) noteSwitchTarget(code);
            if (model) void getModels([model]).catch(() => undefined); // English too: ML Kit goes through it
            if (code !== appLanguage) requestSwitch(code);
        },
        [waiting, appLanguage, requestSwitch, startupModels],
    );

    const dir = RTL_CODES.has(appLanguage) ? 'rtl' : 'ltr';

    return (
        <View style={styles.root} testID="auth-language-stage">
            {/* The list ends above the bottom line, so no name scrolls behind it; its own ends fade. */}
            <LanguageNameList
                languages={languages}
                picked={picked}
                locked={waiting}
                onPick={pick}
                testIDPrefix="auth-language"
                testID="auth-language-list"
                style={{ marginTop: insets.top + LIST_TOP }}
            />

            <AuthAppearanceToggle />

            {android ? null : <LanguageBanner code={noticeCode} top={insets.top + 8} testID="auth-language-banner" />}

            <View style={[styles.bottom, { marginBottom: insets.bottom + 12 }]}>
                {failed ? (
                    <View style={styles.fail}>
                        <Text testID="auth-language-failed" style={[styles.faint, { color: colors.ink2, writingDirection: dir }]}>
                            {t('auth.track.downloadFailedBody')}
                        </Text>
                        <Pressable
                            onPress={() => pick(failed)}
                            accessibilityRole="button"
                            testID="auth-language-retry"
                            style={[styles.button, { backgroundColor: colors.ink }]}
                        >
                            <Text style={[styles.buttonText, { color: colors.base }]}>{t('auth.tryAgain')}</Text>
                        </Pressable>
                    </View>
                ) : ready ? (
                    canUsePhone ? (
                        <Appear rise={0}>
                            <Pressable
                                onPress={() => void onContinue()}
                                disabled={starting}
                                accessibilityRole="button"
                                accessibilityState={{ disabled: starting }}
                                testID="auth-language-continue"
                                style={[styles.button, starting ? { backgroundColor: colors.surface, borderWidth: 1, borderColor: colors.line } : { backgroundColor: colors.ink }]}
                            >
                                <Text style={[styles.buttonText, { color: starting ? colors.ink3 : colors.base, writingDirection: dir }]}>
                                    {t('auth.continue')}
                                </Text>
                            </Pressable>
                        </Appear>
                    ) : (
                        <PhoneUnsupported testID="auth-begin-unsupported" />
                    )
                ) : startupModels.pending || (picked !== null && downloadsSilently(picked)) ? (
                    <View
                        accessible
                        accessibilityRole="progressbar"
                        accessibilityLabel={t('auth.track.gettingReadyAndroid')}
                        accessibilityValue={fraction === null ? undefined : { min: 0, max: 100, now: Math.round(fraction * 100) }}
                        testID="auth-language-loader"
                    >
                        {fraction === null ? (
                            <IndeterminateBar width={Math.max(120, width - BAR_INSET * 2)} height={2} />
                        ) : (
                            <DeterminateBar width={Math.max(120, width - BAR_INSET * 2)} fraction={fraction} height={2} testID="auth-language-loader-bar" />
                        )}
                    </View>
                ) : (
                    <Text style={[styles.faint, { color: colors.ink3 }]}>{t('auth.track.chooseLanguage')}</Text>
                )}
            </View>
        </View>
    );
}

const styles = StyleSheet.create({
    root: { flex: 1 },
    bottom: { marginHorizontal: 20, marginTop: 12, minHeight: 52, alignItems: 'center', justifyContent: 'center' },
    fail: { alignSelf: 'stretch', alignItems: 'center', gap: 12 },
    faint: { fontSize: 14, lineHeight: 21, textAlign: 'center' },
    button: { minHeight: 52, minWidth: 200, paddingHorizontal: 32, borderRadius: 26, alignItems: 'center', justifyContent: 'center' },
    buttonText: { fontSize: 17, fontWeight: '600' },
});
