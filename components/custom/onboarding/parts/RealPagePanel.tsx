// A layer over a real-looking page: it takes every touch and dims the page, and its one line, Continue
// and the tab it names sit at the bottom at full strength.
import React, { useEffect, useRef } from 'react';
import { AccessibilityInfo, findNodeHandle, Pressable, StyleSheet, Text, View } from 'react-native';
import { useTranslation } from 'react-i18next';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import type { TabId } from '@/components/custom/nav/page-registry';
import { Appear } from '@/components/ui/appear';
import { useMotionAllowed } from '@/lib/motion-gate';
import { useColors } from '@/lib/theme/tokens';

import { useOnboardingDirection } from '../flow/direction';
import { SHEET_MAX_SCALE } from './BlankSentence';
import TabBarPicture from './TabBarPicture';

interface RealPagePanelProps {
    tab: TabId;
    line: string;
    onContinue: () => void;
}

export default function RealPagePanel({ tab, line, onContinue }: RealPagePanelProps) {
    const { t } = useTranslation();
    const c = useColors();
    const dir = useOnboardingDirection();
    const insets = useSafeAreaInsets();
    const motion = useMotionAllowed();
    const lineRef = useRef<React.ElementRef<typeof Text>>(null);
    useEffect(() => {
        const tag = findNodeHandle(lineRef.current);
        if (tag) AccessibilityInfo.setAccessibilityFocus(tag);
    }, [line]);
    const label = t('onboarding.v2.top.continue');
    return (
        <View style={[StyleSheet.absoluteFill, styles.layer]} accessibilityViewIsModal testID="setup-real-page">
            {/* Without motion it is dim from the first frame. */}
            <Appear
                animateOnMount={motion}
                style={[StyleSheet.absoluteFill, { backgroundColor: c.pageDim }]}
                accessibilityElementsHidden
                importantForAccessibility="no-hide-descendants"
                testID="setup-real-page-dim"
            />
            <Appear style={[styles.panel, { backgroundColor: c.surface, borderColor: c.line, paddingBottom: insets.bottom + 8 }]}>
                <Text
                    ref={lineRef}
                    accessibilityRole="header"
                    maxFontSizeMultiplier={SHEET_MAX_SCALE}
                    style={[styles.line, dir.text, { color: c.ink }]}
                >
                    {line}
                </Text>
                <Pressable
                    onPress={onContinue}
                    accessibilityRole="button"
                    accessibilityLabel={label}
                    style={[styles.button, { backgroundColor: c.ink }]}
                    testID="onboarding-continue"
                >
                    <Text maxFontSizeMultiplier={SHEET_MAX_SCALE} style={[styles.label, { color: c.base }]}>
                        {label}
                    </Text>
                </Pressable>
                <TabBarPicture tab={tab} />
            </Appear>
        </View>
    );
}

const styles = StyleSheet.create({
    layer: { justifyContent: 'flex-end' },
    panel: { borderTopLeftRadius: 16, borderTopRightRadius: 16, borderTopWidth: StyleSheet.hairlineWidth, paddingTop: 20 },
    line: { fontSize: 22, lineHeight: 31, fontWeight: '700', marginHorizontal: 20, marginBottom: 16 },
    button: { minHeight: 52, borderRadius: 26, marginHorizontal: 20, alignItems: 'center', justifyContent: 'center' },
    label: { fontSize: 17, lineHeight: 24, fontWeight: '600', textAlign: 'center' },
});
