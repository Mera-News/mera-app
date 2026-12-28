import { DECORATIVE_ICON_A11Y } from '@/components/custom/decorative-icon';
import { OriginalViewContext, useReportTranslated } from '@/components/custom/original-view/OriginalView';
import { usePageActiveSource } from '@/components/custom/nav/page-active';
import { Appear } from '@/components/ui/appear';
import { Heading } from '@/components/ui/heading';
import { Popover, PopoverBackdrop, PopoverBody, PopoverContent } from '@/components/ui/popover';
import { Pressable } from '@/components/ui/pressable';
import { ShimmerText, useSweepAllowed } from '@/components/ui/shimmer';
import { Text } from '@/components/ui/text';
import { canonicalizeLanguageCode } from '@/lib/algorithms/language-codes';
import { TYPE_SCALE, tokenFromClassName, type TypeToken } from '@/lib/algorithms/scale';
import {
    retainTranslationInterest,
    translateTextDetailed,
    useTranslationBlocked,
    useTranslationSuppressed,
    subscribeTranslationAvailability,
    useTextTranslationFailed,
} from '@/lib/translation-service';
import { isTranslationQueueActive, subscribeQueueActive, visibilityPriority } from '@/lib/translation-queue';
import { translationCacheKey, useAppLanguageStore } from '@/lib/stores/app-language-store';
import { useTextScale } from '@/lib/typography/TextScaleContext';
import { subscribeScrollTick } from '@/lib/visibility-tick';
import logger from '@/lib/logger';
import { MaterialCommunityIcons, MaterialIcons } from '@expo/vector-icons';
import { useColors } from '@/lib/theme/tokens';
import { NavigationContext } from 'expo-router/react-navigation';
import React, { useCallback, useContext, useEffect, useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { Dimensions, View, useWindowDimensions } from 'react-native';

type MeasurableNode = {
    measureInWindow?: (
        cb: (x: number, y: number, width: number, height: number) => void,
    ) => void;
};

type TextSize = 'xs' | 'sm' | 'md' | 'lg' | 'xl' | '2xl' | '3xl' | '4xl' | '2xs' | '5xl' | '6xl';

/** What a parent learns about the text currently on screen. */
export interface TranslatableDisplayState {
    /** The reader toggled to the original, or it was already in their language. */
    readonly showingOriginal: boolean;
    /** The reader pressed Show original and it is up. */
    readonly toggledToOriginal: boolean;
    readonly displayedText: string;
    /**
     * Canonical language code of `displayedText`: the original's when it is
     * shown, the app language for a translation, 'en' for the English
     * fallback (pending, failed, blocked).
     */
    readonly displayedLanguage: string | null;
    /** The failed glyph is showing: a card root appends the failure to its label. */
    readonly translationFailed: boolean;
}

interface TranslatableProps {
    /** Translatable source. Assumed to be English. */
    readonly text: string;
    /**
     * Original-language version (DB-stored). Shown ONLY when the per-card
     * "Show original" toggle (see `showToggle`) is on or the original language
     * already matches the user's app language. Pending and failed translations
     * show the English `text`, never this: a language the reader may not read
     * is worse than the English we hold. Used as a last resort when `text` is
     * empty.
     */
    readonly originalText?: string;
    /**
     * The language `text` is written in, when the caller knows it. Without it the source is
     * `originalLanguage` when `text` fell back to `originalText`, English when `text` differs from
     * `originalText` (the server's English title), else the service detects it. A source that is
     * already the app language needs no translation.
     */
    readonly textLanguage?: string | null;
    /** BCP-47-ish code of `originalText`'s language (e.g. `hi`, `pt`). When
     *  provided and it matches the current app language, no translation runs. */
    readonly originalLanguage?: string | null;
    /** Render as `<Heading>` instead of `<Text>`. */
    readonly as?: 'text' | 'heading';
    readonly size?: TextSize;
    readonly className?: string;
    readonly style?: Record<string, unknown>;
    readonly numberOfLines?: number;
    readonly maxFontSizeMultiplier?: number;
    readonly bold?: boolean;
    readonly italic?: boolean;
    /**
     * When true, replaces the inline translate icon with a tappable rounded
     * button that lets the user toggle between translated and original text
     * for this instance only (local state, not persisted). Intended for the
     * screen (detail) variant where there is space for it.
     */
    readonly showToggle?: boolean;
    /** What the screen's View original shows, where it is not `originalText` (a card whose title stands in in English). */
    readonly viewOriginal?: string;
    /**
     * Fired (in an effect, never during render) whenever the effective
     * displayed text changes — covers the Show original/Show translation toggle
     * and async translation resolution. Lets a parent (e.g. the detail screen's
     * share sheet) mirror the exact title variant the user is looking at.
     */
    readonly onDisplayChange?: (state: TranslatableDisplayState) => void;
    /**
     * Detail screen only: a machine-translated text ends with a plain,
     * decorative translate glyph. Cards never pass it.
     */
    readonly showTranslatedGlyph?: boolean;
    /**
     * How the failed glyph meets accessibility. `button` (default): a labelled
     * button. `spokenByHost`: still tappable, hidden from the tree, because the
     * host (a card root) speaks the failure in its own label. `decorative`:
     * drawn only, for a text inside another control's visual (a band under an
     * absoluteFill Pressable, a GlyphSafeButton); the host adds
     * `translationFailed` to its own label.
     */
    readonly failedGlyph?: FailedGlyphMode;
    /** Clamps the failed glyph's touch frame to the gaps around this text. */
    readonly glyphReach?: GlyphReach;
    /** Set inside the Text after the last word. Do not pass with `numberOfLines`: the ellipsis would hide it. */
    readonly trailing?: React.ReactNode;
}

/** Loose match so `hi-IN` ≈ `hi`, `zh-Hans` ≈ `zh-CN`, etc. */
function languagesMatch(a: string | null | undefined, b: string | null | undefined): boolean {
    if (!a || !b) return false;
    if (a === b) return true;
    return a.split('-')[0].toLowerCase() === b.split('-')[0].toLowerCase();
}

/** How far the untranslated text dims while its translation is in flight, when
 *  the shimmer cannot run (Lite, Reduce Motion, screen not looked at). */
const TRANSLATING_OPACITY = 0.6;

/** The smallest touch frame iOS asks for. */
const TOUCH_FRAME = 44;

/** Layout keys that belong on a temporary wrapper View, not on the Text inside it. */
const LAYOUT_STYLE_KEYS = new Set([
    'flex', 'flexGrow', 'flexShrink', 'flexBasis', 'alignSelf',
    'width', 'minWidth', 'maxWidth',
    'margin', 'marginTop', 'marginBottom', 'marginLeft', 'marginRight',
    'marginHorizontal', 'marginVertical', 'marginStart', 'marginEnd',
]);
const LAYOUT_CLASS_RE = /^-?(m[trblxyse]?-|flex-(1|auto|none|initial)$|grow|shrink|basis-|w-|min-w-|max-w-|self-)/;

/** Splits a caller's class and style into the wrapper's layout and the Text's typography. */
function splitLayout(className: string | undefined, style: Record<string, unknown> | undefined) {
    const classes = (className ?? '').split(/\s+/).filter(Boolean);
    const outerStyle: Record<string, unknown> = {};
    const innerStyle: Record<string, unknown> = {};
    for (const [k, v] of Object.entries(style ?? {})) (LAYOUT_STYLE_KEYS.has(k) ? outerStyle : innerStyle)[k] = v;
    return {
        outerClass: classes.filter((c) => LAYOUT_CLASS_RE.test(c)).join(' ') || undefined,
        innerClass: classes.filter((c) => !LAYOUT_CLASS_RE.test(c)).join(' ') || undefined,
        outerStyle,
        innerStyle,
    };
}

/** How the failed glyph meets accessibility (see `failedGlyph`). */
export type FailedGlyphMode = 'button' | 'spokenByHost' | 'decorative';

/** How far the failed glyph's touch frame may reach past its own box, per side. */
export interface GlyphReach {
    readonly above: number;
    readonly below: number;
    readonly end: number;
}

/**
 * The glyph at the end of a text: failed (slashed, tooltip on tap) or
 * translated (plain, decorative). The visual is hidden from accessibility and
 * a CHILDLESS Pressable lies over it, reaching past the glyph's box by absolute
 * offsets, so the line never grows and the private-use glyph never surfaces as
 * its own StaticText. The reach is TOUCH_FRAME by default, clamped per side by
 * `reach`, and never back into the text.
 */
function EndGlyph({
    kind,
    fontPx,
    boxHeight,
    mode,
    reach,
    inline,
    open,
    setOpen,
}: {
    kind: 'failed' | 'translated';
    fontPx: number;
    boxHeight: number;
    mode: FailedGlyphMode;
    reach?: GlyphReach;
    /** Inside the Text: iOS reads an inline View as U+FFFC, never as its own
     *  element, so the Text carries the label and the action instead. */
    inline: boolean;
    open: boolean;
    setOpen: (open: boolean) => void;
}) {
    const { t } = useTranslation();
    const colors = useColors();
    const { width: screenWidth } = useWindowDimensions();
    const close = useCallback(() => setOpen(false), [setOpen]);
    const gap = Math.round(fontPx * 0.3);
    const box = { width: fontPx, height: boxHeight, marginLeft: gap };
    const visual = (
        <View
            testID={kind === 'translated' ? 'translatable-translated' : mode === 'decorative' ? 'translatable-failed' : undefined}
            style={{ ...box, marginLeft: 0, alignItems: 'center', justifyContent: 'center' }}
            {...DECORATIVE_ICON_A11Y}
        >
            {kind === 'failed' ? (
                <MaterialCommunityIcons name="translate-off" size={fontPx} color={colors.ink3} />
            ) : (
                <MaterialIcons name="translate" size={fontPx} color={colors.ink3} />
            )}
        </View>
    );
    if (kind === 'translated' || mode === 'decorative') return <View style={box}>{visual}</View>;

    const label = t('feed.translationFailed');
    const side = Math.max(0, (TOUCH_FRAME - fontPx) / 2);
    const vert = Math.max(0, (TOUCH_FRAME - boxHeight) / 2);
    const frame = {
        position: 'absolute' as const,
        top: -Math.min(vert, reach?.above ?? vert),
        bottom: -Math.min(vert, reach?.below ?? vert),
        left: -Math.min(side, gap),
        right: -Math.min(side, reach?.end ?? side),
    };
    return (
        <View style={box}>
            {visual}
            <Popover
                isOpen={open}
                onClose={close}
                placement="top"
                offset={6}
                size="sm"
                // VoiceOver cannot reach portalled popover content; a native modal is on top.
                useRNModal
                trigger={(triggerProps) => (
                    <Pressable
                        {...triggerProps}
                        testID="translatable-failed"
                        onPress={() => setOpen(true)}
                        // A host that speaks the failure in its own label keeps the glyph out of the tree.
                        {...(mode === 'spokenByHost' || inline
                            ? DECORATIVE_ICON_A11Y
                            : { accessibilityRole: 'button' as const, accessibilityLabel: label })}
                        style={frame}
                    />
                )}
            >
                <PopoverBackdrop />
                <PopoverContent style={{ maxWidth: screenWidth - 32 }}>
                    <PopoverBody testID="translatable-failed-tooltip" onAccessibilityEscape={close}>
                        <Text size="sm" className="text-ink">
                            {label}
                        </Text>
                    </PopoverBody>
                </PopoverContent>
            </Popover>
        </View>
    );
}

/** The in-flight text: shimmer when motion may run, else the old static dim. */
function TranslatingText({
    renderCopy,
    outerClass,
    outerStyle,
}: {
    renderCopy: (extra?: Record<string, unknown>) => React.ReactNode;
    outerClass?: string;
    outerStyle: Record<string, unknown>;
}) {
    const sweep = useSweepAllowed();
    return (
        <View testID="translatable-pending" className={outerClass} style={outerStyle}>
            {sweep ? (
                <ShimmerText renderText={(color) => renderCopy({ color })} />
            ) : (
                renderCopy({ opacity: TRANSLATING_OPACITY })
            )}
        </View>
    );
}

/**
 * Calls `onChange(open, rose)` whenever "the reader is looking at this text"
 * (screen focused, its page the visible one, app in front) changes, and once
 * on enabling. Subscribes ONLY while `enabled`: read through listeners, not
 * hooks, so a node with no re-ask owed never re-renders on a tab switch, a page
 * swipe or an app-state change. Called unconditionally (hook order).
 */
function useReaskGate(enabled: boolean, onChange: (open: boolean, rose: boolean) => void, key = '') {
    const navigation = useContext(NavigationContext);
    const page = usePageActiveSource();
    const onChangeRef = useRef(onChange);
    onChangeRef.current = onChange;
    useEffect(() => {
        if (!enabled) return;
        const read = () => (navigation ? navigation.isFocused() : true) && page.isActive() && isTranslationQueueActive();
        let open = read();
        onChangeRef.current(open, false);
        const check = () => {
            const next = read();
            const rose = next && !open;
            open = next;
            onChangeRef.current(next, rose);
        };
        const offs = [page.subscribe(check), subscribeQueueActive(check)];
        if (navigation) offs.push(navigation.addListener('focus', check), navigation.addListener('blur', check));
        return () => offs.forEach((off) => off());
    }, [enabled, navigation, page, key]);
}

/**
 * Holds the service's retry interest in a FAILED text while the reader is
 * looking at it, and lets go otherwise: the service retries on its backoff,
 * in the one queue, only while someone holds interest. No timer here.
 */
function useFailedTextInterest(enabled: boolean, text: string, lang: string, source: string | null) {
    const releaseRef = useRef<(() => void) | null>(null);
    const key = `${lang}::${source ?? ''}::${text}`;
    useReaskGate(
        enabled,
        (open) => {
            if (open && !releaseRef.current) releaseRef.current = retainTranslationInterest(text, lang, source);
            if (!open && releaseRef.current) {
                releaseRef.current();
                releaseRef.current = null;
            }
        },
        key,
    );
    useEffect(() => {
        if (!enabled) return;
        return () => {
            releaseRef.current?.();
            releaseRef.current = null;
        };
    }, [enabled, key]);
}

/** Buffer (in px) around the viewport used to pre-translate items that are
 *  just off-screen, so they don't flash untranslated when scrolled in. */
const VISIBILITY_BUFFER_PX = 200;

/** Both our server-side translator (NLLB-200) and iOS's on-device
 *  translator occasionally emit literal `<unk>` tokens for glyphs they
 *  couldn't map. Strip them and collapse the whitespace they leave behind. */
function stripUnkTokens(value: string): string {
    if (!value.includes('<unk>')) return value;
    return value.replace(/\s*<unk>\s*/g, ' ').replace(/\s+/g, ' ').trim();
}

/*
 * The local `LINE_HEIGHT_RATIO = 1.5` and `SIZE_TO_FONT_PX` table that used to
 * live here are gone.
 *
 * They existed to force a script-safe line box onto translated text, because
 * Tailwind's leading gets tighter as type gets bigger and React Native treats
 * `lineHeight` as a hard box — Devanagari matras and Thai upper vowels were
 * being sliced. That friction is now solved one level down: EVERY step of the
 * scale in `tailwind.config.js` carries an explicit lineHeight at >= 1.4x, so
 * the class this component already renders brings its own headroom.
 *
 * Removing it was not merely tidiness. The injected `lineHeight` was an INLINE
 * style, and an inline style beats the class — so it would have overridden the
 * scaled lineHeight that the in-app text-size control applies, leaving enlarged
 * glyphs crammed into a default-sized line box.
 *
 * (The deleted table is also the receipt for the scale being wrong: it mapped
 * xs->12, sm->14, md->16, i.e. the rem-16 values, while NativeWind's
 * `inlineRem: 14` default was actually rendering those steps at 10.5/12.25/14.)
 */
/**
 * A drop-in replacement for <Text>/<Heading> that auto-translates dynamic server content.
 *
 * Use this for dynamic server-generated text (news titles, AI responses, reasons).
 * For static UI strings (buttons, labels, settings), use `t()` directly.
 *
 * Layout behavior: one Text/Heading element, so it drops into any parent layout
 * exactly as a Text would, EXCEPT while a translation is in flight (a View
 * holding the shimmer) and when a clamped text failed (a row: Text, then the
 * glyph as a sibling, so an ellipsis can never hide it). Those wrappers take
 * the caller's layout props; typography stays on the Text. Never nest this
 * inside another Text.
 *
 * Translation behavior:
 * 1. "Show original" toggled, or the original is already in the app language → the original.
 * 2. A cached translation → the translation (it wins over any earlier failure).
 * 3. Otherwise → the English `text` (pending, failed, blocked, English app).
 *    Translation is asked for once the view is within (or near) the viewport.
 */
const TranslatableDynamic: React.FC<TranslatableProps> = ({
    text,
    originalText,
    originalLanguage,
    textLanguage,
    viewOriginal,
    as = 'text',
    size = 'md',
    className,
    style,
    numberOfLines,
    maxFontSizeMultiplier,
    bold,
    italic,
    showToggle = false,
    onDisplayChange,
    showTranslatedGlyph = false,
    failedGlyph = 'button',
    glyphReach,
    trailing,
}) => {
    const { t } = useTranslation();
    const colors = useColors();
    const textScale = useTextScale();
    const appLanguage = useAppLanguageStore((s) => s.appLanguage);

    // Keep the latest callback in a ref so the notify-effect can depend only on
    // the displayed values, not on an unstable inline callback identity (which
    // would otherwise re-fire — or loop — on every parent render).
    const onDisplayChangeRef = useRef(onDisplayChange);
    onDisplayChangeRef.current = onDisplayChange;

    // Local toggle state: lets the user flip between original and translated
    // text on the detail screen (only when `showToggle` is set).
    const [localShowOriginal, setLocalShowOriginal] = useState(false);

    // The screen's View original (OriginalView).
    const view = useContext(OriginalViewContext);
    const published = viewOriginal ?? originalText;
    const screenOriginal = !!view?.on && !!published;

    const effectiveShowOriginal = screenOriginal || (showToggle && localShowOriginal);

    // If the original is already in the target language, don't translate —
    // just show the original.
    const originalIsTargetLang =
        !!originalText && languagesMatch(originalLanguage, appLanguage);

    // The language `text` is written in: the caller's word, else what the original says, else null
    // (the service detects it). Part of every cache and failure key.
    const textSource = canonicalizeLanguageCode(
        textLanguage
        ?? (originalText == null ? null : text === originalText ? originalLanguage : 'en'),
    ) ?? null;
    const textIsTargetLang = languagesMatch(textSource, appLanguage);

    // The reader should see this text in their language.
    const wantsTranslation =
        !effectiveShowOriginal
        && !!appLanguage
        && (appLanguage !== 'en' || (textSource != null && !languagesMatch(textSource, 'en')))
        && !originalIsTargetLang
        && !textIsTargetLang;

    // Nothing will be translated into this language right now: the OS
    // translator has given up on it (the breaker) or it is not verified yet and
    // the native-call gate is shut (see lib/translation-service). No request
    // goes out; the English `text` shows. Only the breaker block is a failure
    // the reader is told about (the glyph); an unverified language is not.
    const translationSuppressed = useTranslationSuppressed(appLanguage);
    // A PERMANENT block (unsupported language, no translator on the device) is
    // explained by TranslationUnavailablePrompt; "Restart the app" would be false.
    const blockState = useTranslationBlocked(appLanguage);
    const translationBlocked = blockState != null && !blockState.permanent;
    // This text's own failure, kept by the service per (text, language).
    const textFailed = useTextTranslationFailed(text, appLanguage, textSource);

    const needsTranslation = wantsTranslation && !translationSuppressed;

    // Per-key subscription (NOT the whole cache Map). The store mutates the
    // cache in place and bumps `cacheVersion`, so zustand re-runs this selector
    // on every translation completion — but Object.is on the returned string
    // means only the node whose key just landed actually re-renders. Selecting
    // the whole Map here would re-render every mounted TranslatableDynamic on
    // every translation anywhere (2+ per feed card). Read even while
    // suppressed: a translation already held always wins.
    const cachedTranslation = useAppLanguageStore((s) =>
        wantsTranslation ? s.cache.get(translationCacheKey(text, textSource)) : undefined,
    );
    // A request for THIS text is in flight (same per-key subscription shape as
    // above: a boolean, so only this node re-renders when it flips).
    const translationPending = useAppLanguageStore((s) =>
        needsTranslation ? s.pending.has(text) : false,
    );

    const nodeRef = useRef<MeasurableNode | null>(null);
    const setNodeRef = useCallback((node: unknown) => {
        nodeRef.current = node as MeasurableNode | null;
    }, []);
    const [isOnScreen, setIsOnScreen] = useState(false);
    const [sawPending, setSawPending] = useState<string | null>(null);
    // Avoid firing multiple translation requests for the same (text, language) pair.
    const firedRef = useRef<string | null>(null);
    /** Unsubscribes the one-shot re-ask owed to a skipped call (a source model still downloading). */
    const reaskOffRef = useRef<(() => void) | null>(null);
    useEffect(() => () => reaskOffRef.current?.(), []);
    /**
     * Last measured window-space `y`. This IS the node's visible rank, and it is
     * what orders the translation queue — the text nearest the top of the
     * viewport is translated first, the text scrolled past waits.
     *
     * Deliberately measured-y rather than the Feed's `viewabilityConfigCallback
     * Pairs`: it is per-TEXT-NODE rather than per-card, it needs no plumbing
     * through the card components, and it works identically on the Dashboard
     * and Explore lists, which have no viewability config at all. We already
     * measure this value on every visibility check and were throwing it away.
     */
    const lastYRef = useRef(0);
    /**
     * The last request was DROPPED (the route moved on before the OS was
     * asked): the queue working, no glyph, and this node asks again (below).
     * A FAILURE is the service's state (`useTextTranslationFailed`), retried by
     * the service, never re-asked from here.
     */
    const [dropped, setDropped] = useState(false);
    /** The failed glyph's tooltip, here so the Text's accessibility action can open it. */
    const [tooltipOpen, setTooltipOpen] = useState(false);
    /** Bumped to re-run the fire-effect for a re-ask. */
    const [retryToken, setRetryToken] = useState(0);

    // A new app language owes nothing for the old one.
    // The latch too: a request that ended for the language the reader left (dropped or failed) must be asked again on return.
    useEffect(() => {
        firedRef.current = null;
        setDropped(false);
    }, [appLanguage]);

    // Measure the node's window-space position and flip `isOnScreen` if visible.
    const checkVisibility = useCallback(() => {
        const node = nodeRef.current;
        if (!node || typeof node.measureInWindow !== 'function') return;
        try {
            node.measureInWindow((x, y, w, h) => {
                const { width: screenW, height: screenH } = Dimensions.get('window');
                // Horizontally too, with no buffer: a swipe pager keeps its
                // neighbouring panels mounted exactly one screen width to
                // either side at the same `y` (ux2 B3), and those must not
                // count. A horizontal strip card partly on screen still does.
                const visible =
                    y + h > -VISIBILITY_BUFFER_PX &&
                    y < screenH + VISIBILITY_BUFFER_PX &&
                    // A zero-width measure says nothing about x: vertical only.
                    (w === 0 || (x + w > 0 && x < screenW));
                if (visible) {
                    lastYRef.current = y;
                    setIsOnScreen(true);
                }
            });
        } catch {
            // measureInWindow can throw if the node is detached mid-layout; ignore.
        }
    }, []);

    // Reset visibility (and local toggle) when the text prop changes (e.g. FlatList
    // recycling); the effect below re-measures so recycled cells re-check at
    // their new position.
    useEffect(() => {
        setIsOnScreen(false);
        setLocalShowOriginal(false);
        setDropped(false);
        firedRef.current = null;
    }, [text]);

    useEffect(() => {
        // English text is never measured. Deps include needsTranslation so a
        // language switch or a lifted suppression re-runs the ladder.
        if (!needsTranslation) return;
        // RETRY LADDER, not a single shot. Under Fabric, `measureInWindow` on a
        // freshly-mounted (or freshly-recycled) FlatList cell can return without
        // ever invoking its callback — the node has no committed shadow-tree
        // position yet — and there is no error to catch and no second chance:
        // `isOnScreen` simply stays false. That left the first scroll as the
        // only thing that resolved the check, so titles swapped from the
        // original to the translation mid-scroll and re-wrapped (2↔3 lines).
        // Re-asking a few times costs one cheap measure each and self-heals as
        // soon as layout commits. A callback that never fires is NOT treated as
        // visible — an unresolved measure must not translate an off-screen node.
        const ids = [0, 150, 450].map((ms) => setTimeout(checkVisibility, ms));
        return () => ids.forEach(clearTimeout);
    }, [text, needsTranslation, checkVisibility]);

    // Subscribe to scroll ticks until we know the node is on screen. Once visible
    // we drop the subscription — no work after that.
    useEffect(() => {
        if (!needsTranslation) return;
        if (isOnScreen) return;
        const unsubscribe = subscribeScrollTick(checkVisibility);
        return unsubscribe;
    }, [needsTranslation, isOnScreen, checkVisibility]);

    // When suppression lifts — the gate opens because the language was just
    // verified, or a retry cleared the breaker — let a node that had already
    // fired-and-failed (or never fired at all) try once more. `firedRef` is
    // keyed on (text, language), neither of which changed, so without this
    // every node already on screen would stay English until the list recycled
    // it. That matters most right after a successful language switch: the feed
    // behind the picker is exactly the set of nodes that were gated.
    const wasSuppressedRef = useRef(translationSuppressed);
    useEffect(() => {
        if (wasSuppressedRef.current && !translationSuppressed) {
            firedRef.current = null;
            setDropped(false);
        }
        wasSuppressedRef.current = translationSuppressed;
    }, [translationSuppressed]);

    // RE-ASK A DROP. `firedRef` latches on (text, language), and neither
    // changes on a drop, so without this a dropped title (tap a card, the route
    // sweep drops the queued titles, come back) stays English for the session.
    // Gated on the reader looking at this text (screen focused, its page the
    // visible one, app in front): a retry from a screen mounted under a pushed
    // one, or from a warm neighbour page, would compete with what is in front.
    useReaskGate(needsTranslation && dropped, (open) => {
        if (!open) return;
        firedRef.current = null;
        setDropped(false);
        setRetryToken((n) => n + 1);
    });

    // A translation that was cached and is gone (evicted from the bounded cache) is owed again.
    const hadCachedRef = useRef(false);
    useEffect(() => {
        if (hadCachedRef.current && cachedTranslation == null) {
            firedRef.current = null;
            setRetryToken((n) => n + 1);
        }
        hadCachedRef.current = cachedTranslation != null;
    }, [cachedTranslation]);

    // Fire the translation request once we're on screen and still need one.
    useEffect(() => {
        if (!needsTranslation) return;
        if (!isOnScreen) return;
        if (cachedTranslation != null) return;
        if (!text) return;

        const store = useAppLanguageStore.getState();
        if (store.pending.has(text)) return;

        const requestKey = `${text}::${appLanguage}::${textSource ?? ''}`;
        if (firedRef.current === requestKey) return;
        firedRef.current = requestKey;

        store.addPending(text);
        logger.debug('[TranslatableDynamic] Requesting translation', {
            chars: text.length,
            originalLanguage,
            appLanguage,
        });
        // The language this call is FOR. Captured here, checked on completion:
        // the store's `appLanguage` at completion time is not necessarily the
        // one we asked for. A language switch does not (and cannot) stop a call
        // already in flight, so a German result can land after the user has
        // moved to French — and `cacheTranslation` keys the persisted row by
        // whatever the store says NOW. In memory that was self-healing (the Map
        // is replaced on every switch); on disk it would be a permanent
        // wrong-language row that every later launch faithfully reloads.
        const requestedLanguage = appLanguage;

        // Priority = where this node sits on screen right now. Lower is sooner,
        // so the headline at the top of the viewport beats the one the user has
        // already scrolled past, and both beat anything above the fold.
        translateTextDetailed(text, appLanguage, {
            source: textSource,
            priority: visibilityPriority(lastYRef.current),
        }).then((result) => {
            // Both are no-ops for a language the reader has left: the store checks `forLanguage`.
            useAppLanguageStore.getState().removePending(text, requestedLanguage);
            if (result.status === 'ok' && result.text) {
                useAppLanguageStore.getState().cacheTranslation(text, result.text, {
                    forLanguage: requestedLanguage,
                    source: textSource,
                });
                return;
            }
            // Answer for a language the reader has left: the node has already re-fired for the new one.
            if (useAppLanguageStore.getState().appLanguage !== requestedLanguage) return;
            if (result.status === 'dropped') {
                setDropped(true);
                return;
            }
            if (result.status === 'failed') {
                logger.warn('[TranslatableDynamic] Translation failed, showing English', {
                    chars: text.length,
                    originalLanguage,
                    appLanguage,
                });
            }
            if (result.status === 'skipped') {
                reaskOffRef.current?.();
                // A source model is on its way: ask again when any model lands.
                const off = subscribeTranslationAvailability(() => {
                    off();
                    if (useAppLanguageStore.getState().appLanguage !== requestedLanguage) return;
                    firedRef.current = null;
                    setRetryToken((n) => n + 1);
                });
                reaskOffRef.current = off;
            }
            // Anything else (no native attempt was made) is not this text's failure.
        });
    }, [
        needsTranslation,
        isOnScreen,
        appLanguage,
        text,
        cachedTranslation,
        originalLanguage,
        textSource,
        retryToken,
        // `pending` is per text, not per source: when another node's request for this text ends without
        // an answer for this node (other source key, dropped), nothing else would make this one ask.
        translationPending,
    ]);

    // `displayText` and `displayedLanguage` are assigned together, branch by
    // branch — deriving the language separately afterwards would drift from
    // whichever variant actually rendered.
    let displayText: string;
    let displayedLanguage: string | null;
    const originalLanguageCanonical = canonicalizeLanguageCode(originalLanguage);
    const showingOriginal = effectiveShowOriginal || originalIsTargetLang;
    const translated = wantsTranslation && cachedTranslation != null;
    if (showingOriginal) {
        // User asked for the original, or it's already in their language.
        const shownOriginal = screenOriginal ? published : originalText;
        displayText = shownOriginal ?? text;
        displayedLanguage = shownOriginal ? originalLanguageCanonical : 'en';
    } else if (translated) {
        displayText = cachedTranslation;
        displayedLanguage = appLanguage;
    } else if (text) {
        // `text` as written: an English app, or the translation is pending, failed, blocked or
        // not possible. Never the original here: see `originalText`.
        displayText = text;
        displayedLanguage = textSource ?? 'en';
    } else {
        displayText = originalText ?? '';
        displayedLanguage = originalText ? originalLanguageCanonical : 'en';
    }
    displayText = stripUnkTokens(displayText);

    useReportTranslated(!!published && !originalIsTargetLang && (screenOriginal || displayText !== stripUnkTokens(published)));

    // A cached translation always wins over an earlier failure.
    const failed = wantsTranslation && !translated && (textFailed || translationBlocked);
    // While it shows, the service may retry it (its backoff, its queue).
    useFailedTextInterest(failed && textFailed, text, appLanguage, textSource);

    // Notify the parent (in an effect, never during render) whenever the
    // effective displayed text changes.
    useEffect(() => {
        onDisplayChangeRef.current?.({
            showingOriginal,
            toggledToOriginal: effectiveShowOriginal,
            displayedText: displayText,
            displayedLanguage,
            translationFailed: failed,
        });
    }, [showingOriginal, effectiveShowOriginal, displayText, displayedLanguage, failed]);

    // Show the toggle button when: showToggle is on and there is an original to switch to.
    const showToggleButton = showToggle && !!originalText && !originalIsTargetLang;

    // The text on screen is about to be replaced by its translation: the
    // shimmer says so, so the swap (and the re-wrap it can cause) reads as a
    // translation arriving rather than as the card changing under the reader.
    const translating = needsTranslation && !translated && translationPending;
    // The text this mount saw in flight. A translation already cached at mount (a row
    // scrolled back in) never sets it, so only a translation that ARRIVES fades in.
    if (translating && sawPending !== text) setSawPending(text);

    const glyph: 'failed' | 'translated' | null = failed
        ? 'failed'
        : translated && showTranslatedGlyph
            ? 'translated'
            : null;
    const arrived = translated && glyph == null && sawPending === text;
    // A clamped text (cards) puts the glyph beside it, where an ellipsis cannot hide it.
    const clamped = numberOfLines != null;
    const needsWrapper = translating || arrived || (glyph != null && clamped);
    const layout = needsWrapper ? splitLayout(className, style) : null;

    const token: TypeToken = tokenFromClassName(className) ?? (size === 'md' ? 'base' : size);
    const step = TYPE_SCALE[token];
    // A caller's numeric fontSize / lineHeight wins, as it does on the Text, so
    // the glyph row never grows taller than the text it ends.
    const styleFont = typeof style?.fontSize === 'number' ? style.fontSize : null;
    const styleLine = typeof style?.lineHeight === 'number' ? style.lineHeight : null;
    const fontPx = Math.round(styleFont ?? step.fontSize * textScale);
    const linePx = Math.round(styleLine ?? (styleFont != null ? styleFont * (step.lineHeight / step.fontSize) : step.lineHeight * textScale));

    // English in a non-English app: tell the screen reader, and keep Latin LTR in Arabic.
    const englishInForeignApp = displayedLanguage === 'en' && !!appLanguage && appLanguage !== 'en';

    const renderTextNode = (
        children: React.ReactNode,
        extra?: Record<string, unknown>,
        measured = true,
        a11y?: Record<string, unknown>,
    ) => {
        const baseStyle = layout ? layout.innerStyle : (style ?? {});
        const props = {
            ...(measured ? { ref: setNodeRef, onLayout: needsTranslation ? checkVisibility : undefined } : null),
            className: layout ? layout.innerClass : className,
            style: [
                baseStyle,
                englishInForeignApp ? { writingDirection: 'ltr' as const } : null,
                extra ?? null,
            ],
            numberOfLines,
            // Only when asked: an undefined would overwrite Text's own cap.
            ...(maxFontSizeMultiplier ? { maxFontSizeMultiplier } : null),
            bold,
            italic,
            ...(englishInForeignApp ? { accessibilityLanguage: 'en' } : null),
            ...a11y,
        };
        if (as === 'heading') {
            return (
                <Heading size={size} {...props}>
                    {children}
                    {trailing}
                </Heading>
            );
        }
        return (
            <Text size={size} {...props}>
                {children}
                {trailing}
            </Text>
        );
    };

    let body: React.ReactNode;
    if (translating && layout) {
        body = (
            <TranslatingText
                outerClass={layout.outerClass}
                outerStyle={layout.outerStyle}
                renderCopy={(extra) => renderTextNode(displayText, extra, !extra?.color || extra.color === colors.ink2)}
            />
        );
    } else if (glyph && layout) {
        body = (
            <View
                testID="translatable-row"
                className={layout.outerClass}
                style={[
                    { flexDirection: 'row', alignItems: 'flex-end' },
                    // English in an RTL app: keep the glyph after the English text, not mirrored before it.
                    englishInForeignApp ? { direction: 'ltr' as const } : null,
                    layout.outerStyle,
                ]}
            >
                {renderTextNode(displayText, { flexShrink: 1 })}
                <EndGlyph
                    kind={glyph}
                    fontPx={fontPx}
                    boxHeight={linePx}
                    mode={failedGlyph}
                    reach={glyphReach}
                    inline={false}
                    open={tooltipOpen}
                    setOpen={setTooltipOpen}
                />
            </View>
        );
    } else if (glyph) {
        // Unclamped (detail): inline at the end of the text's own last line. The
        // glyph is hidden there, so the Text names itself (no U+FFFC) and, for a
        // failure it speaks, offers the tooltip as an action.
        const speaksFailure = glyph === 'failed' && failedGlyph === 'button';
        const failedLabel = t('feed.translationFailed');
        body = renderTextNode(
            <>
                {displayText}
                <EndGlyph
                    kind={glyph}
                    fontPx={fontPx}
                    boxHeight={fontPx}
                    mode={failedGlyph}
                    reach={glyphReach}
                    inline
                    open={tooltipOpen}
                    setOpen={setTooltipOpen}
                />
            </>,
            undefined,
            true,
            {
                accessibilityLabel: speaksFailure ? `${displayText}, ${failedLabel}` : displayText,
                ...(speaksFailure
                    ? {
                        accessibilityActions: [{ name: 'translationFailed', label: failedLabel }],
                        onAccessibilityAction: (e: { nativeEvent: { actionName: string } }) => {
                            if (e.nativeEvent.actionName === 'translationFailed') setTooltipOpen(true);
                        },
                    }
                    : null),
            },
        );
    } else if (arrived && layout) {
        // The same outer box as the shimmer it replaces; opacity only, so the row's height is set at once.
        body = (
            <View className={layout.outerClass} style={layout.outerStyle}>
                <Appear>{renderTextNode(displayText)}</Appear>
            </View>
        );
    } else {
        body = renderTextNode(displayText);
    }

    if (showToggleButton) {
        const toggleLabel = localShowOriginal ? t('clusterDetail.showTranslation') : t('clusterDetail.showOriginal');
        return (
            <View>
                {body}
                <Pressable
                    onPress={() => setLocalShowOriginal((v) => !v)}
                    accessibilityRole="button"
                    // The toggle text only: the icon is a private-use glyph.
                    accessibilityLabel={toggleLabel}
                    style={{
                        flexDirection: 'row',
                        alignItems: 'center',
                        alignSelf: 'flex-start',
                        marginTop: 6,
                        paddingHorizontal: 10,
                        paddingVertical: 4,
                        borderRadius: 999,
                        backgroundColor: colors.surfaceRaised,
                    }}
                >
                    <MaterialIcons name="translate" size={12} color={colors.ink2} {...DECORATIVE_ICON_A11Y} />
                    <Text size="xs" style={{ color: colors.ink2, marginLeft: 4 }}>
                        {toggleLabel}
                    </Text>
                </Pressable>
            </View>
        );
    }

    return body;
};

export default TranslatableDynamic;
