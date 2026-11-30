import React from 'react';
import { View } from 'react-native';
import Animated, {
    FadeIn,
    FadeOut,
    SlideInLeft,
    SlideInRight,
    SlideOutLeft,
    SlideOutRight,
    useReducedMotion,
} from 'react-native-reanimated';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { appearExiting, useAppearEntering } from '@/components/ui/appear/presets';
import { BottomSheet } from '@/components/ui/bottom-sheet';
import { EASE, MOTION } from '@/lib/motion';
import { useMotionAllowed } from '@/lib/motion-gate';
import { useColors } from '@/lib/theme/tokens';

import FirstLaunchTrack from './first-launch/FirstLaunchTrack';
import { ConsentStage } from './stages/ConsentStage';
import { DifferentAccountSheet } from './stages/DifferentAccountSheet';
import { ReauthNoEmailStage } from './stages/ReauthNoEmailStage';
import { styles } from './stages/styles';
import { useAuthScreen, type AuthScreenProps } from './useAuthScreen';

/**
 * The first-launch track and the sign-in gate, on a flat background. A device
 * with no remembered account walks the track (language, then the disclaimer
 * whose "I agree" is the phone sign-in). A device whose account needs signing
 * in again lands on the gate, reauth-no-email (sign in with this phone, contact
 * support, or reset this phone back to the track). Forgot PIN gets no sign-in
 * there: device sign-in proves only possession of the phone, which is who the
 * PIN guards against. Neither ever switches accounts on its own: moving to the
 * phone's account always asks first.
 */
const AuthScreen: React.FC<AuthScreenProps> = ({ onLoginSuccess, allowDeviceSignIn = true }) => {
    const colors = useColors();
    const insets = useSafeAreaInsets();
    const reduceMotion = useReducedMotion();
    const motion = useMotionAllowed();
    // Lite and Reduce Motion: everything fades in place, nothing moves and nothing cuts.
    const still = !motion || reduceMotion;
    const fadeIn = useAppearEntering({ rise: 0 });

    const {
        stage,
        forward,
        go,
        cachedUserId,
        supportId,
        availability,
        signInPath,
        pendingSwitch,
        getStarted,
        starting,
        finishDeviceSignIn,
        askSwitch,
        handleSwitchContinue,
        handleSwitchKeep,
        leaveGate,
    } = useAuthScreen({ onLoginSuccess });

    // ── Stages ────────────────────────────────────────────────────────────
    let body: React.ReactNode = null;
    switch (stage) {
        case 'track':
            body = (
                <FirstLaunchTrack
                    canUsePhone={availability !== 'unavailable'}
                    signInPath={signInPath}
                    getStarted={getStarted}
                    starting={starting}
                    onSignedIn={finishDeviceSignIn}
                />
            );
            break;
        case 'consent':
            // Only the gate reaches consent: the track signs in from its disclaimer.
            body = (
                <ConsentStage
                    signInPath={signInPath}
                    expectedUserId={cachedUserId}
                    onSignedIn={finishDeviceSignIn}
                    onDifferentAccount={(r) => {
                        askSwitch(r);
                        go('reauth-no-email');
                    }}
                    onBack={() => go('reauth-no-email')}
                />
            );
            break;
        case 'reauth-no-email':
            body = (
                <ReauthNoEmailStage
                    supportId={supportId}
                    onReset={leaveGate}
                    onSignIn={allowDeviceSignIn && availability !== 'unavailable' ? () => go('consent') : undefined}
                />
            );
            break;
        default:
            body = null;
    }

    const fades = still || stage === 'track';
    const entering = fades ? (still ? fadeIn : FadeIn.duration(200)) : (forward ? SlideInRight : SlideInLeft).duration(MOTION.stage.duration).easing(EASE.across);
    const exiting = fades ? (still ? appearExiting : FadeOut.duration(200)) : (forward ? SlideOutLeft : SlideOutRight).duration(MOTION.stage.duration).easing(EASE.across);
    // The track draws its own safe-area insets (the language toggle sits in them).
    const pad = stage === 'track' ? { paddingTop: 0, paddingBottom: 0 } : { paddingTop: insets.top + 16, paddingBottom: insets.bottom };

    return (
        <View style={[styles.root, { backgroundColor: colors.base }]} testID="auth-screen">
            <Animated.View key={stage} entering={entering} exiting={exiting} style={[styles.stage, pad]}>
                {body}
            </Animated.View>

            <BottomSheet
                open={pendingSwitch !== null}
                onClose={() => void handleSwitchKeep()}
                testID="auth-different-account"
            >
                <DifferentAccountSheet
                    onKeep={handleSwitchKeep}
                    onContinue={handleSwitchContinue}
                />
            </BottomSheet>
        </View>
    );
};

export default AuthScreen;
