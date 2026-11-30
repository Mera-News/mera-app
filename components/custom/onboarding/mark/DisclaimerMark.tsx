// The disclaimer's small Mera mark, above the text. It remembers where it stood, for the screens
// between sign-in and onboarding (StillMark).
import React, { useRef } from 'react';
import { View } from 'react-native';

import MeraLogo from '@/components/custom/MeraLogo';
import { DECORATIVE_ICON_A11Y } from '@/components/custom/decorative-icon';

import { rememberMarkSpot } from './mark-store';

const SIZE = 40;

export default function DisclaimerMark() {
    const ref = useRef<React.ComponentRef<typeof View>>(null);
    const measure = () =>
        // Host views only: a test renderer has no measureInWindow.
        ref.current?.measureInWindow?.((x, y, w) => {
            if (w > 0) rememberMarkSpot({ x, y, size: SIZE });
        });
    return (
        <View ref={ref} onLayout={measure} {...DECORATIVE_ICON_A11Y} testID="disclaimer-mark">
            <MeraLogo size={SIZE} />
        </View>
    );
}
