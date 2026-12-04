import React from 'react';
import { View } from 'react-native';
import Animated from 'react-native-reanimated';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { BottomSheet } from '@/components/ui/bottom-sheet';
import { useColors } from '@/lib/theme/tokens';

import FirstLaunchTrack from './first-launch/FirstLaunchTrack';
import { ConsentStage } from './stages/ConsentStage';
import { DifferentAccountSheet } from './stages/DifferentAccountSheet';
import { ReauthNoEmailStage } from './stages/ReauthNoEmailStage';
import { styles } from './stages/styles';
import { useAuthScreen, type AuthScreenProps } from './useAuthScreen';
import { appearIn, appearOut } from '@/components/ui/appear/presets';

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

    const {
        stage,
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

    // The track draws its own safe-area insets (the language toggle sits in them).
    const pad = stage === 'track' ? { paddingTop: 0, paddingBottom: 0 } : { paddingTop: insets.top + 16, paddingBottom: insets.bottom };

    return (
        <View style={[styles.root, { backgroundColor: colors.base }]} testID="auth-screen">
            <Animated.View key={stage} entering={appearIn()} exiting={appearOut()} style={[styles.stage, pad]}>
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
