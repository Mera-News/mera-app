// The onboarding route's loading states draw the launch gate's big working logo, centred, so the
// mark from the disclaimer through the gate to onboarding stays one big moving mark (owner).
import React from 'react';
import { StyleSheet, View } from 'react-native';

import LaunchLogo from '@/components/custom/auth/LaunchLogo';
import { DECORATIVE_ICON_A11Y } from '@/components/custom/decorative-icon';

export default function LoadingMark() {
    return (
        <View {...DECORATIVE_ICON_A11Y} pointerEvents="none" style={styles.fill} testID="onboarding-loading-mark">
            <LaunchLogo size={96} working />
        </View>
    );
}

const styles = StyleSheet.create({
    fill: { ...StyleSheet.absoluteFill, alignItems: 'center', justifyContent: 'center' },
});
