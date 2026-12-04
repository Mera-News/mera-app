import { Box } from '@/components/ui/box';
import { GluestackUIProvider } from '@/components/ui/gluestack-ui-provider';
import { offeredLanguages } from '@/components/custom/auth/language-options';
import LanguageNameList, { LanguageBanner } from '@/components/custom/auth/LanguageNameList';
import { downloadsSilently, noteSwitchTarget, runFraction, switchFraction, useLanguageModels } from '@/lib/translation/language-models';
import { useLanguageDownloadNotice } from '@/components/custom/auth/use-language-download-notice';
import DeterminateBar from '@/components/custom/toast/DeterminateBar';
import IndeterminateBar from '@/components/custom/toast/IndeterminateBar';
import { getLocalizedLanguageName } from '@/lib/algorithms/language-names';
import { requestRestart } from '@/lib/app-restart';
import { needsRtlRestart } from '@/lib/i18n';
import { phoneLanguage, useAppLanguageStore } from '@/lib/stores/app-language-store';
import { useLanguageSwitch, LanguageSwitchResult } from '@/lib/hooks/use-language-switch';
import VideoPlayerModal from '@/components/custom/VideoPlayerModal';
import { Text } from '@/components/ui/text';
import { guideVideoUrl } from '@/lib/config/branding';
import { useColors } from '@/lib/theme/tokens';
import { resolveUiLocale } from '@/lib/translation-service';
import React, { useCallback, useMemo, useState } from 'react';
import { Platform, Pressable, View, useWindowDimensions } from 'react-native';
import { showDialog } from '@/lib/dialog';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { useTranslation } from 'react-i18next';
import DrillDownHeader, { SUBPAGE_TOP_GAP } from '@/components/custom/config-panel/DrillDownHeader';

interface LanguageSettingsScreenProps {
    onBack?: () => void;
    /** Lets the route lock the stack's swipe-back gesture while a switch runs. */
    onBusyChange?: (busy: boolean) => void;
    /** Off when opened from onboarding. */
    showPhoneGuide?: boolean;
}

