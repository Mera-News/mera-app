// Setup's bubble at the button that adds more, after a question's first pick. It never takes a touch.
import React from 'react';
import { useTranslation } from 'react-i18next';
import { StyleSheet, View } from 'react-native';
import Animated, { FadeIn, FadeOut, type SharedValue } from 'react-native-reanimated';

import { Text } from '@/components/ui/text';
import type { SetupStep } from '@/lib/setup/setup-store';
import { useColors } from '@/lib/theme/tokens';

import SetupGlow from './SetupGlow';

const FADE_MS = 200;
const CORNER = 16;
const BUBBLES = {
    live: { width: 162, words: 'onboarding.v2.card.morePlaces' },
    trust: { width: 178, words: 'onboarding.v2.card.morePublications' },
    follow: { width: 178, words: 'onboarding.v2.card.moreStories' },
} as const;
const END = 14;

export type BubbleStep = keyof typeof BUBBLES;
export const hasBubble = (step: SetupStep | null): step is BubbleStep => step !== null && step in BUBBLES;
/** The width a bubble covers at the screen's end. */
export const bubbleRoom = (step: SetupStep | null): number => (hasBubble(step) ? BUBBLES[step].width + END : 0);

interface SetupBubbleProps {
    readonly step: BubbleStep;
    readonly top: number;
    /** Shared with the button it points at. */
    readonly breath: SharedValue<number>;
}

export default function SetupBubble({ step, top, breath }: SetupBubbleProps) {
    const { t } = useTranslation();
    const colors = useColors();
    const look = { backgroundColor: colors.panel, borderColor: colors.panelBorder };
    return (
        <Animated.View
            entering={FadeIn.duration(FADE_MS)}
            exiting={FadeOut.duration(FADE_MS)}
            pointerEvents="none"
            style={[styles.at, { top, width: BUBBLES[step].width }]}
            testID="setup-bubble"
        >
            <SetupGlow level="next" r={CORNER} breath={breath} name="bubble" />
            <View style={[styles.box, look]}>
                <Text accessibilityLiveRegion="polite" style={[styles.words, { color: colors.ink }]}>
                    {t(BUBBLES[step].words)}
                </Text>
            </View>
            {/* A rotated square half over the top edge, as the Mera button's tooltip points. */}
            <View style={[styles.pointer, look]} />
        </Animated.View>
    );
}

const styles = StyleSheet.create({
    at: { position: 'absolute', end: END },
    box: { borderWidth: 1, borderRadius: CORNER, paddingHorizontal: 14, paddingTop: 11, paddingBottom: 12, boxShadow: '0 6px 18px rgba(0,0,0,0.3)' },
    words: { fontSize: 17, lineHeight: 24, fontWeight: '600' },
    pointer: { position: 'absolute', top: -8, end: 7, width: 16, height: 16, borderTopWidth: 1, borderStartWidth: 1, transform: [{ rotate: '45deg' }] },
});
