import React, { useCallback, useEffect, useState } from 'react';
import { BackHandler, StyleSheet, View } from 'react-native';

import { Appear } from '@/components/ui/appear';
import type { DeviceSignInPath } from '@/lib/device-auth';

import type { DeviceSignInSuccess } from '../useAuthScreen';
import DisclaimerStage from './DisclaimerStage';
import LanguageStage from './LanguageStage';

interface FirstLaunchTrackProps {
    /** The phone can sign in; false shows the unsupported block in place of Continue. */
    canUsePhone: boolean;
    signInPath: DeviceSignInPath;
    /** Saves the chosen language row (useAuthScreen.getStarted). */
    getStarted: () => Promise<void>;
    starting: boolean;
    onSignedIn: (result: DeviceSignInSuccess) => void;
}

type Step = 'language' | 'disclaimer';

/**
 * The first-launch track for a device with no remembered account: the language
 * list, then the disclaimer whose "I agree" is the phone sign-in. Flat ground,
 * no logo, no tour. Android Back leaves the app on the language list (nothing
 * is behind it) and returns to it from the disclaimer.
 */
export default function FirstLaunchTrack({ canUsePhone, signInPath, getStarted, starting, onSignedIn }: FirstLaunchTrackProps) {
    const [step, setStep] = useState<Step>('language');

    useEffect(() => {
        // useLanguageSwitch registers its own handler while a pick runs; it is added later, so it answers first.
        const sub = BackHandler.addEventListener('hardwareBackPress', () => {
            if (step === 'language') BackHandler.exitApp();
            else setStep('language');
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
            <Appear key={step} rise={0} style={styles.root}>
                {step === 'language' ? (
                    <LanguageStage canUsePhone={canUsePhone} onContinue={proceed} starting={starting} />
                ) : (
                    <DisclaimerStage canUsePhone={canUsePhone} signInPath={signInPath} onSignedIn={onSignedIn} />
                )}
            </Appear>
        </View>
    );
}

const styles = StyleSheet.create({ root: { flex: 1 } });
