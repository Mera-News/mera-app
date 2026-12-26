import { MaterialIcons } from '@expo/vector-icons';
import { StatusBar } from 'expo-status-bar';
import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { AccessibilityInfo, Pressable, ScrollView, StyleSheet, Text, useWindowDimensions, View, type LayoutChangeEvent, type ScrollViewInstance } from 'react-native';
import Animated, { useAnimatedStyle, useDerivedValue, useFrameCallback, useSharedValue } from 'react-native-reanimated';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { useTranslation } from 'react-i18next';

import { useOnboardingDirection } from '@/components/custom/onboarding/flow/direction';

import { deviceFailureKey } from '@/components/custom/auth/device-sign-in-copy';
import { PhoneUnsupported } from '@/components/custom/auth/stages/parts';
import ErrorBoundary from '@/components/custom/ErrorBoundary';
import { FAQ_URL, PRIVACY_URL, TERMS_URL } from '@/lib/config/branding';
import type { DeviceSignInFailureReason } from '@/lib/device-auth';
import { useAnimationsActive } from '@/lib/hooks/use-is-focused-safe';
import { useMotionAllowed } from '@/lib/motion-gate';
import { useAppLanguageStore } from '@/lib/stores/app-language-store';
import { RTL_LANGUAGES } from '@/lib/supported-languages';
import { useColors, useThemeMode } from '@/lib/theme/tokens';
import { openInAppBrowser, withAppLanguage } from '@/lib/web-browser-utils';

import { signInWithPhone, type DeviceSignInSuccess } from '../useAuthScreen';
import type WelcomeCanvas from './WelcomeCanvas';
import {
    barAt, BUTTON_MS, cameraAt, DRAWING, during, END_MS, mix, OPEN_AT, OUT, penWidth, routeOf, sceneOf, sinking, STATUS_BAR_CLEAR_MS, TILE, tileHalf,
    titleDrop, titleSlide, WHITE, writtenAt,
} from './welcome-film';
import WelcomeStill from './WelcomeStill';

/** The title's size, and the smallest it shrinks to before it takes a second line. */
const TITLE_SIZE = 33, TITLE_MIN = 22;
/** Tall marks (Arabic, Hindi, Thai) reach out of the title's box by up to this. */
const TITLE_BLEED = 9;
/** Wider pages (tablets) stop growing the drawing here. */
const MAX_SCALE = 1.3;

interface DisclaimerStageProps {
    canUsePhone: boolean;
    onSignedIn: (result: DeviceSignInSuccess) => void;
}

interface Box { y: number; height: number }
type Part = 'page' | 'area' | 'title' | 'words' | 'button';

/** Lazy, so app start never pays for Skia. Null where Skia is not in the binary or does not start. */
const loadCanvas = () => (require('./welcome-canvas-loader') as { default: typeof WelcomeCanvas | null }).default;

/**
 * Meet Mera and agree. The welcome film (welcome-film.ts: a line draws the news, the title and the app
 * icon) plays once and goes on as a quiet loop behind the page's own live text. The text is laid out from
 * the first frame in its final place; the film only uncovers it. The legal lines and "I agree" answer from
 * BUTTON_MS, on the page's own timers, so a film that stalls never holds the reader. A tap goes to the end;
 * a screen reader starts there; Reduce Motion, Lite and a phone where Skia does not draw get the finished
 * still picture. "I agree" is the phone sign-in (signInWithPhone) with its working, retry, not-bound and
 * unsupported states. The drawing takes only the room the words and the button leave; with too little left
 * (the largest text) the page scrolls.
 */
