// The light on setup's Mera AI page: a Lottie loop made by scripts/animations/gen_setup_light.ts, 470 wide
// and centred, on the page's `base`. Its first frame is the still shown when nothing may move: Reduce
// Motion, Lite, the app in the background or the page not in front. Decoration only.
import LottieView from 'lottie-react-native';
import React from 'react';
import { View } from 'react-native';

import { useAnimationsActive } from '@/lib/hooks/use-is-focused-safe';
import { useMotionAllowed } from '@/lib/motion-gate';
import { useThemeMode } from '@/lib/theme/tokens';

const LOOPS = {
    dark: require('@/assets/animations/setup-light/dark.json'),
    light: require('@/assets/animations/setup-light/light.json'),
};

/** `compact` is the small iPhone's: 82 high with four rows, the same film with its top rows out of view. */
export default function SetupLight({ compact = false }: { compact?: boolean }) {
    const mode = useThemeMode();
    const allowed = useMotionAllowed();
    const active = useAnimationsActive();
    const run = allowed && active;
    return (
        <View
            testID="setup-light"
            pointerEvents="none"
            accessibilityElementsHidden
            importantForAccessibility="no-hide-descendants"
            style={{ width: 470, height: compact ? 82 : 120, alignSelf: 'center', justifyContent: 'flex-end', overflow: 'hidden' }}
        >
            {/* A new view for each change: a player told to stop keeps the frame it was on. */}
            <LottieView
                key={`${mode}-${run}`}
                testID="setup-light-loop"
                source={LOOPS[mode]}
                autoPlay={run}
                progress={run ? undefined : 0}
                loop
                style={{ width: 470, height: 120 }}
            />
        </View>
    );
}
