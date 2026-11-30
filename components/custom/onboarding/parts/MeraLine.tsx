// Mera's line: her mark and one line in her voice (15 pt, ink2). The mark runs (cards, cone) only
// while `working`; MeraLogo itself holds still in Lite mode and under Reduce Motion. The mark is
// hidden from screen readers (decision 15); the line is read as text.
import React from 'react';
import { StyleSheet, Text, View } from 'react-native';

import MeraLogo from '@/components/custom/MeraLogo';
import { DECORATIVE_ICON_A11Y } from '@/components/custom/decorative-icon';
import { Appear } from '@/components/ui/appear';
import { useColors } from '@/lib/theme/tokens';

import { useOnboardingDirection } from '../flow/direction';

interface MeraLineProps {
    text: string;
    /** False fades the line out (once the step is answered, or while typing). */
    show?: boolean;
    working?: boolean;
    testID?: string;
}

export default function MeraLine({ text, show = true, working = false, testID }: MeraLineProps) {
    const colors = useColors();
    const dir = useOnboardingDirection();
    return (
        <Appear show={show} rise={0} animateOnMount={false} testID={testID}>
            <View style={[styles.row, { flexDirection: dir.row }]}>
                <View {...DECORATIVE_ICON_A11Y} style={styles.mark}>
                    <MeraLogo size={22} animated={working} scrollCards={working} />
                </View>
                <Text style={[styles.text, { color: colors.ink2 }, dir.text]}>{text}</Text>
            </View>
        </Appear>
    );
}

const styles = StyleSheet.create({
    row: { alignItems: 'flex-start', gap: 10 },
    mark: { paddingTop: 1 },
    text: { flex: 1, fontSize: 15, lineHeight: 21 },
});
