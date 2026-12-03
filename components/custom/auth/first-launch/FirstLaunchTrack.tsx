import React, { useCallback, useEffect, useState } from 'react';
import { BackHandler, StyleSheet, View } from 'react-native';

import { Appear } from '@/components/ui/appear';

import type { DeviceSignInSuccess } from '../useAuthScreen';
import DisclaimerStage from './DisclaimerStage';
import LanguageStage from './LanguageStage';
import PageLanguagesStage from './PageLanguagesStage';

interface FirstLaunchTrackProps {
    /** The phone can sign in; false shows the unsupported block in place of Continue. */
    canUsePhone: boolean;
    /** Saves the chosen language row (useAuthScreen.getStarted). */
    getStarted: () => Promise<void>;
    starting: boolean;
    onSignedIn: (result: DeviceSignInSuccess) => void;
}

type Step = 'language' | 'pageLanguages' | 'disclaimer';

/**
 * The first-launch track for a device with no remembered account: the language
 * list, then the page-language notice, then the disclaimer whose "I agree" is the phone sign-in. Flat ground,
 * no logo, no tour. Android Back leaves the app on the language list (nothing
 * is behind it) and returns to it from the disclaimer.
 */
export default function FirstLaunchTrack({ canUsePhone, getStarted, starting, onSignedIn }: FirstLaunchTrackProps) {
    const [step, setStep] = useState<Step>('language');

    useEffect(() => {
        // useLanguageSwitch registers its own handler while a pick runs; it is added later, so it answers first.
        const sub = BackHandler.addEventListener('hardwareBackPress', () => {
            if (step === 'language') BackHandler.exitApp();
            else setStep(step === 'disclaimer' ? 'pageLanguages' : 'language');
            return true;
        });
        return () => sub.remove();
    }, [step]);

    const proceed = useCallback(async () => {
        await getStarted();
        setStep('pageLanguages');
    }, [getStarted]);

    return (
        <View style={styles.root} testID="auth-first-launch">
            <Appear key={step} rise={0} style={styles.root}>
                {step === 'language' ? (
                    <LanguageStage canUsePhone={canUsePhone} onContinue={proceed} starting={starting} />
                ) : step === 'pageLanguages' ? (
                    <PageLanguagesStage onContinue={() => setStep('disclaimer')} />
                ) : (
                    <DisclaimerStage canUsePhone={canUsePhone} onSignedIn={onSignedIn} />
                )}
            </Appear>
        </View>
    );
}

const styles = StyleSheet.create({ root: { flex: 1 } });
