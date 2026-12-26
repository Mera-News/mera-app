import React, { useCallback, useEffect, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { BackHandler, StyleSheet, View } from 'react-native';

import { Appear } from '@/components/ui/appear';
import { useColors } from '@/lib/theme/tokens';

import type { DeviceSignInSuccess } from '../useAuthScreen';
import DisclaimerStage from './DisclaimerStage';
import LanguageStage from './LanguageStage';

interface FirstLaunchTrackProps {
    /** The phone can sign in; false shows the unsupported block in place of Continue. */
    canUsePhone: boolean;
    /** Saves the chosen language row (useAuthScreen.getStarted). */
    getStarted: () => Promise<void>;
    starting: boolean;
    onSignedIn: (result: DeviceSignInSuccess) => void;
}

type Step = 'language' | 'disclaimer';

/** The welcome page is built this long after the language list, once that has settled. */
const AHEAD_MS = 150;

/**
 * The first-launch track for a device with no remembered account: the language
 * list, then the disclaimer whose "I agree" is the phone sign-in. Page languages download
 * when a page first needs them, or all at once from Settings (owner: not in first launch). Flat ground,
 * no logo, no tour. Android Back leaves the app on the language list (nothing
 * is behind it) and returns to it from the disclaimer.
 *
 * The welcome page is built under the list while the reader chooses, its film waiting on a drawn first
 * frame: laying the page out, making the film and drawing it once take a second or more after the tap otherwise.
 */
export default function FirstLaunchTrack({ canUsePhone, getStarted, starting, onSignedIn }: FirstLaunchTrackProps) {
    const { i18n } = useTranslation();
    const colors = useColors();
    const [step, setStep] = useState<Step>('language');
    const [ahead, setAhead] = useState(false);
    // Each visit plays the film from its start.
    const [visit, setVisit] = useState(0);

    useEffect(() => {
        const timer = setTimeout(() => setAhead(true), AHEAD_MS);
        return () => clearTimeout(timer);
    }, []);

    useEffect(() => {
        // useLanguageSwitch registers its own handler while a pick runs; it is added later, so it answers first.
        const sub = BackHandler.addEventListener('hardwareBackPress', () => {
            if (step === 'language') BackHandler.exitApp();
            else {
                setStep('language');
                setVisit((n) => n + 1);
            }
            return true;
        });
        return () => sub.remove();
    }, [step]);

    const proceed = useCallback(async () => {
        await getStarted();
        setStep('disclaimer');
    }, [getStarted]);

    return (
        <View style={styles.root} testID="auth-first-launch">
            {ahead || step === 'disclaimer' ? (
                <View
                    style={StyleSheet.absoluteFill}
                    pointerEvents={step === 'language' ? 'none' : 'auto'}
                    accessibilityElementsHidden={step === 'language'}
                    importantForAccessibility={step === 'language' ? 'no-hide-descendants' : 'auto'}
                >
                    {/* The text is measured once per language. */}
                    <DisclaimerStage key={`${i18n.language}-${visit}`} playing={step === 'disclaimer'} canUsePhone={canUsePhone} onSignedIn={onSignedIn} />
                </View>
            ) : null}
            {/* Covered, not hidden: Android draws nothing for a view at opacity 0. Gone at once: a fade would hold up the film. */}
            {step === 'language' ? (
                <Appear style={[StyleSheet.absoluteFill, { backgroundColor: colors.base }]}>
                    <LanguageStage canUsePhone={canUsePhone} onContinue={proceed} starting={starting} />
                </Appear>
            ) : null}
        </View>
    );
}

const styles = StyleSheet.create({ root: { flex: 1 } });
