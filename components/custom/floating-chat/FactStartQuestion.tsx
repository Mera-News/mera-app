import { DayPickerSheet } from '@/components/custom/facts/DayPickerSheet';
import { Text } from '@/components/ui/text';
import { themedStyles } from '@/lib/theme/tokens';
import React, { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { Pressable, StyleSheet, View } from 'react-native';

import { chatCardStyles } from './card-style';

export type StartChoice = 'weekBefore' | 'now' | 'pick';

/** The one question a dated event asks on its fact card. The choice in place is saved when nobody taps. */
export function FactStartQuestion({
    choice,
    week,
    day,
    max,
    disabled,
    onChange,
    testID,
}: {
    choice: StartChoice;
    /** A week before the first day, or null once it has passed: that choice goes. */
    week: string | null;
    /** The day chosen now (YYYY-MM-DD), null for now. */
    day: string | null;
    max: string | null;
    disabled: boolean;
    onChange: (choice: StartChoice, day: string | null) => void;
    testID: string;
}) {
    const styles = useStyles();
    const { t } = useTranslation();
    const [calendar, setCalendar] = useState<'closed' | 'open' | 'leaving'>('closed');
    const choices: StartChoice[] = week ? ['weekBefore', 'now', 'pick'] : ['now', 'pick'];
    return (
        <View style={styles.box}>
            <Text size="sm" bold style={styles.question}>{t('factChoice.startQuestion')}</Text>
            <View style={styles.chips} accessibilityRole="radiogroup">
                {choices.map((c) => {
                    const on = c === choice;
                    return (
                        <Pressable
                            key={c}
                            testID={`${testID}-${c}`}
                            onPress={() => (c === 'pick' ? setCalendar('open') : onChange(c, c === 'now' ? null : week))}
                            disabled={disabled}
                            accessibilityRole="radio"
                            accessibilityState={{ selected: on, disabled }}
                            style={[styles.button, on ? styles.chipOn : styles.chip]}
                        >
                            <Text style={[styles.buttonLabel, on ? styles.primaryLabel : styles.secondaryLabel]}>
                                {t(c === 'pick' ? 'you.fact.ends.pick' : `you.fact.starts.${c}`)}
                            </Text>
                        </Pressable>
                    );
                })}
            </View>
            {calendar !== 'closed' ? (
                <DayPickerSheet
                    visible={calendar === 'open'}
                    value={day}
                    max={max}
                    onPick={(picked) => {
                        onChange('pick', picked);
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

const useStyles = themedStyles((c) => StyleSheet.create({
    ...chatCardStyles(c),
    box: { gap: 8 },
    question: { color: c.ink },
    chips: { flexDirection: 'row', flexWrap: 'wrap', gap: 8 },
}));
