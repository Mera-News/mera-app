import { MaterialIcons } from '@expo/vector-icons';
import React, { useEffect, useRef, useState } from 'react';
import { AccessibilityInfo, Pressable, ScrollView, StyleSheet, Text, useWindowDimensions, View, type ScrollViewInstance } from 'react-native';
import { cancelAnimation, Easing, useSharedValue, withTiming } from 'react-native-reanimated';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { useTranslation } from 'react-i18next';

import { useOnboardingDirection } from '@/components/custom/onboarding/flow/direction';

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
import SignInPicture, { AREA_HEIGHT, END_MS, Fade } from './SignInPicture';

const LINKS_DELAY_MS = 2500;

interface DisclaimerStageProps {
    canUsePhone: boolean;
    onSignedIn: (result: DeviceSignInSuccess) => void;
}

/**
 * Meet Mera and agree: the picture (SignInPicture), "Your profile stays on your phone" and the quiet
 * protocol line. The bottom block (links, terms line and "I agree") is laid out from the first frame at
 * opacity 0, so nothing moves, and fades in after 2.5 s (at once with a screen reader, Lite or Reduce
 * Motion, where the picture is finished at once too). "I agree" is the phone sign-in (signInWithPhone)
 * with its working, retry, not-bound and unsupported states. The picture takes only the room the words
 * and the button leave; with none left (the largest text) the page scrolls.
 */
export default function DisclaimerStage({ canUsePhone, onSignedIn }: DisclaimerStageProps) {
    const { t } = useTranslation();
    const colors = useColors();
    const insets = useSafeAreaInsets();
    const appLanguage = useAppLanguageStore((s) => s.appLanguage);
    const dir = RTL_LANGUAGES.has(appLanguage) ? 'rtl' : 'ltr';

    const motion = useMotionAllowed();
    const [more, setMore] = useState(!motion);
    const [running, setRunning] = useState(motion);
    const clock = useSharedValue(motion ? 0 : END_MS);
    const screen = useWindowDimensions();
    const onboardingDir = useOnboardingDirection();
    const [areaHeight, setAreaHeight] = useState<number | null>(null);
    // The statement's width once evened out: undefined as laid out, null when evening it took a third line.
    const [even, setEven] = useState<number | null>();
    // The protocol line's widest line, set only when it wraps, so the mark stays beside the words.
    const [protocolWidth, setProtocolWidth] = useState<number>();
    const page = useRef<ScrollViewInstance>(null);
    const [working, setWorking] = useState(false);
    const [failure, setFailure] = useState<DeviceSignInFailureReason | null>(null);
    const [unsupported, setUnsupported] = useState(false);

    useEffect(() => {
        const finish = () => {
            clock.set(END_MS);
            setRunning(false);
            setMore(true);
        };
        if (!motion) {
            finish();
            return;
        }
        let cancelled = false;
        const ids: ReturnType<typeof setTimeout>[] = [];
        AccessibilityInfo.isScreenReaderEnabled()
            .catch(() => false)
            .then((on) => {
                if (cancelled) return;
                if (on) return finish();
                clock.set(withTiming(END_MS, { duration: END_MS, easing: Easing.linear }));
                ids.push(setTimeout(() => setMore(true), LINKS_DELAY_MS), setTimeout(() => setRunning(false), END_MS));
            });
        return () => {
            cancelled = true;
            ids.forEach(clearTimeout);
            cancelAnimation(clock);
        };
    }, [motion, clock]);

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

    // With the largest text, why sign-in cannot go on lands below the fold: scroll to it.
    const showProblem = () => {
        if (!more || (canUsePhone && failure === null && !unsupported)) return;
        page.current?.scrollToEnd();
        page.current?.flashScrollIndicators();
    };
    // Content that changes size answers through onContentSizeChange; a phone known from the start to be
    // unsupported has its size already when the block fades in.
    // eslint-disable-next-line react-hooks/exhaustive-deps
    useEffect(showProblem, [more]);

    // A short phone (the drawing's 375x667) takes the smaller statement.
    const short = screen.height < 700;

    return (
        <ScrollView
            testID="auth-disclaimer"
            ref={page}
            onContentSizeChange={showProblem}
            alwaysBounceVertical={false}
            contentContainerStyle={[styles.root, { paddingBottom: insets.bottom + 16 }]}
        >
            {/* 389: what the drawing leaves under the picture on a short phone. */}
            <View
                testID="sign-in-area"
                style={[styles.area, { minHeight: insets.top, maxHeight: Math.max(insets.top, Math.min(AREA_HEIGHT, screen.height - 389)) }]}
                onLayout={(e) => setAreaHeight(e.nativeEvent.layout.height)}
            >
                {areaHeight !== null ? (
                    <SignInPicture clock={clock} width={screen.width} height={areaHeight} safeTop={insets.top} running={running} />
                ) : null}
            </View>
            <Fade clock={clock} from={600} ms={400} style={short ? styles.statementShort : styles.statement}>
                {/* Two lines of like length, as drawn ("stays / on your phone"): neither platform's own line
                    breaking does that, so the first layout is measured. The text is still invisible then. */}
                <Text
                    accessibilityRole="header"
                    lineBreakStrategyIOS="hangul-word"
                    onTextLayout={({ nativeEvent: { lines } }) => {
                        if (lines.length > 2) setEven(null);
                        else if (lines.length === 2 && even === undefined) setEven(Math.ceil((lines[0].width + lines[1].width) / 2) + 24);
                    }}
                    style={[short ? styles.lineShort : styles.line, text, { color: colors.ink }, even ? { alignSelf: 'center', maxWidth: even } : null]}
                >
                    {t('onboarding.v2.facts.securedBody')}
                </Text>
            </Fade>
            <Fade testID="sign-in-protocol" clock={clock} from={3000} ms={400} style={[styles.protocol, { flexDirection: onboardingDir.row }]}>
                {/* As tall as the text's first line, so the mark sits beside it at every text size. */}
                <View {...DECORATIVE_ICON_A11Y} style={{ height: 20 * screen.fontScale, justifyContent: 'center' }}>
                    <MeraLogo size={20} color={colors.ink2} />
                </View>
                <Text
                    onTextLayout={({ nativeEvent: { lines } }) => {
                        if (lines.length > 1 && !protocolWidth) setProtocolWidth(Math.ceil(Math.max(...lines.map((l) => l.width))) + 1);
                    }}
                    style={[styles.protocolText, text, { color: colors.ink2 }, protocolWidth ? { width: protocolWidth } : null]}
                >
                    {t('auth.firstLaunch.protected', { protocol: t('meraProtocol.title') })}
                </Text>
            </Fade>
            <View style={styles.spacer} />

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
        </ScrollView>
    );
}

const styles = StyleSheet.create({
    // The main button's 20 pt margins, as on every onboarding page.
    root: { flexGrow: 1, paddingHorizontal: 20 },
    // The picture runs to the screen's edges and is the first thing to give way: it only takes free room.
    area: { flexGrow: 1000, flexBasis: 0, marginHorizontal: -20 },
    spacer: { flexGrow: 1 },
    statement: { marginTop: 14 },
    statementShort: { marginTop: 6 },
    line: { fontSize: 28, lineHeight: 40, fontWeight: '600', textAlign: 'center' },
    lineShort: { fontSize: 24, lineHeight: 34, fontWeight: '600', textAlign: 'center' },
    protocol: { marginTop: 12, marginBottom: 16, alignItems: 'flex-start', justifyContent: 'center', gap: 4 },
    protocolText: { flexShrink: 1, fontSize: 13, lineHeight: 20, fontWeight: '600', textAlign: 'center' },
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