export default function DisclaimerStage({ canUsePhone, onSignedIn }: DisclaimerStageProps) {
    const { t } = useTranslation();
    const colors = useColors();
    const dark = useThemeMode() === 'dark';
    const insets = useSafeAreaInsets();
    const screen = useWindowDimensions();
    const onboardingDir = useOnboardingDirection();
    const appLanguage = useAppLanguageStore((s) => s.appLanguage);
    const rtl = RTL_LANGUAGES.has(appLanguage);
    const dir = rtl ? 'rtl' : 'ltr';

    const motion = useMotionAllowed();
    const active = useAnimationsActive();
    const [Film, setFilm] = useState(() => (motion ? loadCanvas() : null));
    const live = motion && Film !== null;
    const [ended, setEnded] = useState(!live);
    const [open, setOpen] = useState(!live);
    const [onTile, setOnTile] = useState(live);
    const clock = useSharedValue(live ? 0 : END_MS);
    const timers = useRef<ReturnType<typeof setTimeout>[]>([]);

    const finish = useCallback(() => {
        timers.current.forEach(clearTimeout);
        timers.current = [];
        clock.set(END_MS);
        setOnTile(false);
        setOpen(true);
        setEnded(true);
    }, [clock]);
    const fail = useCallback(() => setFilm(null), []);

    useEffect(() => {
        if (!live) return finish();
        let cancelled = false;
        AccessibilityInfo.isScreenReaderEnabled()
            .catch(() => false)
            .then((on) => { if (on && !cancelled) finish(); });
        timers.current = [
            setTimeout(() => setOnTile(false), STATUS_BAR_CLEAR_MS),
            setTimeout(() => setOpen(true), BUTTON_MS),
            setTimeout(finish, END_MS),
        ];
        return () => {
            cancelled = true;
            timers.current.forEach(clearTimeout);
        };
    }, [live, finish]);

    // ── Where things stand, once laid out ───────────────────────────────────
    const [boxes, setBoxes] = useState<Partial<Record<Part, Box>>>({});
    const measure = (part: Part) => (e: LayoutChangeEvent) => {
        const { y, height } = e.nativeEvent.layout;
        setBoxes((b) => (b[part]?.y === y && b[part]?.height === height ? b : { ...b, [part]: { y, height } }));
    };
    // One line as wide as the drawing's; below TITLE_MIN it wraps instead. `width` is null until it fits.
    const [title, setTitle] = useState<{ size: number; width: number | null }>({ size: TITLE_SIZE, width: null });
    const fitTitle = (lines: { width: number }[]) => {
        const room = screen.width - 60, total = lines.reduce((sum, l) => sum + l.width, 0);
        const width = Math.max(...lines.map((l) => l.width));
        setTitle((was) => {
            if (was.size === TITLE_SIZE && total > room) return { size: Math.max(TITLE_MIN, Math.floor((TITLE_SIZE * room * 10) / total) / 10), width: null };
            return was.width === width ? was : { size: was.size, width };
        });
    };
    const { page, area, title: titleBox, words, button } = boxes;
    const scene = useMemo(
        () =>
            page && area && titleBox && button && title.width !== null
                ? sceneOf({
                      width: screen.width, height: page.height, safeTop: insets.top, rtl, area: area.height,
                      title: { top: titleBox.y + TITLE_BLEED, height: titleBox.height - 2 * TITLE_BLEED, width: title.width },
                      button: { top: button.y, height: button.height, width: screen.width - 40 },
                  })
                : null,
        [page, area, titleBox, button, title.width, screen.width, insets.top, rtl],
    );
    const route = useMemo(() => (live && scene ? routeOf(scene) : null), [live, scene]);
    const pen = useMemo(
        () => (route ? { times: route.times.slice(route.under[0], route.under[1] + 1), xs: route.xs.slice(route.under[0], route.under[1] + 1) } : null),
        [route],
    );
    const wordsEnd = words ? words.y + words.height : 0;

    // ── The clock: runs only while this page is in front, and stops with it ─
    const frames = useFrameCallback(({ timeSincePreviousFrame }) => {
        clock.set(clock.get() + Math.min(100, timeSincePreviousFrame ?? 0));
    }, false);
    const running = live && active && route !== null;
    useEffect(() => {
        frames.setActive(running);
        return () => frames.setActive(false);
    }, [frames, running]);
    // Stands still from the end of the film, so the text's styles stop working while the loop goes on.
    const film = useDerivedValue(() => Math.min(END_MS, clock.get()));

    // ── How the film uncovers the text ──────────────────────────────────────
    // Each window slides one way and its content the other, so the text stands still. Every style reads
    // the clock in its own body: Reanimated does not see a shared value through a helper.
    const groundStyle = useAnimatedStyle(() => ({ opacity: film.get() < 1000 ? 1 : 0 }));
    const titleWindow = useAnimatedStyle(() => {
        const at = film.get();
        if (at >= END_MS) return { opacity: 1, transform: [{ translateX: 0 }, { translateY: 0 }] };
        if (!scene || !pen) return { opacity: 0, transform: [{ translateX: 0 }, { translateY: 0 }] };
        const written = writtenAt(scene, pen, at);
        return { opacity: written > 0 ? 1 : 0, transform: [{ translateX: titleSlide(scene, written) }, { translateY: titleDrop(scene, cameraAt(scene, at)) * scene.u }] };
    });
    const titleText = useAnimatedStyle(() => {
        const at = film.get();
        return { transform: [{ translateX: at >= END_MS || !scene || !pen ? 0 : -titleSlide(scene, writtenAt(scene, pen, at)) }] };
    });
    // The white title, over the tile: cut off at the tile's lower edge as the tile shrinks away from it.
    const tileWindow = useAnimatedStyle(() => {
        const at = film.get();
        if (!scene || !pen) return { opacity: 0, transform: [{ translateX: 0 }, { translateY: 0 }] };
        const c = cameraAt(scene, at), drop = titleDrop(scene, c) * scene.u, written = writtenAt(scene, pen, at);
        const over = Math.max(0, (scene.title.y + scene.title.half - c.y - tileHalf(scene, c)) * scene.u + drop + TITLE_BLEED);
        return { opacity: written > 0 && at < END_MS ? 1 : 0, transform: [{ translateX: titleSlide(scene, written) }, { translateY: drop - over }] };
    });
    const tileText = useAnimatedStyle(() => {
        const at = film.get();
        if (!scene || !pen) return { transform: [{ translateX: 0 }, { translateY: 0 }] };
        const c = cameraAt(scene, at), drop = titleDrop(scene, c) * scene.u;
        const over = Math.max(0, (scene.title.y + scene.title.half - c.y - tileHalf(scene, c)) * scene.u + drop + TITLE_BLEED);
        return { transform: [{ translateX: -titleSlide(scene, writtenAt(scene, pen, at)) }, { translateY: over }] };
    });
    const wordsWindow = useAnimatedStyle(() => {
        const at = film.get();
        if (at >= END_MS) return { opacity: 1, transform: [{ translateY: 0 }] };
        if (!scene || !sinking(at)) return { opacity: 0, transform: [{ translateY: 0 }] };
        return { opacity: 1, transform: [{ translateY: -Math.max(0, wordsEnd - barAt(scene, cameraAt(scene, at), at, 1).y * scene.u) }] };
    });
    const wordsText = useAnimatedStyle(() => {
        const at = film.get();
        const hidden = at >= END_MS || !scene || !sinking(at) ? 0 : Math.max(0, wordsEnd - barAt(scene, cameraAt(scene, at), at, 1).y * scene.u);
        return { transform: [{ translateY: hidden }] };
    });
    // The line opens into the button. Until then the pill keeps its height, for the layout to be measured.
    const pill = useAnimatedStyle(() => {
        const at = film.get(), up = during(at, OPEN_AT[0], OPEN_AT[1], OUT);
        if (up >= 1) return { opacity: 1, maxHeight: 9999 };
        if (up <= 0 || !scene) return { opacity: 0, maxHeight: 9999 };
        return { opacity: 1, maxHeight: mix(penWidth(cameraAt(scene, at)), scene.button.height, up) * scene.u };
    });
    const pillInk = useAnimatedStyle(() => ({ opacity: 1 - during(film.get(), OPEN_AT[0], OPEN_AT[1], OUT) }));

    const scroller = useRef<ScrollViewInstance>(null);
    // The terms' width once evened out: undefined as laid out, null when evening it took a third line.
    const [even, setEven] = useState<number | null>();
    const [working, setWorking] = useState(false);
    const [failure, setFailure] = useState<DeviceSignInFailureReason | null>(null);
    const [unsupported, setUnsupported] = useState(false);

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

    const ink = dark ? WHITE : colors.ink;
    const quiet = open ? null : ({ pointerEvents: 'none', accessibilityElementsHidden: true, importantForAccessibility: 'no-hide-descendants' } as const);
    const hero = [styles.title, text, { fontSize: title.size, lineHeight: Math.ceil(title.size * 1.45) }];

    // With the largest text, why sign-in cannot go on lands below the fold: scroll to it.
    const showProblem = () => {
        if (!open || (canUsePhone && failure === null && !unsupported)) return;
        scroller.current?.scrollToEnd();
        scroller.current?.flashScrollIndicators();
    };
    // Content that changes size answers through onContentSizeChange; a phone known from the start to be
    // unsupported has its size already when the block shows.
    // eslint-disable-next-line react-hooks/exhaustive-deps
    useEffect(showProblem, [open]);

    return (
        <ScrollView
            testID="auth-disclaimer"
            ref={scroller}
            onLayout={measure('page')}
            onContentSizeChange={showProblem}
            alwaysBounceVertical={false}
            contentContainerStyle={styles.scroll}
        >
            {/* The tile covers the page at first, and its ground is dark in the light theme too. */}
            {onTile ? <StatusBar style="light" /> : null}
            <Pressable testID="welcome-page" accessible={false} disabled={ended} onPress={finish} style={[styles.root, { paddingBottom: insets.bottom + 16 }]}>
                {/* The tile's colour until the canvas has drawn its first frame. */}
                {live && !ended ? <Animated.View pointerEvents="none" style={[StyleSheet.absoluteFill, { backgroundColor: TILE }, groundStyle]} /> : null}
                <View testID="welcome-area" onLayout={measure('area')} style={[styles.area, { maxHeight: DRAWING.height * Math.min(MAX_SCALE, screen.width / DRAWING.width) }]} />
                <Animated.View onLayout={measure('title')} style={[styles.titleWindow, titleWindow]}>
                    <Animated.Text
                        accessibilityRole="header"
                        onTextLayout={({ nativeEvent: { lines } }) => { if (lines.length) fitTitle(lines); }}
                        style={[hero, { color: ink }, titleText]}
                    >
                        {t('auth.firstLaunch.welcome')}
                    </Animated.Text>
                </Animated.View>
                {/* Under the live canvas the still icon stays hidden; it shows if that canvas comes up empty. */}
                {scene && ended ? <WelcomeStill scene={scene} ink={ink} field={!live} /> : null}
                {live && scene && route ? (
                    <ErrorBoundary fallback={null} onError={fail}>
                        <Film clock={clock} scene={scene} route={route} ink={ink} onFail={fail} />
                    </ErrorBoundary>
                ) : null}

                <Animated.View testID="welcome-words" onLayout={measure('words')} style={[styles.wordsWindow, wordsWindow]}>
                    <Animated.View style={[styles.words, wordsText]}>
                        <Text style={[styles.protected, text, { color: colors.ink }]}>
                            {t('auth.firstLaunch.protected', { protocol: t('meraProtocol.title') })}
                        </Text>
                        <Text style={[styles.profile, text, { color: dark ? colors.ink2 : colors.ink3 }]}>{t('onboarding.v2.facts.securedBody')}</Text>
                        <View style={styles.spacer} />
                        <View testID="auth-disclaimer-more" {...quiet}>
                            {/* Two lines of like length, as drawn: neither platform's own line breaking does that
                                on both, so the first layout is measured. */}
                            <Text
                                lineBreakStrategyIOS="hangul-word"
                                onTextLayout={({ nativeEvent: { lines } }) => {
                                    if (lines.length > 2) setEven(null);
                                    else if (lines.length === 2 && even === undefined) setEven(Math.ceil((lines[0].width + lines[1].width) / 2) + 24);
                                }}
                                style={[styles.faint, styles.terms, text, { color: colors.ink3 }, even ? { maxWidth: even } : null]}
                            >
                                {t('auth.firstLaunch.disclaimerTerms')}
                            </Text>
                            <View style={[styles.links, { flexDirection: onboardingDir.row }]}>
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
                        </View>
                    </Animated.View>
                </Animated.View>

                <View testID="welcome-button" onLayout={measure('button')} style={styles.buttonRow} {...quiet}>
                    {canUsePhone ? (
                        <Pressable
                            onPress={() => void agree()}
                            disabled={working}
                            accessibilityRole="button"
                            accessibilityLabel={working ? t('auth.deviceSignInWorking') : t('auth.firstLaunch.agree')}
                            accessibilityState={{ busy: working, disabled: working }}
                            testID="consent-accept"
                            // The pill inside opens during the film; the button keeps its place and size.
                            style={[styles.button, button && !ended ? { height: button.height } : null]}
                        >
                            <Animated.View
                                style={[
                                    styles.pill,
                                    working ? { backgroundColor: colors.surface, borderWidth: 1, borderColor: colors.line } : { backgroundColor: colors.accent },
                                    pill,
                                ]}
                            >
                                {ended ? null : <Animated.View style={[StyleSheet.absoluteFill, { backgroundColor: ink }, pillInk]} />}
                                <Text style={[styles.buttonText, text, { color: working ? colors.ink3 : colors.onAccent }]}>
                                    {working ? t('auth.deviceSignInWorking') : t('auth.firstLaunch.agree')}
                                </Text>
                            </Animated.View>
                        </Pressable>
                    ) : (
                        <Animated.View style={pill}>
                            <PhoneUnsupported testID="auth-begin-unsupported" />
                        </Animated.View>
                    )}
                </View>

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
                {unsupported ? (
                    <View style={styles.failure}>
                        <PhoneUnsupported testID="auth-device-unsupported" />
                    </View>
                ) : null}

                {live && !ended && titleBox ? (
                    <Animated.View
                        pointerEvents="none"
                        accessibilityElementsHidden
                        importantForAccessibility="no-hide-descendants"
                        style={[styles.titleWindow, styles.overTile, { top: titleBox.y, height: titleBox.height }, tileWindow]}
                    >
                        <Animated.Text style={[hero, { color: WHITE }, tileText]}>{t('auth.firstLaunch.welcome')}</Animated.Text>
                    </Animated.View>
                ) : null}
            </Pressable>
        </ScrollView>
    );
}

