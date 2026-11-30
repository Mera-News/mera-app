// Mera's question line on the pick view ("Which one do you mean?"): one line in her voice, 15 pt,
// ink2. It has no mark of its own: the one travelling mark stands at the top of the question area.
import React from 'react';
import { StyleSheet, Text } from 'react-native';

import { Appear } from '@/components/ui/appear';
import { useColors } from '@/lib/theme/tokens';

import { useOnboardingDirection } from '../flow/direction';

interface MeraLineProps {
    text: string;
    /** False fades the line out. */
    show?: boolean;
    testID?: string;
}

export default function MeraLine({ text, show = true, testID }: MeraLineProps) {
    const colors = useColors();
    const dir = useOnboardingDirection();
    return (
        <Appear show={show} rise={0} animateOnMount={false} testID={testID}>
            <Text style={[styles.text, { color: colors.ink2 }, dir.text]}>{text}</Text>
        </Appear>
    );
}

const styles = StyleSheet.create({
    text: { fontSize: 15, lineHeight: 22 },
});
