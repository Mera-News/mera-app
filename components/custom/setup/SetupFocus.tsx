// Where the reader looks during a setup question: the dark cover with a hole round each thing that works, the
// bubble at the button that adds more, and the tab bar's touches. The host draws it over the real screen.
import React, { useEffect, useRef } from 'react';
import { StyleSheet, useWindowDimensions, View } from 'react-native';
import Animated, { FadeIn } from 'react-native-reanimated';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import Svg, { Path } from 'react-native-svg';

import { HEADER_HEIGHT } from '@/components/custom/nav/PageStrip';
import { useKeyboardHeight } from '@/components/custom/onboarding/flow/use-keyboard-up';
import { TAB_BAR_HEIGHT, useTabBarTop } from '@/lib/navigation/tab-bar';
import { setSetupAsked, setSetupBubble, useSetupBubble, useSetupHoles, type SetupHole, type SetupStep } from '@/lib/setup/setup-store';

import SetupBubble, { hasBubble } from './SetupBubble';

export const FADE_MS = 200;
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
    return (
        <>
            <Cover key={step} />
            {bubble && hasBubble(bubble) && !sheet && top !== null ? <SetupBubble step={bubble} top={top} /> : null}
            {/* The closed tabs answer nothing, and a tap on them must not reach the page under a floating bar. */}
            <View style={[styles.tabs, { height: barTop }]} onStartShouldSetResponder={() => true} testID="setup-tabs-off" />
        </>
    );
}

const styles = StyleSheet.create({
    tabs: { position: 'absolute', left: 0, right: 0, bottom: 0 },
});
