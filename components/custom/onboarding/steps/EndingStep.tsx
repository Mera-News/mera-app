// Setup's last page: points gather into a tick, three things to try, one button (the flow draws it).
// The page starts at the top of the screen, so the field runs under the status bar.
// Nothing here tracks who sees or taps it.
import { MaterialIcons } from '@expo/vector-icons';
import React, { useEffect, useRef } from 'react';
import { useTranslation } from 'react-i18next';
import { AccessibilityInfo, findNodeHandle, ScrollView, StyleSheet, Text, useWindowDimensions, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { DECORATIVE_ICON_A11Y } from '@/components/custom/decorative-icon';
import { useMotionAllowed } from '@/lib/motion-gate';
import { useColors } from '@/lib/theme/tokens';

import { useContinue } from '../flow/continue';
import { useOnboardingDirection } from '../flow/direction';
import { SHEET_MAX_SCALE } from '../parts/BlankSentence';
import { TickPicture } from '../parts/TickPicture';
import { Cue, TrialField, useTrialClock } from '../parts/TrialPicture';

const AI_ROWS = [
    { id: 'ask', icon: 'chat-bubble-outline' },
    { id: 'follow', icon: 'bookmark-add' },
    { id: 'addFacts', icon: 'person-add-alt' },
] as const;
const PLAIN_ROWS = [
    { id: 'search', icon: 'search' },
    { id: 'save', icon: 'bookmark-border' },
    { id: 'browse', icon: 'public' },
] as const;
const TITLE_FROM = 2100;
const ROWS_FROM = [2600, 2800, 3000];

export default function EndingStep({ withAi, onStart }: { withAi: boolean; onStart: () => void }) {
    const { t } = useTranslation();
    const c = useColors();
    const dir = useOnboardingDirection();
    const insets = useSafeAreaInsets();
    const { width, height } = useWindowDimensions();
    const clock = useTrialClock();
    const motion = useMotionAllowed();
    useContinue({ enabled: true, label: t('onboarding.v2.ending.start'), onPress: onStart });

    // iOS cannot focus a view at opacity 0, so the title is focused once it has begun to show.
    const title = useRef<React.ComponentRef<typeof Text>>(null);
    useEffect(() => {
        const timer = setTimeout(() => {
            const tag = title.current && findNodeHandle(title.current);
            if (tag) AccessibilityInfo.setAccessibilityFocus(tag);
        }, motion ? TITLE_FROM + 100 : 100);
        return () => clearTimeout(timer);
    }, [motion]);

    const small = height < 800;
    // The field moves up by what it is short of 432 (TrialField): as far as the tick and the title do.
    const lift = small ? 66 : 0;
    const fieldHeight = 432 - lift;
    const scale = { maxFontSizeMultiplier: SHEET_MAX_SCALE };

    return (
        // Room at the end for the flow's button: 52 high, 16 above the inset.
        <ScrollView style={styles.fill} contentContainerStyle={{ paddingBottom: insets.bottom + 84 }} testID="onboarding-ending">
            <TrialField clock={clock} width={width} height={fieldHeight} />
            <TickPicture clock={clock} top={174 - lift} />
            <View style={[styles.head, { minHeight: small ? 344 : 432, paddingTop: 326 - lift }]} testID="setup-ending-head">
                <Cue clock={clock} from={TITLE_FROM}>
                    <Text {...scale} ref={title} accessibilityRole="header" style={[styles.title, { color: c.ink }]}>
                        {t('onboarding.v2.ending.title')}
                    </Text>
                </Cue>
            </View>
            <View style={[styles.rows, { marginTop: small ? 24 : 60 }]}>
                {(withAi ? AI_ROWS : PLAIN_ROWS).map(({ id, icon }, i) => (
                    <Cue key={id} clock={clock} from={ROWS_FROM[i]}>
                        <View accessible style={[styles.row, { flexDirection: dir.row, borderColor: c.line }]} testID={`setup-ending-row-${id}`}>
                            <MaterialIcons {...DECORATIVE_ICON_A11Y} name={icon} size={24} color={c.ink} />
                            <Text {...scale} style={[styles.label, { color: c.ink }, dir.text]}>
                                {t(`onboarding.v2.ending.${id}`)}
                            </Text>
                        </View>
                    </Cue>
                ))}
            </View>
        </ScrollView>
    );
}

const styles = StyleSheet.create({
    fill: { flex: 1 },
    head: { paddingHorizontal: 20 },
    title: { fontSize: 32, lineHeight: 45, fontWeight: '700', textAlign: 'center' },
    rows: { paddingHorizontal: 28, gap: 12 },
    row: { alignItems: 'center', minHeight: 56, gap: 14, borderWidth: 1, borderRadius: 16, paddingHorizontal: 18, paddingVertical: 8 },
    label: { flex: 1, fontSize: 16, lineHeight: 23, fontWeight: '600' },
});
