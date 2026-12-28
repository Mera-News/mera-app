// Setup's last page: the still light with its check, six things to try once in the app and Start reading.
// The items only name things, so none is a button. The page starts at the top of the screen, so the light
// runs under the status bar. Nothing here tracks who sees or taps it.
import { MaterialIcons } from '@expo/vector-icons';
import React, { useEffect, useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { AccessibilityInfo, findNodeHandle, ScrollView, StyleSheet, Text, useWindowDimensions, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { DECORATIVE_ICON_A11Y } from '@/components/custom/decorative-icon';
import { TrialButton } from '@/components/custom/for-you/locked/trial-offer';
import { Cue, useCueClock } from '@/components/custom/setup-light/cue';
import SetupLightStill from '@/components/custom/setup-light/SetupLightStill';
import SetupRay from '@/components/custom/setup/SetupRay';
import { useMotionAllowed } from '@/lib/motion-gate';
import { useColors } from '@/lib/theme/tokens';

import { useOnboardingDirection } from '../flow/direction';
import { SHEET_MAX_SCALE } from '../parts/BlankSentence';

// `savedSuggestions.saveAction`, not `common.save`: here Save means keeping an article.
const ITEMS = [
    { id: 'save', icon: 'bookmark-border', label: 'savedSuggestions.saveAction' },
    { id: 'check', icon: 'fact-check', label: 'articleMenu.checkFacts' },
    { id: 'share', icon: 'ios-share', label: 'articleDetail.share' },
    { id: 'activity', icon: 'insights', label: 'nav.page.stats' },
    { id: 'export', icon: 'file-download', label: 'savedExport.shareDialogTitle' },
    { id: 'history', icon: 'history', label: 'manageData.exportHistoryTitle' },
] as const;
const TITLE_FROM = 2100;
const ITEMS_FROM = [2600, 2800, 3000];
/** After the page is there. */
const RAY_WAIT_MS = 600;

export default function EndingStep({ onStart }: { onStart: () => void }) {
    const { t } = useTranslation();
    const c = useColors();
    const dir = useOnboardingDirection();
    const insets = useSafeAreaInsets();
    const { width, height } = useWindowDimensions();
    const clock = useCueClock();
    const motion = useMotionAllowed();

    // iOS cannot focus a view at opacity 0, so the title is focused once it has begun to show.
    const title = useRef<React.ComponentRef<typeof Text>>(null);
    useEffect(() => {
        const timer = setTimeout(() => {
            const tag = title.current && findNodeHandle(title.current);
            if (tag) AccessibilityInfo.setAccessibilityFocus(tag);
        }, motion ? TITLE_FROM + 100 : 100);
        return () => clearTimeout(timer);
    }, [motion]);

    const [ray, setRay] = useState(false);
    useEffect(() => {
        const timer = setTimeout(() => setRay(true), RAY_WAIT_MS + (motion ? ITEMS_FROM[2] : 0));
        return () => clearTimeout(timer);
    }, [motion]);

    // The page as drawn, unless it runs under Start reading (a small phone with large text or long words):
    // first the space above the items closes and their columns widen, then their labels stop growing.
    // Each height that does not fit takes one step more. What still does not fit scrolls.
    const [viewHeight, setViewHeight] = useState(0);
    const [contentHeight, setContentHeight] = useState(0);
    const [fit, setFit] = useState({ step: 0, at: 0 });
    if (viewHeight && contentHeight > viewHeight + 1 && contentHeight !== fit.at && fit.step < 2) {
        setFit({ step: fit.step + 1, at: contentHeight });
    }
    const tight = fit.step > 0;

    const small = height < 800;
    const middle = small ? 136 : 188.5;
    const edge = tight ? 12 : 20;
    const gap = tight ? 4 : 8;
    const cell = Math.floor((width - 2 * edge - 2 * gap) / 3);
    const scale = { maxFontSizeMultiplier: SHEET_MAX_SCALE };

    return (
        <View style={styles.fill}>
            <ScrollView
                style={styles.fill}
                testID="onboarding-ending"
                onLayout={(e) => setViewHeight(e.nativeEvent.layout.height)}
                onContentSizeChange={(_width, h) => setContentHeight(h)}
            >
                {/* The field first, the check over it once the page has begun. */}
                {(['field', 'check'] as const).map((part) => (
                    <Cue key={part} clock={clock} from={part === 'field' ? 150 : 1350} style={styles.light}>
                        <SetupLightStill width={width} middle={middle} part={part} />
                    </Cue>
                ))}
                <View style={[styles.head, { paddingTop: (small ? 260 : 326) - (tight ? 44 : 0) }]} testID="setup-ending-head">
                    <Cue clock={clock} from={TITLE_FROM}>
                        <Text {...scale} ref={title} accessibilityRole="header" style={[styles.title, { color: c.ink }]}>
                            {t('onboarding.v2.ending.title')}
                        </Text>
                    </Cue>
                    <Cue clock={clock} from={TITLE_FROM}>
                        <View testID="setup-ending-try" style={{ marginTop: tight ? 16 : 61 }}>
                            <Text {...scale} style={[styles.tryOnceText, { color: c.ink }]}>
                                {t('onboarding.v2.ending.tryOnce')}
                            </Text>
                        </View>
                    </Cue>
                </View>
                <View
                    style={[styles.grid, {
                        flexDirection: dir.row,
                        marginTop: tight ? 8 : small ? 22 : 36,
                        rowGap: tight ? 8 : small ? 18 : 30,
                        columnGap: gap,
                        paddingHorizontal: edge,
                    }]}
                >
                    {ITEMS.map(({ id, icon, label }, i) => (
                        <Cue key={id} clock={clock} from={ITEMS_FROM[i % 3]}>
                            <View accessible style={[styles.item, { width: cell, gap: small ? 8 : 10 }]} testID={`setup-ending-item-${id}`}>
                                <MaterialIcons {...DECORATIVE_ICON_A11Y} name={icon} size={28} color={c.ink} />
                                <Text maxFontSizeMultiplier={fit.step > 1 ? 1 : SHEET_MAX_SCALE} style={[styles.name, { color: c.ink }]}>
                                    {t(label)}
                                </Text>
                            </View>
                        </Cue>
                    ))}
                </View>
            </ScrollView>
            <View style={[styles.button, { paddingBottom: insets.bottom + 16 }]}>
                <SetupRay on={ray}>
                    <TrialButton testID="setup-ending-start" label={t('onboarding.v2.ending.start')} onPress={onStart} />
                </SetupRay>
            </View>
        </View>
    );
}

const styles = StyleSheet.create({
    fill: { flex: 1 },
    light: { position: 'absolute', top: 0, left: 0 },
    head: { paddingHorizontal: 20 },
    title: { fontSize: 32, lineHeight: 45, fontWeight: '700', textAlign: 'center' },
    tryOnceText: { fontSize: 17, lineHeight: 24, fontWeight: '600', textAlign: 'center' },
    grid: { flexWrap: 'wrap', paddingBottom: 8 },
    item: { alignItems: 'center' },
    name: { fontSize: 14.5, lineHeight: 21, fontWeight: '600', textAlign: 'center' },
    button: { paddingHorizontal: 20, paddingTop: 8 },
});
