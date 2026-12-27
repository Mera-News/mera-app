import { MaterialIcons } from '@expo/vector-icons';
import { StatusBar } from 'expo-status-bar';
import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { AccessibilityInfo, Pressable, ScrollView, StyleSheet, Text, useWindowDimensions, View, type LayoutChangeEvent, type ScrollViewInstance } from 'react-native';
import Animated, { useAnimatedStyle, useFrameCallback, useSharedValue, type SharedValue } from 'react-native-reanimated';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { scheduleOnRN } from 'react-native-worklets';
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
import ProtocolRulesDialog, { ProtocolMark } from './ProtocolRulesDialog';
import {
    barAt, BUTTON_MS, cameraAt, DRAWING, during, END_MS, lineWritten, OPEN_AT, sceneOf, sinking, STATUS_BAR_CLEAR_MS, TILE, tileHalf, titleDrop,
    titleSlide, WHITE, writtenAt, type Scene,
} from './welcome-film';
import WelcomeFilm, { TitleBar } from './WelcomeFilm';
import { makeFilm, type Film } from './welcome-lottie';
import WelcomeStill, { WelcomeStart } from './WelcomeStill';

/** The title's size, and the smallest it shrinks to before it takes a second line. */
const TITLE_SIZE = 33, TITLE_MIN = 22;
/** Tall marks (Arabic, Hindi, Thai) reach out of the title's box by up to this. */
const TITLE_BLEED = 9;
/** Wider pages (tablets) stop growing the drawing here. */
const MAX_SCALE = 1.3;
/** A film that has not begun this long after its turn, or falls this far behind, gives way to the still page. */
const PATIENCE_MS = 1500;
/** What the page does at these times of the film. */
const CUES = [STATUS_BAR_CLEAR_MS, BUTTON_MS, END_MS];

interface DisclaimerStageProps {
    /** False while the page is built ahead, under the language list. */
    playing: boolean;
    canUsePhone: boolean;
    onSignedIn: (result: DeviceSignInSuccess) => void;
}

interface Box { y: number; height: number }
type Part = 'page' | 'area' | 'title' | 'words' | 'button';
interface Line { y: number; height: number; width: number }

/**
 * One line of the title, uncovered by the pen: a window slides one way and the text in it the other, so the
 * text stands still. With `overTile` it is also cut off at the tile's lower edge as the tile shrinks away.
 */
function TitleLine({ film, scene, pen, box, line, index, count, overTile, children }: {
    film: SharedValue<number>; scene: Scene; pen: Film['pen']; box: Box; line: Line; index: number; count: number; overTile: boolean; children: React.ReactNode;
}) {
    'use no memo';
    // Only the outer lines have free room for tall marks.
    const above = index === 0 ? TITLE_BLEED : 0, below = index === count - 1 ? TITLE_BLEED : 0;
    const bottom = box.y + line.y + line.height + below;
    const outer = useAnimatedStyle(() => {
        const at = film.get(), written = lineWritten(writtenAt(scene, pen, at), index, count), c = cameraAt(scene, at), drop = titleDrop(scene, c) * scene.u;
        const over = overTile ? Math.max(0, bottom + drop - (c.y + tileHalf(scene, c)) * scene.u) : 0;
        return { opacity: written > 0 ? 1 : 0, transform: [{ translateX: titleSlide(scene, written) }, { translateY: drop - over }] };
    });
    const inner = useAnimatedStyle(() => {
        const at = film.get(), written = lineWritten(writtenAt(scene, pen, at), index, count), c = cameraAt(scene, at), drop = titleDrop(scene, c) * scene.u;
        const over = overTile ? Math.max(0, bottom + drop - (c.y + tileHalf(scene, c)) * scene.u) : 0;
        return { transform: [{ translateX: -titleSlide(scene, written) }, { translateY: over }] };
    });
    return (
        <Animated.View style={[styles.line, { top: box.y + line.y - above, height: line.height + above + below }, outer]}>
            <Animated.View style={[styles.lineText, { top: above - line.y, height: box.height }, inner]}>{children}</Animated.View>
        </Animated.View>
    );
}