const LanguageSettingsScreen: React.FC<LanguageSettingsScreenProps> = ({ onBack, onBusyChange, showPhoneGuide = true }) => {
    const insets = useSafeAreaInsets();
    const { t } = useTranslation();
    const appLanguage = useAppLanguageStore((s) => s.appLanguage);
    const phone = useMemo(() => phoneLanguage(), []);
    // The app's own language stays listed even where the phone cannot translate into it.
    const languages = useMemo(() => offeredLanguages(phone, appLanguage), [phone, appLanguage]);
    const { width } = useWindowDimensions();
    const colors = useColors();
    const [guideOpen, setGuideOpen] = useState(false);

    // Only fires on a language that was actually applied, so a failed attempt
    // can never prompt for a restart the user did not ask for.
    const handleCommitted = useCallback(
        (code: string) => {
            // Against the live layout, not the previous language: en -> ar (Later) -> en needs none.
            if (!needsRtlRestart(code)) return;
            void showDialog({
                title: t('language.restartRequired'),
                body: t('language.restartDescription'),
                cancelLabel: t('language.later'),
                confirmLabel: t('language.restart'),
            }).then((restart) => {
                // Through the one restart authority, not a bare
                // reloadAsync(): lib/app-restart.ts holds this off while a
                // purchase or a credential write is mid-flight.
                if (restart) void requestRestart('language');
            });
        },
        [t],
    );

    // Every non-success ending is reported by name, and names the language the
    // user is left on — an attempt that silently does nothing is the thing
    // being fixed here.
    const handleResult = useCallback(
        ({ code, outcome, fellBackToEnglish }: LanguageSwitchResult) => {
            // Names in the reader's CURRENT language, not endonyms: these strings
            // are prose explaining that the switch did not happen.
            // `getNativeLanguageName` gave "Couldn't switch to العربية", which
            // drops RTL script into an LTR sentence in a script the reader may
            // not read (the reasoning ArticleMetaRow follows). The spinner TITLE
            // keeps the endonym on purpose: there it labels what you are getting.
            const appLanguage = useAppLanguageStore.getState().appLanguage;
            const language = getLocalizedLanguageName(code, appLanguage) ?? code;
            const current = getLocalizedLanguageName(appLanguage, appLanguage) ?? 'English';
            // Read AFTER the hook applied it, so `current` is already English
            // here — the body names the landing spot rather than re-deriving it.
            // Closing the sheet is the reader's choice, not an error.
            if (outcome === 'cancelled') return;
            if (fellBackToEnglish) {
                void showDialog({
                    title: t('language.switchFailedTitle', { language }),
                    body: t('language.switchDeviceUnsupportedBody', { language }),
                    confirmLabel: t('common.ok'),
                });
                return;
            }
            const body = outcome === 'timeout'
                ? t('language.switchTimedOutBody', { language, previous: current })
                : outcome === 'language-unsupported'
                    ? t('language.switchUnsupportedBody', { language, previous: current })
                    : t('language.switchFailedBody', { language, previous: current });
            void showDialog({ title: t('language.switchFailedTitle', { language }), body, confirmLabel: t('common.ok') });
        },
        [t],
    );

    // EXACTLY first launch's switch (first-launch/LanguageStage): no preview, so the page
    // turns only once the language is ready. A preview re-rendered the whole
    // app in the new language at the moment Apple's sheet came up.
    const { pendingCode, busy, requestSwitch, cancel } = useLanguageSwitch({
        preview: false,
        onCommitted: handleCommitted,
        onResult: handleResult,
    });

    // The first-launch download notice: up while the language check is open.
    const { noticeCode } = useLanguageDownloadNotice();
    const fraction = useLanguageModels((s) => (pendingCode ? switchFraction(s, pendingCode) : runFraction(s)));

    React.useEffect(() => {
        onBusyChange?.(busy);
    }, [busy, onBusyChange]);

    const pick = (code: string) => {
        if (busy || code === appLanguage) return;
        if (downloadsSilently(code)) noteSwitchTarget(code);
        requestSwitch(code);
    };

    const handleBack = () => {
        if (busy) return;
        onBack?.();
    };

    return (
        <GluestackUIProvider>
            <Box className="flex-1" style={{ backgroundColor: colors.base }}>

                <Box style={{ paddingTop: insets.top }}>
                    <DrillDownHeader
                        title={t('language.title')}
                        onBack={onBack ? handleBack : undefined}
                        backTestID="language-back"
                        // Locked while a switch runs: Apple's system sheet
                        // must not be left half-done.
                        backDisabled={busy}
                    />
                </Box>

                {/* The first-launch list (auth/LanguageNameList), applied on pick. */}
                <LanguageNameList
                    languages={languages}
                    picked={busy && pendingCode ? pendingCode : appLanguage}
                    locked={busy}
                    onPick={pick}
                    testIDPrefix="language-option"
                    testID="language-list"
                    style={{ marginTop: SUBPAGE_TOP_GAP }}
                />
                <View style={{ paddingHorizontal: 20, paddingTop: 12, paddingBottom: insets.bottom + 16, minHeight: 64, alignItems: 'center', justifyContent: 'center', gap: 8 }}>
                    {busy ? (
                        <>
                            {pendingCode && downloadsSilently(pendingCode) ? (
                                <View
                                    accessible
                                    accessibilityRole="progressbar"
                                    accessibilityLabel={t('auth.track.gettingReadyAndroid')}
                                    accessibilityValue={fraction === null ? undefined : { min: 0, max: 100, now: Math.round(fraction * 100) }}
                                    testID="language-switch-loader"
                                >
                                    {fraction === null ? (
                                        <IndeterminateBar width={Math.max(120, width - 80)} height={2} />
                                    ) : (
                                        <DeterminateBar width={Math.max(120, width - 80)} fraction={fraction} height={2} testID="language-switch-loader-bar" />
                                    )}
                                </View>
                            ) : null}
                            {/* The only way out while Back is locked. Written in the language the reader is
                                leaving, so a mistapped script never hides its own exit. */}
                            <Pressable
                                testID="language-switch-cancel"
                                accessibilityRole="button"
                                onPress={cancel}
                                style={{ minHeight: 44, minWidth: 120, paddingHorizontal: 16, alignItems: 'center', justifyContent: 'center' }}
                            >
                                <Text style={{ color: colors.ink2, fontSize: 15, lineHeight: 22, fontWeight: '600' }}>
                                    {t('language.switchingCancel', { lng: resolveUiLocale(appLanguage) ?? 'en' })}
                                </Text>
                            </Pressable>
                        </>
                    ) : showPhoneGuide ? (
                        /* The only place the phone-language guide lives: pages translate
                           into the phone's language, not the app's. */
                        <Pressable
                            testID="language-phone-guide"
                            accessibilityRole="link"
                            accessibilityLabel={`${t('language.phoneGuideBody')} ${t('language.phoneGuideWatch')}`}
                            onPress={() => setGuideOpen(true)}
                            style={{ minHeight: 44, justifyContent: 'center' }}
                        >
                            {/* The whole line opens the video; "Watch" is what reads as the link. */}
                            <Text style={{ color: colors.muted, fontSize: 14, lineHeight: 21, textAlign: 'center' }}>
                                {t('language.phoneGuideBody')}{' '}
                                <Text style={{ color: colors.accentText, fontSize: 14, lineHeight: 21, fontWeight: '600' }}>
                                    {t('language.phoneGuideWatch')}
                                </Text>
                            </Text>
                        </Pressable>
                    ) : null}
                </View>
                {/* Last, so it paints over the page while Apple's sheet is up. */}
                {Platform.OS === 'android' ? null : <LanguageBanner code={noticeCode} top={insets.top + 8} testID="language-banner" />}
                <VideoPlayerModal
                    visible={guideOpen}
                    uri={guideVideoUrl('phone-language', appLanguage)}
                    onClose={() => setGuideOpen(false)}
                />
            </Box>
        </GluestackUIProvider>
    );
};

export default LanguageSettingsScreen;
