import InlineChoiceChip from '@/components/custom/nav/InlineChoiceChip';
import { Text } from '@/components/ui/text';
import { useColors } from '@/lib/theme/tokens';
import React, { useRef, useState } from 'react';
import { View } from 'react-native';

import { DayPickerSheet } from './DayPickerSheet';

/** One day of a fact on its page: presets as quick picks, or any day from today on through the calendar
 *  sheet (plain JS, so it ships without a native build). `options` holds 'pick'; 'current' is the stored day. */
export function DayChoiceRow<T extends string>({
    testID,
    title,
    options,
    value,
    labelOf,
    day,
    max,
    onChoose,
    onPick,
}: {
    testID: string;
    title: string;
    options: readonly T[];
    value: T;
    labelOf: (option: T) => string;
    /** The stored day (YYYY-MM-DD), marked in the calendar. */
    day: string | null;
    /** The last day that can be picked. */
    max?: string | null;
    onChoose: (option: T) => void;
    onPick: (day: string) => void;
}) {
    const colors = useColors();
    // The calendar opens once the chip's menu is fully gone, and unmounts once it is (a fresh month each time).
    const pickPending = useRef(false);
    const [calendar, setCalendar] = useState<'closed' | 'open' | 'leaving'>('closed');

    return (
        <View testID={`${testID}-row`} style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: 8 }}>
            <Text style={{ color: colors.ink, fontSize: 16, fontWeight: '600' }}>{title}</Text>
            <InlineChoiceChip<T>
                testID={testID}
                options={options}
                value={value}
                labelOf={labelOf}
                a11yLabelOf={(o) => `${title}: ${labelOf(o)}`}
                onChange={(o) => {
                    if (o === 'current') return;
                    if (o === 'pick') pickPending.current = true;
                    else onChoose(o);
                }}
                onClosed={() => {
                    if (!pickPending.current) return;
                    pickPending.current = false;
                    setCalendar('open');
                }}
            />
            {calendar !== 'closed' ? (
                <DayPickerSheet
                    visible={calendar === 'open'}
                    value={day}
                    max={max}
                    onPick={(picked) => {
                        onPick(picked);
                        setCalendar('leaving');
                    }}
                    onClose={() => setCalendar('leaving')}
                    onClosed={() => setCalendar('closed')}
                    testID={`${testID}-calendar`}
                />
            ) : null}
        </View>
    );
}
