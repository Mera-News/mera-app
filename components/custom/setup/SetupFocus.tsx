// Where the reader looks during a setup question: the dark cover with a hole round each thing that works, their
// glows, the bubble at the button that adds more, and the tab bar's touches. The host draws it over the real screen.
import React, { useEffect, useRef } from 'react';
import { AccessibilityInfo, Pressable, StyleSheet, useWindowDimensions, View } from 'react-native';
import Animated, { FadeIn, type SharedValue } from 'react-native-reanimated';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import Svg, { Path } from 'react-native-svg';

import { HEADER_HEIGHT } from '@/components/custom/nav/PageStrip';
import { useKeyboardHeight } from '@/components/custom/onboarding/flow/use-keyboard-up';
import { TAB_BAR_HEIGHT, useTabBarTop } from '@/lib/navigation/tab-bar';
import {
    setSetupAsked,
    setSetupBubble,
    useSetupAsked,
    useSetupBubble,
    useSetupHoles,
    useSetupNextLit,
    type SetupHole,
    type SetupStep,
} from '@/lib/setup/setup-store';

import SetupBubble, { hasBubble } from './SetupBubble';
import SetupGlow, { useBreath } from './SetupGlow';
import { setupNotice } from './setup-notice';

const FADE_MS = 200;
/** Then the bubble goes by itself, unless a screen reader is on. */
const BUBBLE_MS = 4000;
/** Between the follow button and its bubble. */
const BUBBLE_GAP = 12;

const hidden = { pointerEvents: 'none', accessibilityElementsHidden: true, importantForAccessibility: 'no-hide-descendants' } as const;

/** The window less its holes, for an even-odd fill: two holes must not overlap. */
export function coverPath(width: number, height: number, holes: readonly SetupHole[]): string {
    const cut = holes.map(({ x, y, w, h, r: corner }) => {
        const r = Math.min(corner, w / 2, h / 2);
        const arc = (dx: number, dy: number) => `a${r} ${r} 0 0 1 ${dx} ${dy}`;
        return `M${x + r} ${y}h${w - 2 * r}${arc(r, r)}v${h - 2 * r}${arc(-r, r)}h${2 * r - w}${arc(-r, -r)}v${2 * r - h}${arc(r, -r)}z`;
    });
    return `M0 0h${width}v${height}h${-width}z${cut.join('')}`;
}

function Cover() {
    const { width, height } = useWindowDimensions();
    const holes = Object.values(useSetupHoles());
    return (
        <Animated.View entering={FadeIn.duration(FADE_MS)} style={StyleSheet.absoluteFill} testID="setup-cover" {...hidden}>
            <Svg width={width} height={height}>
                <Path d={coverPath(width, height, holes)} fill="#000" fillOpacity={0.6} fillRule="evenodd" />
            </Svg>
        </Animated.View>
    );
}

/** Round each lit thing, in its place. */
function Glows({ breath }: { readonly breath: SharedValue<number> }) {
    return Object.entries(useSetupHoles()).map(([name, { x, y, w, h, r, level }]) => (
        <SetupGlow key={name} level={level} r={r} breath={breath} style={{ left: x, top: y, width: w, height: h }} name={name} />
    ));
}

interface SetupFocusProps {
    readonly step: SetupStep;
    readonly added: number | null;
    /** An app sheet is up. */
    readonly sheet: boolean;
}

export default function SetupFocus({ step, added, sheet }: SetupFocusProps) {
    const insets = useSafeAreaInsets();
    const measuredTop = useTabBarTop();
    const barTop = measuredTop !== null && measuredTop > insets.bottom ? measuredTop : insets.bottom + TAB_BAR_HEIGHT;
    const bubble = useSetupBubble();
    const follow = useSetupHoles().follow;

    // The first pick of a question, once each: never for a question that is come back to.
    const had = useRef<{ step: SetupStep; added: number | null }>({ step, added });
    const bubbled = useRef(new Set<SetupStep>());
    useEffect(() => {
        const first = had.current.step === step && had.current.added === 0 && !!added;
        had.current = { step, added };
        if (!added) setSetupBubble(null);
        else if (first && hasBubble(step) && !bubbled.current.has(step)) {
            bubbled.current.add(step);
            setSetupBubble(step);
        }
    }, [step, added]);

    // A pick begun after "are you sure" takes that question back.
    const typing = useKeyboardHeight() > 0;
    useEffect(() => {
        if (typing || sheet) setSetupAsked(false);
    }, [typing, sheet]);

    const top = bubble === 'follow' ? (follow ? follow.y + follow.h + BUBBLE_GAP : null) : insets.top + HEADER_HEIGHT;
    const pointed = !sheet && top !== null && hasBubble(bubble) ? bubble : null;
    const up = pointed !== null;
    useEffect(() => {
        if (!up) return undefined;
        let timer: ReturnType<typeof setTimeout> | undefined;
        let gone = false;
        const go = (read: boolean) => {
            if (!read && !gone) timer = setTimeout(() => setSetupBubble(null), BUBBLE_MS);
        };
        void AccessibilityInfo.isScreenReaderEnabled().then(go, () => go(false));
        return () => {
            gone = true;
            clearTimeout(timer);
        };
    }, [up]);

    // Nothing is lit at "are you sure", and a sheet lights its own.
    const lights = !useSetupAsked() && !sheet;
    const next = useSetupNextLit();
    const breath = useBreath(lights && (next || up));
    return (
        <>
            <Cover key={step} />
            {/* Window points: a right-to-left layout would turn `left` round. */}
            <View style={[StyleSheet.absoluteFill, styles.window]}>{lights ? <Glows breath={breath} /> : null}</View>
            {pointed && top !== null ? <SetupBubble step={pointed} top={top} breath={breath} /> : null}
            {/* Over the closed tabs: a tap says so, and does not reach the page under a floating bar. */}
            <Pressable accessible={false} style={[styles.tabs, { height: barTop }]} onPress={() => setupNotice('tab')} testID="setup-tabs-off" />
        </>
    );
}

const styles = StyleSheet.create({
    window: { direction: 'ltr', pointerEvents: 'none' },
    tabs: { position: 'absolute', left: 0, right: 0, bottom: 0 },
});