/**
 * Meet Mera and agree. The welcome film (welcome-film.ts: a line draws the news, the title and the app
 * icon) plays once and goes on as a quiet loop behind the page's own live text. The text is laid out from
 * the first frame in its final place; the film only uncovers it. Everything the page does goes by the film's
 * one clock, which starts once the first frame is on screen; a film that is not made in time, does not start, or
 * stalls, gives way to the still page, so it never holds the reader. A tap goes to the end;
 * a screen reader starts there; Reduce Motion, Lite and a phone where the film fails get the finished
 * still picture. "Agree" is the phone sign-in (signInWithPhone) with its working, retry, not-bound and
 * unsupported states. The protocol line under the title opens the Mera Protocol's rules. The drawing takes only the room the words and the button leave; with too little left
 * (the largest text) the page scrolls.
 */
export default function DisclaimerStage({ playing, canUsePhone, onSignedIn }: DisclaimerStageProps) {
    // React Compiler takes what the worklets use for changed and builds it again on every render.
    'use no memo';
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
    const [failed, setFailed] = useState(false);
    const live = motion && !failed;
    const [ended, setEnded] = useState(!live);
    const [open, setOpen] = useState(!live);
    const [onTile, setOnTile] = useState(live);
    const begun = useRef(false);
    const clock = useSharedValue(live ? 0 : END_MS);
    // What the page's own views go by: the clock, but it stops at the end of the film, so their styles rest while
    // the loop goes on.
    const film = useSharedValue(live ? 0 : END_MS);
    const loaded = useSharedValue(false);
    // Loaded is not on screen: the first drawing can block the main thread for a moment.
    const shown = useSharedValue(false);
    const [ready, setReady] = useState(false);

    const finish = useCallback(() => {
        clock.set(END_MS);
        film.set(END_MS);
        setOnTile(false);
        setOpen(true);
        setEnded(true);
    }, [clock, film]);
    const fail = useCallback(() => setFailed(true), []);
    const onLoaded = useCallback(() => loaded.set(true), [loaded]);
    const cue = useCallback((at: number) => {
        if (at === 0) begun.current = true;
        else if (at === STATUS_BAR_CLEAR_MS) setOnTile(false);
        else if (at === BUTTON_MS) setOpen(true);
        else setEnded(true);
    }, []);

    useEffect(() => {
        if (!live) return finish();
        if (!playing) return;
        let cancelled = false;
        AccessibilityInfo.isScreenReaderEnabled()
            .catch(() => false)
            .then((on) => { if (on && !cancelled) finish(); });
        return () => { cancelled = true; };
    }, [live, playing, finish]);
    useEffect(() => {
        if (!live || !playing || !active || ended) return;
        let late = setTimeout(() => {
            if (begun.current) late = setTimeout(finish, BUTTON_MS);
            else fail();
        }, PATIENCE_MS);
        return () => clearTimeout(late);
    }, [live, playing, active, ended, finish, fail]);

    // ── Where things stand, once laid out ───────────────────────────────────
    const [boxes, setBoxes] = useState<Partial<Record<Part, Box>>>({});
    const measure = (part: Part) => (e: LayoutChangeEvent) => {
        const { y, height } = e.nativeEvent.layout;
        // A sign-in message moves the button up; the finished film has no more use for its place.
        setBoxes((b) => ((b[part]?.y === y && b[part]?.height === height) || (part === 'button' && ended && b.button) ? b : { ...b, [part]: { y, height } }));
    };
    // One line as wide as the drawing's; below TITLE_MIN it wraps instead. `lines` is null until it fits.
    const [title, setTitle] = useState<{ size: number; lines: Line[] | null }>({ size: TITLE_SIZE, lines: null });
    const fitTitle = (lines: Line[]) => {
        const room = screen.width - 60, total = lines.reduce((sum, l) => sum + l.width, 0);
        setTitle((was) => {
            if (was.size === TITLE_SIZE && total > room) return { size: Math.max(TITLE_MIN, Math.floor((TITLE_SIZE * room * 10) / total) / 10), lines: null };
            const now = lines.map(({ y, height, width }) => ({ y, height, width }));
            return JSON.stringify(was.lines) === JSON.stringify(now) ? was : { size: was.size, lines: now };
        });
    };
    const titleWidth = title.lines && Math.max(...title.lines.map((l) => l.width));
    const { page, area, title: titleBox, words, button } = boxes;
    const scene = useMemo(
        () =>
            page && area && titleBox && button && titleWidth !== null
                ? sceneOf({
                      width: screen.width, height: page.height, safeTop: insets.top, rtl, area: area.height,
                      title: { top: titleBox.y, height: titleBox.height, width: titleWidth },
                      button: { top: button.y, height: button.height, width: screen.width - 40 },
                  })
                : null,
        [page, area, titleBox, button, titleWidth, screen.width, insets.top, rtl],
    );
    // The film is made for this very layout, in small turns; under the language list as a rule.
    const [made, setMade] = useState<Film | null>(null);
    const ink = dark ? WHITE : colors.ink;
    useEffect(() => (live && scene ? makeFilm(scene, ink, setMade, fail) : undefined), [live, scene, ink, fail]);
    const reel = made && made.scene === scene && made.ink === ink ? made : null;
    const pen = reel?.pen;
    useEffect(() => {
        if (reel) return;
        // The page changed under a running film (larger text, a turned tablet): its end, at once.
        if (begun.current) return finish();
        // Before it, the drawn first frame stands in for the next film too.
        loaded.set(false);
        shown.set(false);
        setReady(false);
    }, [reel, finish, loaded, shown]);
    const wordsEnd = words ? words.y + words.height : 0;

    // ── The clock: runs only while this page is in front, or is getting its first frame up under the list ─
    const frames = useFrameCallback(({ timeSincePreviousFrame }) => {
        if (!shown.get()) {
            // Frames in step again after the drawing: it is up. The film starts with the next.
            if (loaded.get() && timeSincePreviousFrame !== null && timeSincePreviousFrame < 50) {
                shown.set(true);
                scheduleOnRN(setReady, true);
            }
            return;
        }
        if (!playing) return;
        const was = clock.get(), at = was + Math.min(100, timeSincePreviousFrame ?? 16);
        clock.set(at);
        film.set(Math.min(END_MS, at));
        if (was === 0) scheduleOnRN(cue, 0);
        for (const time of CUES) if (was < time && at >= time) scheduleOnRN(cue, time);
    }, false);
    const running = (playing || !ready) && live && active && reel !== null;
    useEffect(() => {
        frames.setActive(running);
        return () => frames.setActive(false);
    }, [frames, running]);

    // ── How the film uncovers the text ──────────────────────────────────────
    // Every style reads the clock in its own body: Reanimated does not see a shared value through a helper.
    // Only opacity and transform: a layout property waits for React's own commits, and the film does not.
    // From the tap to the title nothing renders and only the film moves. So the drawn start goes as soon as the
    // film has its own, before the tap as a rule, and the ground under both goes with the title.
    const groundStyle = useAnimatedStyle(() => ({ opacity: !pen || film.get() < pen.times[0] + 100 ? 1 : 0 }));
    const startStyle = useAnimatedStyle(() => ({ opacity: shown.get() ? 0 : 1 }));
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
    // The line opens into the button. The button itself comes over it, whole, when that is done.
    const buttonStyle = useAnimatedStyle(() => ({ opacity: film.get() >= OPEN_AT[1] ? 1 : 0 }));
    const labelStyle = useAnimatedStyle(() => {
        const at = film.get();
        // The line is still settling as it opens; the label rides in it.
        const off = scene && at < OPEN_AT[1] ? (barAt(scene, cameraAt(scene, at), at, 1).y - scene.button.y) * scene.u : 0;
        return { opacity: during(at, OPEN_AT[0] + 20, OPEN_AT[0] + 140), transform: [{ translateY: off }] };
    });

    const scroller = useRef<ScrollViewInstance>(null);
    // The terms' width once evened out: undefined as laid out, null when evening it took a third line.
    const [even, setEven] = useState<number | null>();
    // The links did not fit on one line: no dots between them then, or one would end a line.
    const linkTops = useRef<number[]>([]);
    const [wrapped, setWrapped] = useState(false);
    const [content, setContent] = useState(0);
    const [working, setWorking] = useState(false);
    const [failure, setFailure] = useState<DeviceSignInFailureReason | null>(null);
    const [unsupported, setUnsupported] = useState(false);
    const [rules, setRules] = useState(false);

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
    const protectedBy = t('auth.firstLaunch.protected', { protocol: t('meraProtocol.title') });
    const links = [
        { id: 'privacy', label: t('auth.firstLaunch.privacy'), url: PRIVACY_URL },
        { id: 'terms', label: t('auth.firstLaunch.terms'), url: TERMS_URL },
        { id: 'faq', label: t('auth.firstLaunch.faq'), url: FAQ_URL },
    ];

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
        <View style={styles.page}>
            <ScrollView
                testID="auth-disclaimer"
                ref={scroller}
                onLayout={measure('page')}
                onContentSizeChange={(_, height) => {
                    setContent(height);
                    showProblem();
                }}
                alwaysBounceVertical={false}
                contentContainerStyle={styles.scroll}
            >
                {/* The tile covers the page at first, and its ground is dark in the light theme too. */}
                {playing && onTile ? <StatusBar style="light" /> : null}
                <Pressable testID="welcome-page" accessible={false} disabled={ended} onPress={finish} style={[styles.root, { paddingBottom: insets.bottom + 16 }]}>
                    {/* The first frame, until the film has taken over from it. */}
                    {live && !ended ? (
                        <Animated.View pointerEvents="none" style={[StyleSheet.absoluteFill, { backgroundColor: TILE }, groundStyle]}>
                            <Animated.View style={[StyleSheet.absoluteFill, startStyle]}>{scene ? <WelcomeStart scene={scene} /> : null}</Animated.View>
                        </Animated.View>
                    ) : null}
                    <View testID="welcome-area" onLayout={measure('area')} style={[styles.area, { maxHeight: DRAWING.height * Math.min(MAX_SCALE, screen.width / DRAWING.width) }]} />
                    {/* Under the film the still icon stays hidden; it shows if that comes up empty. */}
                    {scene && ended ? <WelcomeStill scene={scene} ink={ink} field={!live || !reel} /> : null}
                    {live ? (
                        <ErrorBoundary fallback={null} onError={fail}>
                            <WelcomeFilm clock={clock} film={reel} onLoaded={onLoaded} onFail={fail} />
                        </ErrorBoundary>
                    ) : null}
                    {scene && pen && !ended ? <TitleBar time={film} scene={scene} pen={pen} ink={ink} pill={colors.accent} /> : null}
                    {/* The title itself is read from the start, and seen from the end: its lines are written over it. */}
                    <Text
                        accessibilityRole="header"
                        onLayout={measure('title')}
                        onTextLayout={({ nativeEvent: { lines } }) => { if (lines.length) fitTitle(lines); }}
                        style={[hero, { color: ink, opacity: ended ? 1 : 0 }]}
                    >
                        {t('auth.firstLaunch.welcome')}
                    </Text>
                    {scene && pen && titleBox && title.lines && !ended ? (
                        <View pointerEvents="none" accessibilityElementsHidden importantForAccessibility="no-hide-descendants" style={StyleSheet.absoluteFill}>
                            {/* On a light page the title is white over the tile and ink below its edge. */}
                            {(ink === WHITE ? [false] : [false, true]).map((overTile) =>
                                title.lines?.map((line, n, { length }) => (
                                    <TitleLine key={`${overTile}-${n}`} film={film} scene={scene} pen={pen} box={titleBox} line={line} index={n} count={length} overTile={overTile}>
                                        <Text style={[hero, { color: overTile ? WHITE : ink }]}>{t('auth.firstLaunch.welcome')}</Text>
                                    </TitleLine>
                                )),
                            )}
                        </View>
                    ) : null}

                    <Animated.View testID="welcome-words" onLayout={measure('words')} style={[styles.wordsWindow, wordsWindow]}>
                        <Animated.View style={[styles.words, wordsText]}>
                            <View {...quiet}>
                                <Pressable
                                    onPress={() => setRules(true)}
                                    accessibilityRole="button"
                                    accessibilityLabel={`${protectedBy}, ${t('auth.firstLaunch.protectedLine')}`}
                                    testID="welcome-protocol"
                                    style={[styles.protocol, { flexDirection: onboardingDir.row }]}
                                >
                                    <ProtocolMark size={34} color={colors.ink} ground={colors.base} />
                                    <View style={styles.protocolWords}>
                                        <Text style={[styles.protected, onboardingDir.text, { color: colors.ink }]}>{protectedBy}</Text>
                                        <Text style={[styles.profile, onboardingDir.text, { color: dark ? colors.ink2 : colors.ink3 }]}>{t('auth.firstLaunch.protectedLine')}</Text>
                                    </View>
                                </Pressable>
                            </View>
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
                                            {i > 0 && !wrapped ? <Text style={[styles.faint, { color: colors.ink3 }]}>·</Text> : null}
                                            <Pressable
                                                onPress={() => void openInAppBrowser(withAppLanguage(l.url))}
                                                accessibilityRole="link"
                                                testID={`auth-disclaimer-${l.id}`}
                                                onLayout={({ nativeEvent: { layout } }) => {
                                                    linkTops.current[i] = layout.y;
                                                    if (linkTops.current.some((y) => Math.abs(y - layout.y) > 1)) setWrapped(true);
                                                }}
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
                                style={styles.button}
                            >
                                <Animated.View
                                    style={[
                                        StyleSheet.absoluteFill,
                                        styles.pill,
                                        working ? { backgroundColor: colors.surface, borderWidth: 1, borderColor: colors.line } : { backgroundColor: colors.accent },
                                        buttonStyle,
                                    ]}
                                />
                                <Animated.Text style={[styles.buttonText, text, { color: working ? colors.ink3 : colors.onAccent }, labelStyle]}>
                                    {working ? t('auth.deviceSignInWorking') : t('auth.firstLaunch.agree')}
                                </Animated.Text>
                            </Pressable>
                        ) : (
                            <Animated.View style={buttonStyle}>
                                <PhoneUnsupported testID="auth-begin-unsupported" />
                            </Animated.View>
                        )}
                    </View>

                    {failure !== null ? (
                        <View style={styles.failure}>
                            <View style={styles.failureRow}>
                                <MaterialIcons name="error-outline" size={18} color={colors.negative} />
                                <Text testID="auth-device-failure" style={[styles.faint, styles.failureText, text, { color: colors.negative }]}>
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

                </Pressable>
            </ScrollView>
            <ProtocolRulesDialog open={rules} onClose={() => setRules(false)} />
            {/* Text that scrolls must not run under the clock. */}
            {ended && page && content > page.height + 1 ? <View testID="welcome-top" pointerEvents="none" style={[styles.top, { height: insets.top, backgroundColor: colors.base }]} /> : null}
        </View>
    );
}

