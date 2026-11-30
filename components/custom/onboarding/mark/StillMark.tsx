// The mark held still where the disclaimer's stood, for a screen between sign-in and onboarding (the
// launch gate, the onboarding route's loading states). With no spot yet (a relaunch mid-onboarding),
// centred near the top.
import React from 'react';
import { StyleSheet, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import MeraLogo from '@/components/custom/MeraLogo';
import { DECORATIVE_ICON_A11Y } from '@/components/custom/decorative-icon';

import { lastMarkSpot } from './mark-store';

const SIZE = 40;
const FALLBACK_TOP = 160;

export default function StillMark() {
    const insets = useSafeAreaInsets();
    const spot = lastMarkSpot();
    return (
        <View
            {...DECORATIVE_ICON_A11Y}
            pointerEvents="none"
            style={spot ? [styles.at, { left: spot.x, top: spot.y }] : [styles.fallback, { paddingTop: insets.top + FALLBACK_TOP }]}
            testID="onboarding-still-mark"
        >
            <MeraLogo size={spot?.size ?? SIZE} />
        </View>
    );
}

const styles = StyleSheet.create({
    at: { position: 'absolute' },
    fallback: { position: 'absolute', left: 0, right: 0, top: 0, bottom: 0, alignItems: 'center' },
});
