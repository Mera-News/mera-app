// The Mera Protocol in one screen, opened from the welcome page's quiet line: the one rule, what stays, what
// leaves, and a way to the full rules on the website.
import { MaterialIcons } from '@expo/vector-icons';
import React, { useEffect, useRef } from 'react';
import { useTranslation } from 'react-i18next';
import { Modal, Platform, Pressable, ScrollView, StyleSheet, Text, useWindowDimensions, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { DECORATIVE_ICON_A11Y } from '@/components/custom/decorative-icon';
import MeraLogo from '@/components/custom/MeraLogo';
import { useOnboardingDirection } from '@/components/custom/onboarding/flow/direction';
import { closedOn } from '@/components/ui/help-modal/closed-on';
import { useRestartHold } from '@/lib/app-restart';
import { WEBSITE_URL } from '@/lib/config/branding';
import { useColors, useThemeMode } from '@/lib/theme/tokens';
import { openInAppBrowser } from '@/lib/web-browser-utils';

const PARTS = ['stays', 'leaves', 'ai', 'account'] as const;

/** The Mera mark with a small lock on its corner. `ground` is what it stands on: the lock's disc takes it. */
export function ProtocolMark({ size, color, ground }: { size: number; color: string; ground: string }) {
    const dir = useOnboardingDirection();
    return (
        <View {...DECORATIVE_ICON_A11Y}>
            <MeraLogo size={size} color={color} />
            {/* `end` follows a right-to-left layout; onboarding's own flip is set by hand. */}
            <View style={[styles.lock, { backgroundColor: ground }, dir.flip ? styles.lockFlipped : styles.lockEnd]}>
                <MaterialIcons name="lock" size={14} color={color} />
            </View>
        </View>
    );
}

export default function ProtocolRulesDialog({ open, onClose }: { open: boolean; onClose: () => void }) {
    const { t } = useTranslation();
    const colors = useColors();
    const dark = useThemeMode() === 'dark';
    const dir = useOnboardingDirection();
    const insets = useSafeAreaInsets();
    const screen = useWindowDimensions();
    useRestartHold(open, 'overlay:protocol-rules', 'auto');

    // The full rules open only once the dialog has gone: on iOS a browser put over a leaving Modal is
    // dismissed with it, and the faded Modal stays over the app.
    const reading = useRef(false);
    const gone = () => {
        if (!reading.current) return;
        reading.current = false;
        void openInAppBrowser(`${WEBSITE_URL}/en/docs/mera-protocol`);
    };
    // Android has no onDismiss, and needs no wait.
    useEffect(() => {
        if (!open && closedOn(Platform.OS) === 'fadeEnd') gone();
    }, [open]);

    const ink = [dir.text, { color: colors.ink }];
    return (
        <Modal visible={open} transparent animationType="fade" statusBarTranslucent onRequestClose={onClose} onDismiss={gone}>
            <View style={[styles.fill, { paddingTop: insets.top + 8, paddingBottom: insets.bottom + 8 }]}>
                <Pressable style={StyleSheet.absoluteFill} onPress={onClose} accessibilityRole="button" accessibilityLabel={t('tutorials.close')} />
                <View
                    accessibilityViewIsModal
                    style={[styles.card, { width: Math.min(362, screen.width - 24), backgroundColor: colors.surfaceRaised, borderColor: dark ? '#555555' : colors.line }]}
                >
                    <ScrollView style={styles.scroll} bounces={false}>
                        <View style={[styles.head, { flexDirection: dir.row }]}>
                            <ProtocolMark size={40} color={colors.ink} ground={colors.surfaceRaised} />
                            <Text accessibilityRole="header" style={[styles.title, ink]}>{t('meraProtocol.title')}</Text>
                        </View>
                        <Text style={[styles.rule, ink]}>{t('auth.firstLaunch.rules.rule')}</Text>
                        {PARTS.map((part) => (
                            <View key={part} style={styles.part}>
                                <Text style={[styles.partTitle, ink]}>{t(`auth.firstLaunch.rules.${part}Title`)}</Text>
                                <Text style={[styles.text, dir.text, { color: colors.ink2 }]}>{t(`auth.firstLaunch.rules.${part}`)}</Text>
                            </View>
                        ))}
                    </ScrollView>
                    <Pressable onPress={onClose} accessibilityRole="button" accessibilityLabel={t('common.done')} testID="welcome-rules-done" style={[styles.check, { backgroundColor: colors.accent }]}>
                        <MaterialIcons name="check" size={24} color={colors.onAccent} />
                    </Pressable>
                    <Pressable
                        onPress={() => {
                            reading.current = true;
                            onClose();
                        }}
                        accessibilityRole="link"
                        testID="welcome-rules-full"
                        style={styles.link}
                    >
                        <Text style={[styles.text, { color: colors.ink2 }]}>{t('auth.firstLaunch.rules.readFull')}</Text>
                    </Pressable>
                </View>
            </View>
        </Modal>
    );
}

const styles = StyleSheet.create({
    fill: { flex: 1, alignItems: 'center', justifyContent: 'center', backgroundColor: 'rgba(0,0,0,0.62)' },
    // Never taller than the screen: the text scrolls, the check stays in view.
    card: { maxHeight: '100%', borderRadius: 26, borderWidth: 1, paddingTop: 24, paddingHorizontal: 22, paddingBottom: 12 },
    scroll: { flexGrow: 0, flexShrink: 1 },
    head: { alignItems: 'center', gap: 14 },
    title: { flexShrink: 1, fontSize: 24, lineHeight: 34, fontWeight: '700' },
    rule: { marginTop: 16, fontSize: 19, lineHeight: 27, fontWeight: '600' },
    part: { marginTop: 16 },
    partTitle: { fontSize: 15, lineHeight: 21, fontWeight: '600' },
    text: { fontSize: 15, lineHeight: 21 },
    check: { marginTop: 20, minHeight: 50, borderRadius: 25, alignItems: 'center', justifyContent: 'center' },
    link: { minHeight: 44, alignItems: 'center', justifyContent: 'center' },
    lock: { position: 'absolute', bottom: -2, width: 18, height: 18, borderRadius: 9, alignItems: 'center', justifyContent: 'center' },
    lockEnd: { end: -3 },
    lockFlipped: { start: -3 },
});
