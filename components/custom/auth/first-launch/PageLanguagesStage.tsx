import React, { useEffect } from 'react';
import { Pressable, StyleSheet, Text, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { useTranslation } from 'react-i18next';

import { Appear } from '@/components/ui/appear';
import {
    allModelCodes,
    getAllModels,
    missingDownloadBytes,
    refreshModels,
    useLanguageModels,
    usesMlKit,
} from '@/lib/translation/language-models';
import { useAppLanguageStore } from '@/lib/stores/app-language-store';
import { useColors } from '@/lib/theme/tokens';

import { formatModelSize } from './model-size';

const RTL_CODES = new Set(['ar', 'he']);

interface PageLanguagesStageProps {
    onContinue: () => void;
}

/**
 * Right after the language pick: Mera News translates every site on this phone, and a new
 * language downloads the first time a page needs it. Download all starts at once on any
 * connection and the reader goes on to the disclaimer while it runs. zh-TW on iOS stays on
 * Apple's Translation, so it reads the Apple line and has no button.
 */
export default function PageLanguagesStage({ onContinue }: PageLanguagesStageProps) {
    const { t } = useTranslation();
    const colors = useColors();
    const insets = useSafeAreaInsets();
    const appLanguage = useAppLanguageStore((s) => s.appLanguage);
    const states = useLanguageModels((s) => s.states);
    const ml = usesMlKit(appLanguage);
    const dir = RTL_CODES.has(appLanguage) ? 'rtl' : 'ltr';
    const text = { writingDirection: dir } as const;

    useEffect(() => {
        if (ml) void refreshModels();
    }, [ml]);

    const anyMissing = allModelCodes().some((c) => states[c] !== 'onPhone');
    const showAll = ml && anyMissing;

    const downloadAll = () => {
        getAllModels();
        onContinue();
    };

    return (
        <View style={[styles.root, { paddingBottom: insets.bottom + 16, paddingTop: insets.top }]} testID="auth-page-languages">
            <View style={styles.center}>
                <Text accessibilityRole="header" style={[styles.title, text, { color: colors.ink }]}>
                    {t('auth.firstLaunch.pageLanguages.title')}
                </Text>
                <Text style={[styles.body, text, { color: colors.ink2 }]}>
                    {t(ml ? 'auth.firstLaunch.pageLanguages.body' : 'auth.firstLaunch.pageLanguages.bodyApple')}
                </Text>
            </View>
            <Appear rise={0} style={styles.bottom}>
                {showAll ? (
                    <Pressable
                        onPress={downloadAll}
                        accessibilityRole="button"
                        testID="auth-page-languages-all"
                        style={[styles.button, { backgroundColor: colors.surface, borderWidth: 1, borderColor: colors.line }]}
                    >
                        <Text style={[styles.buttonText, text, { color: colors.ink }]}>
                            {t('browser.languages.downloadAll', { size: formatModelSize(missingDownloadBytes(), appLanguage) })}
                        </Text>
                    </Pressable>
                ) : null}
                <Pressable
                    onPress={onContinue}
                    accessibilityRole="button"
                    testID="auth-page-languages-continue"
                    style={[styles.button, { backgroundColor: colors.ink }]}
                >
                    <Text style={[styles.buttonText, text, { color: colors.base }]}>{t('auth.continue')}</Text>
                </Pressable>
            </Appear>
        </View>
    );
}

const styles = StyleSheet.create({
    root: { flex: 1, paddingHorizontal: 24 },
    center: { flex: 1, justifyContent: 'center', alignItems: 'center', gap: 16, paddingHorizontal: 12 },
    title: { fontSize: 28, lineHeight: 40, fontWeight: '600', textAlign: 'center' },
    body: { fontSize: 17, lineHeight: 26, textAlign: 'center' },
    bottom: { gap: 12 },
    button: { alignSelf: 'stretch', minHeight: 52, borderRadius: 26, alignItems: 'center', justifyContent: 'center' },
    buttonText: { fontSize: 17, fontWeight: '600' },
});
