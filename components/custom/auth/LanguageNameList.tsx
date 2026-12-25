// The ONE language list, for first launch (first-launch/LanguageStage) and
// Settings > Language: only the language names, each in its own script, centred
// and large, the phone's language first (language-options.ts). The picked name
// stays ink and the rest fade; with nothing picked every name is ink. The list
// ends fade into the page. It picks nothing itself: the host owns the switch.
// Also the iOS banner shown while Apple's download sheet is up.

import React, { useEffect, useState } from 'react';
import { AccessibilityInfo, FlatList, Pressable, StyleSheet, Text, View, type StyleProp, type ViewStyle } from 'react-native';
import Svg, { Defs, LinearGradient, Rect, Stop } from 'react-native-svg';

import { Appear } from '@/components/ui/appear';
import i18n, { ensureLocale } from '@/lib/i18n';
import { RTL_LANGUAGES } from '@/lib/supported-languages';
import { useColors } from '@/lib/theme/tokens';

/** How far the list's own ends fade into the page. */
const FADE = 32;

interface LanguageNameListProps {
    readonly languages: readonly { code: string; endonym: string; accessibilityLanguage: string }[];
    readonly picked: string | null;
    /** No picks while true (a switch or a check is running). */
    readonly locked: boolean;
    readonly onPick: (code: string) => void;
    /** Rows are `${testIDPrefix}-${code}`, names `${testIDPrefix}-name-${code}`. */
    readonly testIDPrefix: string;
    readonly testID?: string;
    readonly style?: StyleProp<ViewStyle>;
}

export default function LanguageNameList({ languages, picked, locked, onPick, testIDPrefix, testID, style }: LanguageNameListProps) {
    const colors = useColors();
    const [width, setWidth] = useState(0);
    return (
        <View style={[styles.listBox, style]} onLayout={(e) => setWidth(e.nativeEvent.layout.width)} testID={testID}>
            <FlatList
                data={languages}
                keyExtractor={(l) => l.code}
                pointerEvents={locked ? 'none' : 'auto'}
                accessibilityRole="radiogroup"
                contentContainerStyle={styles.listContent}
                renderItem={({ item }) => {
                    const chosen = item.code === picked;
                    return (
                        <Pressable
                            onPress={() => onPick(item.code)}
                            accessibilityRole="radio"
                            accessibilityState={{ checked: chosen }}
                            accessibilityLabel={item.endonym}
                            accessibilityLanguage={item.accessibilityLanguage}
                            testID={`${testIDPrefix}-${item.code}`}
                            style={styles.row}
                        >
                            <Text
                                testID={`${testIDPrefix}-name-${item.code}`}
                                // At the largest text a name shrinks to its line instead of breaking inside a word.
                                numberOfLines={1}
                                adjustsFontSizeToFit
                                style={[styles.name, { color: picked === null || chosen ? colors.ink : colors.ink3 }]}
                            >
                                {item.endonym}
                            </Text>
                        </Pressable>
                    );
                }}
            />
            <ListEdgeFades width={width} color={colors.base} testIDPrefix={testIDPrefix} />
        </View>
    );
}

/** iOS: up while Apple's download sheet is, in the language being fetched (`useLanguageDownloadNotice`). */
export function LanguageBanner({ code, top, testID }: { readonly code: string | null; readonly top: number; readonly testID: string }) {
    const colors = useColors();
    if (!code) return null;
    ensureLocale(code);
    const lt = i18n.getFixedT(code);
    return (
        <Appear
           
            accessibilityLiveRegion="polite"
            style={[styles.banner, { top, backgroundColor: colors.surface, borderColor: colors.line }]}
            testID={testID}
        >
            <Text style={[styles.bannerText, { color: colors.ink, writingDirection: RTL_LANGUAGES.has(code) ? 'rtl' : 'ltr' }]}>
                {lt('auth.firstLaunch.iosBanner')}
            </Text>
        </Appear>
    );
}

/**
 * The list's top and bottom ends fade into the page colour, so a name scrolling out reads as leaving
 * rather than cut. Drawn at the measured width (an SVG sized "100%" keeps its first size on iOS).
 * Not drawn under Reduce Transparency, where the list simply ends at its box.
 */
function ListEdgeFades({ width, color, testIDPrefix }: { width: number; color: string; testIDPrefix: string }) {
    const [reduced, setReduced] = useState(false);
    useEffect(() => {
        AccessibilityInfo.isReduceTransparencyEnabled()
            .then(setReduced)
            .catch(() => undefined);
        const sub = AccessibilityInfo.addEventListener('reduceTransparencyChanged', setReduced);
        return () => sub.remove();
    }, []);
    if (reduced || width === 0) return null;
    const edge = (at: 'top' | 'bottom') => (
        <Svg
            key={at}
            width={width}
            height={FADE}
            pointerEvents="none"
            style={[styles.fade, at === 'top' ? { top: 0 } : { bottom: 0 }]}
            testID={`${testIDPrefix}-fade-${at}`}
        >
            <Defs>
                <LinearGradient id={`fade-${at}`} x1="0" y1="0" x2="0" y2="1">
                    <Stop offset="0" stopColor={color} stopOpacity={at === 'top' ? 1 : 0} />
                    <Stop offset="1" stopColor={color} stopOpacity={at === 'top' ? 0 : 1} />
                </LinearGradient>
            </Defs>
            <Rect x={0} y={0} width={width} height={FADE} fill={`url(#fade-${at})`} />
        </Svg>
    );
    return (
        <>
            {edge('top')}
            {edge('bottom')}
        </>
    );
}

const styles = StyleSheet.create({
    listBox: { flex: 1 },
    listContent: { paddingVertical: FADE },
    row: { minHeight: 52, paddingHorizontal: 20, paddingVertical: 4, alignItems: 'center', justifyContent: 'center' },
    // 1.5 times the size, so no script is clipped (Devanagari matras, Thai and Arabic marks).
    name: { fontSize: 34, lineHeight: 51, fontWeight: '700', textAlign: 'center', alignSelf: 'stretch' },
    fade: { position: 'absolute', left: 0 },
    banner: { position: 'absolute', left: 16, right: 16, borderRadius: 14, borderWidth: StyleSheet.hairlineWidth, paddingVertical: 14, paddingHorizontal: 16 },
    bannerText: { fontSize: 16, lineHeight: 24, fontWeight: '600', textAlign: 'center' },
});