const styles = StyleSheet.create({
    page: { flex: 1 },
    top: { position: 'absolute', top: 0, left: 0, right: 0 },
    scroll: { flexGrow: 1 },
    // The main button's 20 pt margins, as on every onboarding page.
    root: { flexGrow: 1, paddingHorizontal: 20 },
    // The drawing's room is the first thing to give way: it only takes free room, down to a small icon.
    area: { flexGrow: 1000, flexBasis: 0, minHeight: 200 },
    line: { position: 'absolute', left: 0, right: 0, overflow: 'hidden' },
    // The page's own margins, so the text breaks where the title does.
    lineText: { position: 'absolute', left: 0, right: 0, paddingHorizontal: 20 },
    title: { fontWeight: '700', textAlign: 'center' },
    wordsWindow: { flexGrow: 1, overflow: 'hidden' },
    words: { flexGrow: 1, paddingTop: 20 },
    // One quiet line that opens the rules: no frame, no fill, no chevron.
    protocol: { minHeight: 72, alignItems: 'center', gap: 12, paddingHorizontal: 16 },
    protocolWords: { flexShrink: 1 },
    protected: { fontSize: 17, lineHeight: 24, fontWeight: '600' },
    profile: { fontSize: 14, lineHeight: 20 },
    spacer: { flexGrow: 1, minHeight: 16 },
    faint: { fontSize: 13, lineHeight: 20 },
    terms: { alignSelf: 'center', textAlign: 'center', marginHorizontal: 8 },
    links: { marginTop: 3, flexWrap: 'wrap', alignItems: 'center', justifyContent: 'center' },
    link: { minHeight: 44, paddingHorizontal: 8, justifyContent: 'center' },
    buttonRow: { marginTop: 8 },
    button: { minHeight: 52, justifyContent: 'center', paddingHorizontal: 16 },
    pill: { borderRadius: 26 },
    buttonText: { fontSize: 17, lineHeight: 24, fontWeight: '600', textAlign: 'center', marginVertical: 14 },
    failure: { marginTop: 12, alignItems: 'center', gap: 4 },
    failureRow: { flexDirection: 'row', alignItems: 'center', gap: 6 },
    failureText: { flexShrink: 1 },
    retry: { fontSize: 15, fontWeight: '600', textDecorationLine: 'underline' },
});
