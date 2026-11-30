import { MaterialIcons } from '@expo/vector-icons';
import React, { useEffect, useState } from 'react';
import { AccessibilityInfo, Pressable, StyleSheet, Text, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { useTranslation } from 'react-i18next';

import { consentNoticeKey, deviceFailureKey } from '@/components/custom/auth/device-sign-in-copy';
import { PhoneUnsupported } from '@/components/custom/auth/stages/parts';
import { Appear } from '@/components/ui/appear';
import { FAQ_URL, PRIVACY_URL, TERMS_URL } from '@/lib/config/branding';
import type { DeviceSignInFailureReason, DeviceSignInPath } from '@/lib/device-auth';
import { useAppLanguageStore } from '@/lib/stores/app-language-store';
import { useColors } from '@/lib/theme/tokens';
import { openInAppBrowser, withAppLanguage } from '@/lib/web-browser-utils';

import DisclaimerMark from '@/components/custom/onboarding/mark/DisclaimerMark';

import { signInWithPhone, type DeviceSignInSuccess } from '../useAuthScreen';

const LINKS_DELAY_MS = 2500;
const RTL_CODES = new Set(['ar', 'he']);

interface DisclaimerStageProps {
    canUsePhone: boolean;
    signInPath: DeviceSignInPath;
    onSignedIn: (result: DeviceSignInSuccess) => void;
}

/**
 * Screen 05: the eyebrow and the disclaimer line, centred. After 2.5 s (at once
 * with a screen reader on) the links, the ePrivacy device notice, the Terms
 * line and "I agree" fade in together, so the notice is always on screen before
 * the tap that reads the device ID. "I agree" is today's phone sign-in
 * (signInWithPhone) with its working, retry, not-bound and unsupported states.
 */
export default function DisclaimerStage({ canUsePhone, signInPath, onSignedIn }: DisclaimerStageProps) {
    const { t } = useTranslation();
    const colors = useColors();
    const insets = useSafeAreaInsets();
    const appLanguage = useAppLanguageStore((s) => s.appLanguage);
    const dir = RTL_CODES.has(appLanguage) ? 'rtl' : 'ltr';

    const [more, setMore] = useState(false);
    const [working, setWorking] = useState(false);
    const [failure, setFailure] = useState<DeviceSignInFailureReason | null>(null);
    const [unsupported, setUnsupported] = useState(false);

    useEffect(() => {
        let cancelled = false;
        let id: ReturnType<typeof setTimeout> | undefined;
        AccessibilityInfo.isScreenReaderEnabled()
            .catch(() => false)
            .then((on) => {
                if (cancelled) return;
                if (on) setMore(true);
                else id = setTimeout(() => setMore(true), LINKS_DELAY_MS);
            });
        return () => {
            cancelled = true;
            if (id) clearTimeout(id);
        };
    }, []);

    const agree = async () => {
        if (working) return;
        setWorking(true);
        setFailure(null);
        setUnsupported(false);
        // No account on this phone, so this can mint and never meets a different account.
        const outcome = await signInWithPhone(null);
        if (outcome.kind === 'signed-in') {
            onSignedIn(outcome.result); // stay `working`: this screen is replaced
            return;
        }
        setWorking(false);
        if (outcome.kind === 'unsupported') setUnsupported(true);
        else if (outcome.kind === 'failed') setFailure(outcome.reason);
        else setFailure('unknown');
    };

    const noticeKey = consentNoticeKey(signInPath);
    const text = { writingDirection: dir } as const;
    const links = [
        { id: 'privacy', label: t('auth.firstLaunch.privacy'), url: PRIVACY_URL },
        { id: 'terms', label: t('auth.firstLaunch.terms'), url: TERMS_URL },
        { id: 'faq', label: t('auth.firstLaunch.faq'), url: FAQ_URL },
    ];

    return (
        <View style={[styles.root, { paddingBottom: insets.bottom + 16, paddingTop: insets.top }]} testID="auth-disclaimer">
            <View style={styles.center}>
                {/* The first Mera mark, small, above the text (none on the language screens). */}
                <DisclaimerMark />
                <Text style={[styles.eyebrow, text, { color: colors.ink3 }]}>{t('auth.firstLaunch.disclaimerEyebrow')}</Text>
                <Text accessibilityRole="header" style={[styles.line, text, { color: colors.ink }]}>
                    {t('auth.firstLaunch.disclaimerBody')}
                </Text>
            </View>

            {more ? (
                <Appear rise={0} style={styles.bottom} testID="auth-disclaimer-more">
                    <View style={styles.links}>
                        {links.map((l, i) => (
                            <React.Fragment key={l.id}>
                                {i > 0 ? <Text style={[styles.faint, { color: colors.ink3 }]}>·</Text> : null}
                                <Pressable
                                    onPress={() => void openInAppBrowser(withAppLanguage(l.url))}
                                    accessibilityRole="link"
                                    testID={`auth-disclaimer-${l.id}`}
                                    style={styles.link}
                                >
                                    <Text style={[styles.faint, { color: colors.ink3 }]}>{l.label}</Text>
                                </Pressable>
                            </React.Fragment>
                        ))}
                    </View>
                    {noticeKey ? (
                        <Text testID="auth-consent-device-notice" style={[styles.faint, styles.centerText, text, { color: colors.ink3 }]}>
                            {t(noticeKey)}
                        </Text>
                    ) : null}
                    <Text style={[styles.faint, styles.centerText, text, { color: colors.ink3 }]}>{t('auth.firstLaunch.disclaimerTerms')}</Text>

                    {canUsePhone ? (
                        <Pressable
                            onPress={() => void agree()}
                            disabled={working}
                            accessibilityRole="button"
                            accessibilityLabel={working ? t('auth.deviceSignInWorking') : t('auth.firstLaunch.agree')}
                            accessibilityState={{ busy: working, disabled: working }}
                            testID="consent-accept"
                            style={[styles.button, working ? { backgroundColor: colors.surface, borderWidth: 1, borderColor: colors.line } : { backgroundColor: colors.ink }]}
                        >
                            <Text style={[styles.buttonText, text, { color: working ? colors.ink3 : colors.base }]}>
                                {working ? t('auth.deviceSignInWorking') : t('auth.firstLaunch.agree')}
                            </Text>
                        </Pressable>
                    ) : (
                        <PhoneUnsupported testID="auth-begin-unsupported" />
                    )}

                    {failure !== null ? (
                        <View style={styles.failure}>
                            <View style={styles.failureRow}>
                                <MaterialIcons name="error-outline" size={18} color={colors.negative} />
                                <Text testID="auth-device-failure" style={[styles.faint, text, { color: colors.negative }]}>
                                    {t(deviceFailureKey(failure))}
                                </Text>
                            </View>
                            {failure !== 'not-bound' ? (
                                <Pressable onPress={() => void agree()} accessibilityRole="button" testID="auth-device-retry" style={styles.link}>
                                    <Text style={[styles.retry, { color: colors.ink }]}>{t('auth.tryAgain')}</Text>
                                </Pressable>
                            ) : null}
                        </View>
                    ) : null}
                    {unsupported ? <PhoneUnsupported testID="auth-device-unsupported" /> : null}
                </Appear>
            ) : null}
        </View>
    );
}

const styles = StyleSheet.create({
    root: { flex: 1, paddingHorizontal: 24 },
    center: { flex: 1, justifyContent: 'center', alignItems: 'center', gap: 16 },
    eyebrow: { fontSize: 13, lineHeight: 20, fontWeight: '600', letterSpacing: 1.5, textTransform: 'uppercase', textAlign: 'center' },
    line: { fontSize: 30, lineHeight: 45, fontWeight: '700', textAlign: 'center' },
    bottom: { gap: 12, alignItems: 'center' },
    links: { flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center', justifyContent: 'center' },
    link: { minHeight: 44, paddingHorizontal: 8, justifyContent: 'center' },
    faint: { fontSize: 13, lineHeight: 20 },
    centerText: { textAlign: 'center' },
    button: { alignSelf: 'stretch', minHeight: 52, borderRadius: 26, alignItems: 'center', justifyContent: 'center', marginTop: 4 },
    buttonText: { fontSize: 17, fontWeight: '600' },
    failure: { alignItems: 'center', gap: 4 },
    failureRow: { flexDirection: 'row', alignItems: 'center', gap: 6 },
    retry: { fontSize: 15, fontWeight: '600', textDecorationLine: 'underline' },
});
