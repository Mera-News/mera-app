import { usePathname } from 'expo-router';
import { useEffect, useRef } from 'react';
import { runWhenIdle } from '@/lib/scheduler/idle';
import { useTranslation } from 'react-i18next';

import MeraToast from '@/components/custom/toast/MeraToast';
import { useToast } from '@/components/ui/toast';
import { probeLanguage } from '@/lib/hooks/use-language-switch';
import { useSetupOn } from '@/lib/setup/setup-store';
import { getModels, mlkitCodeOf, requiredModels, useLanguageModels } from '@/lib/translation/language-models';
import { useAppLanguage } from '@/lib/stores/app-language-store';
import {
    getNativeLanguageName,
    isTranslationVerified,
    mlkitFeed,
    noteLaunchVerifyFailed,
    TRANSLATION_STARTUP_VERIFY_TIMEOUT_MS,
    useTranslationBlocked,
} from '@/lib/translation-service';

/**
 * The notice for a language this phone can NEVER translate into, and the
 * once-per-launch re-verify of the saved language.
 *
 * Mounted once at the root, keyed on the app language. A persistent,
 * non-modal toast with no action: this iOS has no translator for the language
 * (`translationUnsupportedOnThisIos`), or the device has none at all
 * (`translationUnavailableOnThisDevice`). Those texts draw no failed glyph, so
 * this is their only explanation.
 *
 * A RETRYABLE block (the breaker: the pack may still be downloading) shows
 * nothing here: every failed text carries its own glyph and "Restart the app"
 * tooltip (TranslatableDynamic), and a second notice saying "tap to try
 * again" beside them contradicted it (owner).
 */
/** The card itself. It reads its copy at render, so a notice shown before the
 *  app language applies (launch) re-words itself once it does. */
function UnavailableCard({ appLanguage, deviceUnsupported }: { appLanguage: string; deviceUnsupported: boolean }) {
    const { t } = useTranslation();
    const language = getNativeLanguageName(appLanguage) ?? appLanguage;
    return (
        <MeraToast
            tone="info"
            title={t('language.translationUnavailableTitle')}
            body={
                deviceUnsupported
                    ? // Distinct from the iOS-version case on purpose: telling someone to
                      // update iOS would be a lie when the device has no translator at all.
                      t('language.translationUnavailableOnThisDevice', { language })
                    : t('language.translationUnsupportedOnThisIos', { language })
            }
        />
    );
}

const TranslationUnavailablePrompt: React.FC = () => {
    const appLanguage = useAppLanguage();
    const blocked = useTranslationBlocked(appLanguage);
    // The first-launch language list (AuthScreen, /login) shows its own
    // toast and falls back to English, so this card stays off that screen.
    // Onboarding and setup are no place for it: the card would cover their controls.
    const pathname = usePathname();
    const setup = useSetupOn();
    const noNoticeHere = setup || pathname === '/login' || pathname === '/logged-in/onboarding' || pathname === '/logged-in/welcome-back';
    const toast = useToast();
    const shownToastIdRef = useRef<string | null>(null);
    const startupProbedRef = useRef<string | null>(null);

    const permanent = blocked?.permanent ?? false;
    // A launch download that failed ends the probe as dropped; its models landing later (a retry, the app
    // coming back to the front) is what lets the verify run again.
    const modelsOnPhone = useLanguageModels((s) => appLanguage === 'en' || requiredModels(appLanguage).every((c) => s.states[c] === 'onPhone'));

    // RE-VERIFY THE SAVED LANGUAGE ONCE PER LAUNCH.
    //
    // `verifiedLanguages` is in-memory and the native-call gate keys off it, so
    // without this a relaunch leaves every article in English forever: no
    // <TranslatableDynamic> is allowed to make the first call.
    //
    // It lives HERE, and not in the store's `hydrateFromDb`, deliberately.
    // Hydration runs during boot, while the root layout, the update gate and
    // the first screens are all still mounting — and this call can present
    // Apple's system sheet. Presenting it mid-transition is the crash this
    // wave is fixing; firing it from boot would have reintroduced the same
    // hazard at the least controlled moment in the app's life. This component
    // sits inside <NativeUpdateGate>, so the mandatory-update screen has
    // already resolved, and `runAfterInteractions` waits for the mount work to
    // drain before anything native happens.
    //
    // When the pack IS installed this resolves instantly with no UI at all;
    // the sheet only appears for a language whose assets are missing, which is
    // exactly the case the user needs to be asked about.
    useEffect(() => {
        if (appLanguage === 'en') return;
        if (startupProbedRef.current === appLanguage) return;
        if (isTranslationVerified(appLanguage)) return;
        if (blocked) return;
        startupProbedRef.current = appLanguage;
        const cancel = runWhenIdle(() => {
            // A non-permanent failure: a language this device has translated
            // into before stays blocked and is quietly re-verified on a
            // backoff; one it never has stays gated. The probe never re-runs.
            // ML Kit: the model download is not part of the timed verify (about 60 MB would outrun
            // its 20s). A download that fails is dropped, never a failed verify: nothing was tried.
            const modelsReady = mlkitFeed(appLanguage)
                ? getModels([mlkitCodeOf(appLanguage) as string]).catch(() => false)
                : Promise.resolve(true);
            void modelsReady
                .then((ready) => (ready ? probeLanguage(appLanguage, TRANSLATION_STARTUP_VERIFY_TIMEOUT_MS) : 'dropped' as const))
                .then((outcome) => {
                    if (outcome === 'dropped' && startupProbedRef.current === appLanguage) startupProbedRef.current = null;
                    if (outcome === 'failed' || outcome === 'timeout' || outcome === 'cancelled') return noteLaunchVerifyFailed(appLanguage);
                    return undefined;
                })
                .catch(() => {});
        });
        return cancel;
    }, [appLanguage, blocked, modelsOnPhone]);

    useEffect(() => {
        const openId = shownToastIdRef.current;

        // No permanent block (cleared, a retryable one, or the language changed): take the
        // prompt away rather than leaving a stale claim on screen.
        if (!permanent || noNoticeHere) {
            if (openId && toast.isActive(openId)) toast.close(openId);
            shownToastIdRef.current = null;
            return;
        }

        if (openId && toast.isActive(openId)) return;

        const id = `translation-unavailable-${appLanguage}`;
        shownToastIdRef.current = id;

        const deviceUnsupported = blocked?.deviceUnsupported ?? false;
        toast.show({
            id,
            duration: null,
            render: () => <UnavailableCard appLanguage={appLanguage} deviceUnsupported={deviceUnsupported} />,
        });
    }, [blocked, permanent, appLanguage, toast, noNoticeHere]);

    return null;
};

export default TranslationUnavailablePrompt;