const styles = StyleSheet.create({
    scroll: { flexGrow: 1 },
    // The main button's 20 pt margins, as on every onboarding page.
    root: { flexGrow: 1, paddingHorizontal: 20 },
    // The drawing's room is the first thing to give way: it only takes free room, down to a small icon.
    area: { flexGrow: 1000, flexBasis: 0, minHeight: 200 },
    titleWindow: { marginHorizontal: -20, marginVertical: -TITLE_BLEED, paddingHorizontal: 20, paddingVertical: TITLE_BLEED, overflow: 'hidden' },
    overTile: { position: 'absolute', left: 0, right: 0, marginHorizontal: 0, marginVertical: 0 },
    title: { fontWeight: '700', textAlign: 'center' },
    wordsWindow: { flexGrow: 1, overflow: 'hidden' },
    words: { flexGrow: 1, paddingTop: 20 },
    protected: { fontSize: 18, lineHeight: 26, fontWeight: '600', textAlign: 'center' },
    profile: { marginTop: 6, fontSize: 15, lineHeight: 22, textAlign: 'center' },
    spacer: { flexGrow: 1, minHeight: 16 },
    faint: { fontSize: 13, lineHeight: 20 },
    terms: { alignSelf: 'center', textAlign: 'center', marginHorizontal: 8 },
    links: { marginTop: 3, flexWrap: 'wrap', alignItems: 'center', justifyContent: 'center' },
    link: { minHeight: 44, paddingHorizontal: 8, justifyContent: 'center' },
    buttonRow: { marginTop: 8 },
    button: { minHeight: 52, justifyContent: 'center' },
    pill: { borderRadius: 26, overflow: 'hidden', justifyContent: 'center', paddingHorizontal: 16 },
    buttonText: { fontSize: 17, lineHeight: 24, fontWeight: '600', textAlign: 'center', marginVertical: 14 },
    failure: { marginTop: 12, alignItems: 'center', gap: 4 },
    failureRow: { flexDirection: 'row', alignItems: 'center', gap: 6 },
    retry: { fontSize: 15, fontWeight: '600', textDecorationLine: 'underline' },
});
