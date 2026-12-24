import { MaterialIcons } from '@expo/vector-icons';
import React, { useEffect, useState } from 'react';
import { AccessibilityInfo, Pressable, StyleSheet, Text, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { useTranslation } from 'react-i18next';

import { deviceFailureKey } from '@/components/custom/auth/device-sign-in-copy';
import { PhoneUnsupported } from '@/components/custom/auth/stages/parts';
import { Appear } from '@/components/ui/appear';
import { FAQ_URL, PRIVACY_URL, TERMS_URL } from '@/lib/config/branding';
import type { DeviceSignInFailureReason } from '@/lib/device-auth';
import { useMotionAllowed } from '@/lib/motion-gate';
import { useAppLanguageStore } from '@/lib/stores/app-language-store';
import { RTL_LANGUAGES } from '@/lib/supported-languages';
import { useColors } from '@/lib/theme/tokens';
import { openInAppBrowser, withAppLanguage } from '@/lib/web-browser-utils';

import { DECORATIVE_ICON_A11Y } from '@/components/custom/decorative-icon';
import MeraLogo from '@/components/custom/MeraLogo';

import { signInWithPhone, type DeviceSignInSuccess } from '../useAuthScreen';

const LINKS_DELAY_MS = 2500;

interface DisclaimerStageProps {
    canUsePhone: boolean;
    onSignedIn: (result: DeviceSignInSuccess) => void;
}

/**
  * Screen 05, Meet Mera and agree: the live mark and Mera's line, centred. The bottom block (links, terms line
  * and "I agree") is laid out from the first frame at opacity 0, so the line
  * never moves, and fades in after 2.5 s (at once with a screen reader, Lite or
  * Reduce Motion). "I agree" is today's phone sign-in
  * (signInWithPhone) with its working, retry, not-bound and unsupported states.
  */
export default function DisclaimerStage({ canUsePhone, onSignedIn }: DisclaimerStageProps) {
    const { t } = useTranslation();
    const colors = useColors();
    const insets = useSafeAreaInsets();
    const appLanguage = useAppLanguageStore((s) => s.appLanguage);
    const dir = RTL_LANGUAGES.has(appLanguage) ? 'rtl' : 'ltr';

    const motion = useMotionAllowed();
    const [more, setMore] = useState(!motion);
    const [working, setWorking] = useState(false);
    const [failure, setFailure] = useState<DeviceSignInFailureReason | null>(null);
    const [unsupported, setUnsupported] = useState(false);

    useEffect(() => {
        if (!motion) return;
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
    }, [motion]);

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

    const text = { writingDirection: dir } as const;
    const links = [
        { id: 'privacy', label: t('auth.firstLaunch.privacy'), url: PRIVACY_URL },
        { id: 'terms', label: t('auth.firstLaunch.terms'), url: TERMS_URL },
        { id: 'faq', label: t('auth.firstLaunch.faq'), url: FAQ_URL },
    ];

    const block = (
        <>
            <Text style={[styles.faint, styles.centerText, text, { color: colors.ink3 }]}>
                {t('auth.firstLaunch.deviceId')}
            </Text>
            <Text style={[styles.faint, styles.centerText, text, { color: colors.ink3 }]}>
                {t('auth.firstLaunch.disclaimerTerms')}
            </Text>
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

            {canUsePhone ? (
                <Pressable
                    onPress={() => void agree()}
                    disabled={working}
                    accessibilityRole="button"
                    accessibilityLabel={working ? t('auth.deviceSignInWorking') : t('auth.firstLaunch.agree')}
                    accessibilityState={{ busy: working, disabled: working }}
                    testID="consent-accept"
                    style={[
                        styles.button,
                        working
                            ? { backgroundColor: colors.surface, borderWidth: 1, borderColor: colors.line }
                            : { backgroundColor: colors.ink },
                    ]}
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
                        <Text
                            testID="auth-device-failure"
                            style={[styles.faint, text, { color: colors.negative }]}
                        >
                            {t(deviceFailureKey(failure))}
                        </Text>
                    </View>
                    {failure !== 'not-bound' ? (
                        <Pressable
                            onPress={() => void agree()}
                            accessibilityRole="button"
                            testID="auth-device-retry"
                            style={styles.link}
                        >
                            <Text style={[styles.retry, { color: colors.ink }]}>{t('auth.tryAgain')}</Text>
                        </Pressable>
                    ) : null}
                </View>
            ) : null}
            {unsupported ? <PhoneUnsupported testID="auth-device-unsupported" /> : null}
        </>
    );

    return (
        <View
            style={[styles.root, { paddingBottom: insets.bottom + 16, paddingTop: insets.top }]}
            testID="auth-disclaimer"
        >
            <View style={styles.center}>
                {/* Board 05, Meet Mera and agree: the big live mark, then Mera's one line (none on the language screens). */}
                <View {...DECORATIVE_ICON_A11Y}>
                    <MeraLogo size={96} animated scrollCards />
                </View>
                <Text accessibilityRole="header" style={[styles.line, text, { color: colors.ink }]}>
                    {t('auth.firstLaunch.disclaimerBody')}
                </Text>
            </View>

            {more ? (
                <Appear style={styles.bottom} testID="auth-disclaimer-more">
                    {block}
                </Appear>
            ) : (
                <View
                    pointerEvents="none"
                    accessibilityElementsHidden
                    importantForAccessibility="no-hide-descendants"
                    style={[styles.bottom, styles.hidden]}
                >
                    {block}
                </View>
            )}
        </View>
    );
}

const styles = StyleSheet.create({
    // The main button's 20 pt margins, as on every onboarding page.
    root: { flex: 1, paddingHorizontal: 20 },
    center: { flex: 1, justifyContent: 'center', alignItems: 'center', gap: 24, paddingHorizontal: 16 },
    line: { fontSize: 28, lineHeight: 40, fontWeight: '600', textAlign: 'center' },
    bottom: { gap: 12, alignItems: 'center' },
    hidden: { opacity: 0 },
    links: { flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center', justifyContent: 'center' },
    link: { minHeight: 44, paddingHorizontal: 8, justifyContent: 'center' },
    faint: { fontSize: 13, lineHeight: 20 },
    centerText: { textAlign: 'center' },
    button: {
        alignSelf: 'stretch',
        minHeight: 52,
        borderRadius: 26,
        alignItems: 'center',
        justifyContent: 'center',
        marginTop: 4,
    },
    buttonText: { fontSize: 17, fontWeight: '600' },
    failure: { alignItems: 'center', gap: 4 },
    failureRow: { flexDirection: 'row', alignItems: 'center', gap: 6 },
    retry: { fontSize: 15, fontWeight: '600', textDecorationLine: 'underline' },
});
