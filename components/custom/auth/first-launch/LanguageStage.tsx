import * as Device from 'expo-device';
import React, { useCallback, useEffect, useMemo, useState, useSyncExternalStore } from 'react';
import { AccessibilityInfo, FlatList, Platform, Pressable, StyleSheet, Text, View, useWindowDimensions } from 'react-native';
import Svg, { Defs, LinearGradient, Rect, Stop } from 'react-native-svg';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { useTranslation } from 'react-i18next';

import AuthAppearanceToggle from '@/components/custom/auth/AuthAppearanceToggle';
import { offeredLanguages } from '@/components/custom/auth/language-options';
import { useLanguageDownloadNotice } from '@/components/custom/auth/use-language-download-notice';
import { PhoneUnsupported } from '@/components/custom/auth/stages/parts';
import IndeterminateBar from '@/components/custom/toast/IndeterminateBar';
import MeraToast from '@/components/custom/toast/MeraToast';
import { Appear } from '@/components/ui/appear';
import { useToast } from '@/components/ui/toast';
import { languageCheckStatus } from '@/lib/algorithms/system-check';
import { useLanguageSwitch, type LanguageSwitchResult } from '@/lib/hooks/use-language-switch';
import i18n from '@/lib/i18n';
import { phoneLanguage, useAppLanguageStore } from '@/lib/stores/app-language-store';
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
/** How far the list's own ends fade into the page. */
const FADE = 32;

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
    const [listWidth, setListWidth] = useState(0);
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
            // Android's pack is an ML Kit download the app starts itself: a failed or slow one is retryable.
            if (android && (r.outcome === 'failed' || r.outcome === 'timeout')) return setFailedCode(r.code);
            setPicked(null);
            showMissing(r.code);
        },
        [android, showMissing],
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

    // Locks at once, never on the delayed notice: a second tap would start a second sheet.
    const waiting = busy || startup === 'checking';
    const ready = picked !== null && !waiting && failedCode === null && appLanguage === picked;

    const pick = useCallback(
        (code: string) => {
            if (waiting) return;
            setFailedCode(null);
            setPicked(code);
            if (code !== appLanguage) requestSwitch(code);
        },
        [waiting, appLanguage, requestSwitch],
    );

    const dir = RTL_CODES.has(appLanguage) ? 'rtl' : 'ltr';
    const bannerT = noticeCode && !android ? i18n.getFixedT(noticeCode) : null;

    return (
        <View style={styles.root} testID="auth-language-stage">
            {/* The list ends above the bottom line, so no name scrolls behind it; its own ends fade. */}
            <View
                style={[styles.listBox, { marginTop: insets.top + LIST_TOP }]}
                onLayout={(e) => setListWidth(e.nativeEvent.layout.width)}
                testID="auth-language-list"
            >
            <FlatList
                data={languages}
                keyExtractor={(l) => l.code}
                pointerEvents={waiting ? 'none' : 'auto'}
                accessibilityRole="radiogroup"
                contentContainerStyle={styles.listContent}
                renderItem={({ item }) => {
                    const chosen = item.code === picked;
                    return (
                        <Pressable
                            onPress={() => pick(item.code)}
                            accessibilityRole="radio"
                            accessibilityState={{ checked: chosen }}
                            accessibilityLabel={item.native}
                            testID={`auth-language-${item.code}`}
                            style={styles.row}
                        >
                            <Text testID={`auth-language-name-${item.code}`} style={[styles.name, { color: picked === null || chosen ? colors.ink : colors.ink3 }]}>{item.native}</Text>
                        </Pressable>
                    );
                }}
            />
            <ListEdgeFades width={listWidth} color={colors.base} />
            </View>

            <AuthAppearanceToggle />

            {bannerT ? (
                <Appear
                    rise={0}
                    accessibilityLiveRegion="polite"
                    style={[styles.banner, { top: insets.top + 8, backgroundColor: colors.surface, borderColor: colors.line }]}
                    testID="auth-language-banner"
                >
                    <Text style={[styles.bannerText, { color: colors.ink, writingDirection: RTL_CODES.has(noticeCode ?? '') ? 'rtl' : 'ltr' }]}>
                        {bannerT('auth.firstLaunch.iosBanner')}
                    </Text>
                </Appear>
            ) : null}

            <View style={[styles.bottom, { marginBottom: insets.bottom + 12 }]}>
                {failedCode ? (
                    <View style={styles.fail}>
                        <Text testID="auth-language-failed" style={[styles.faint, { color: colors.ink2, writingDirection: dir }]}>
                            {t('auth.track.downloadFailedBody')}
                        </Text>
                        <Pressable
                            onPress={() => pick(failedCode)}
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
                ) : android && picked !== null ? (
                    <View
                        accessible
                        accessibilityRole="progressbar"
                        accessibilityLabel={t('auth.track.gettingReadyAndroid')}
                        testID="auth-language-loader"
                    >
                        <IndeterminateBar width={Math.max(120, width - BAR_INSET * 2)} height={2} />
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
    row: { minHeight: 52, paddingHorizontal: 20, paddingVertical: 4, alignItems: 'center', justifyContent: 'center' },
    // 1.5 times the size, so no script is clipped (Devanagari matras, Thai and Arabic marks).
    name: { fontSize: 34, lineHeight: 51, fontWeight: '700', textAlign: 'center' },
    banner: { position: 'absolute', left: 16, right: 16, borderRadius: 14, borderWidth: StyleSheet.hairlineWidth, paddingVertical: 14, paddingHorizontal: 16 },
    bannerText: { fontSize: 16, lineHeight: 24, fontWeight: '600', textAlign: 'center' },
    listBox: { flex: 1 },
    listContent: { paddingVertical: FADE },
    bottom: { marginHorizontal: 20, marginTop: 12, minHeight: 52, alignItems: 'center', justifyContent: 'center' },
    fade: { position: 'absolute', left: 0 },
    fail: { alignSelf: 'stretch', alignItems: 'center', gap: 12 },
    faint: { fontSize: 14, lineHeight: 21, textAlign: 'center' },
    button: { minHeight: 52, minWidth: 200, paddingHorizontal: 32, borderRadius: 26, alignItems: 'center', justifyContent: 'center' },
    buttonText: { fontSize: 17, fontWeight: '600' },
});

/**
 * The list's top and bottom ends fade into the page colour, so a name scrolling out reads as leaving
 * rather than cut. Drawn at the measured width (an SVG sized "100%" keeps its first size on iOS).
 * Not drawn under Reduce Transparency, where the list simply ends at its box.
 */
function ListEdgeFades({ width, color }: { width: number; color: string }) {
    const [reduced, setReduced] = useState(false);
    useEffect(() => {
        AccessibilityInfo.isReduceTransparencyEnabled()
            .then(setReduced)
            .catch(() => undefined);
        const sub = AccessibilityInfo.addEventListener('reduceTransparencyChanged', setReduced);
        return () => sub.remove();
    }, []);
    if (reduced || width === 0) return null;
    const edge = (at: 'top' | 'bottom') => (
        <Svg
            key={at}
            width={width}
            height={FADE}
            pointerEvents="none"
            style={[styles.fade, at === 'top' ? { top: 0 } : { bottom: 0 }]}
            testID={`auth-language-fade-${at}`}
        >
            <Defs>
                <LinearGradient id={`fade-${at}`} x1="0" y1="0" x2="0" y2="1">
                    <Stop offset="0" stopColor={color} stopOpacity={at === 'top' ? 1 : 0} />
                    <Stop offset="1" stopColor={color} stopOpacity={at === 'top' ? 0 : 1} />
                </LinearGradient>
            </Defs>
            <Rect x={0} y={0} width={width} height={FADE} fill={`url(#fade-${at})`} />
        </Svg>
    );
    return (
        <>
            {edge('top')}
            {edge('bottom')}
        </>
    );
}
