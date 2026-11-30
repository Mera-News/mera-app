// A line Mera types out once (the follow message, canvas 09b): about 35 characters a second behind an
// accent caret that goes when the line is done. Screen readers get the whole line from the start;
// Lite and Reduce Motion show it whole at once.
import React, { useEffect, useState } from 'react';
import { Text, View, type StyleProp, type TextStyle } from 'react-native';

import { useMotionAllowed } from '@/lib/motion-gate';
import { useColors } from '@/lib/theme/tokens';

const CHARS_PER_SECOND = 35;

interface TypedLineProps {
    text: string;
    style?: StyleProp<TextStyle>;
    /** The caret's height: the line's own. */
    lineHeight: number;
    testID?: string;
}

export default function TypedLine({ text, style, lineHeight, testID }: TypedLineProps) {
    const colors = useColors();
    const motion = useMotionAllowed();
    const [shown, setShown] = useState(motion ? 0 : text.length);

    useEffect(() => {
        if (!motion) {
            setShown(text.length);
            return;
        }
        setShown(0);
        const id = setInterval(() => {
            setShown((n) => {
                if (n + 1 >= text.length) clearInterval(id);
                return Math.min(n + 1, text.length);
            });
        }, 1000 / CHARS_PER_SECOND);
        return () => clearInterval(id);
    }, [text, motion]);

    const done = shown >= text.length;
    return (
        <Text accessible accessibilityLabel={text} style={style} testID={testID}>
            {text.slice(0, shown)}
            {done ? null : <View style={{ width: 2, height: Math.round(lineHeight * 0.8), backgroundColor: colors.accentMark }} />}
        </Text>
    );
}
