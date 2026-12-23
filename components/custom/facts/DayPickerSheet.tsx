import { DECORATIVE_ICON_A11Y } from '@/components/custom/decorative-icon';
import TallSheet from '@/components/custom/sheets/TallSheet';
import { useColors } from '@/lib/theme/tokens';
import { MaterialIcons } from '@expo/vector-icons';
import React, { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { I18nManager, Pressable, StyleSheet, Text, View } from 'react-native';

import { firstDayOfWeek, isoDay, monthWeeks, weekdayDates } from './month-grid';

const CELL = 44;
// A day's number must stay inside its circle at large text sizes.
const LABEL_SCALE_MAX = 1.3;

/** A month calendar to pick one day from today on, up to `max`. Other days are drawn and refused. Rows mirror in RTL. */
export function DayPickerSheet({
    visible,
    value,
    max,
    onPick,
    onClose,
    onClosed,
    now = new Date(),
    testID = 'day-picker',
}: {
    visible: boolean;
    /** The stored day (YYYY-MM-DD), marked as picked. */
    value: string | null;
    /** The last day that can be picked (YYYY-MM-DD). */
    max?: string | null;
    onPick: (day: string) => void;
    onClose: () => void;
    onClosed?: () => void;
    now?: Date;
    testID?: string;
}) {
    const { t, i18n } = useTranslation();
    const colors = useColors();
    const lang = i18n.language;
    const today = isoDay(now.getFullYear(), now.getMonth(), now.getDate());
    const start = value && value >= today ? value.split('-').map(Number) : [now.getFullYear(), now.getMonth() + 1];
    const [view, setView] = useState({ y: start[0], m: start[1] - 1 });
    const firstDay = firstDayOfWeek(lang);
    const atFirstMonth = view.y === now.getFullYear() && view.m === now.getMonth();
    const shift = (by: number) => setView(({ y, m }) => ({ y: y + Math.floor((m + by) / 12), m: (m + by + 12) % 12 }));
    const rtl = I18nManager.isRTL;

    const arrow = (by: -1 | 1) => {
        const disabled = by < 0 && atFirstMonth;
        const back = by < 0 !== rtl;
        return (
            <Pressable
                onPress={() => shift(by)}
                disabled={disabled}
                accessibilityRole="button"
                accessibilityLabel={t(by < 0 ? 'you.fact.ends.prevMonth' : 'you.fact.ends.nextMonth')}
                accessibilityState={{ disabled }}
                style={styles.cell}
                testID={`${testID}-${by < 0 ? 'prev' : 'next'}`}
            >
                <MaterialIcons {...DECORATIVE_ICON_A11Y} name={back ? 'chevron-left' : 'chevron-right'} size={26} color={disabled ? colors.ink3 : colors.ink} />
            </Pressable>
        );
    };

    return (
        <TallSheet visible={visible} onClose={onClose} onClosed={onClosed} short testID={testID}>
            <View style={styles.header}>
                {arrow(-1)}
                <Text accessibilityRole="header" maxFontSizeMultiplier={LABEL_SCALE_MAX} style={[styles.month, { color: colors.ink }]} testID={`${testID}-month`}>
                    {new Date(view.y, view.m, 1).toLocaleDateString(lang, { month: 'long', year: 'numeric' })}
                </Text>
                {arrow(1)}
            </View>
            <View style={styles.week} {...DECORATIVE_ICON_A11Y}>
                {weekdayDates(firstDay).map((d) => (
                    <View key={d.getDay()} style={styles.slot}>
                        <Text maxFontSizeMultiplier={LABEL_SCALE_MAX} style={[styles.weekday, { color: colors.ink3 }]}>
                            {d.toLocaleDateString(lang, { weekday: 'narrow' })}
                        </Text>
                    </View>
                ))}
            </View>
            {monthWeeks(view.y, view.m, firstDay).map((week, w) => (
                <View key={w} style={styles.week}>
                    {week.map((d, i) => {
                        if (d === null) return <View key={i} style={styles.slot} />;
                        const day = isoDay(view.y, view.m, d);
                        const refused = day < today || (!!max && day > max);
                        const picked = day === value;
                        const date = new Date(view.y, view.m, d);
                        return (
                            <Pressable
                                key={i}
                                onPress={() => onPick(day)}
                                disabled={refused}
                                accessibilityRole="button"
                                accessibilityLabel={date.toLocaleDateString(lang, { weekday: 'long', day: 'numeric', month: 'long', year: 'numeric' })}
                                accessibilityState={{ disabled: refused, selected: picked }}
                                style={[
                                    styles.slot,
                                    styles.day,
                                    day === today && { borderWidth: 1, borderColor: colors.ink },
                                    picked && { backgroundColor: colors.accent },
                                ]}
                                testID={`${testID}-day-${day}`}
                            >
                                <Text maxFontSizeMultiplier={LABEL_SCALE_MAX} style={[styles.dayLabel, { color: picked ? colors.onAccent : refused ? colors.ink3 : colors.ink }]}>
                                    {date.toLocaleDateString(lang, { day: 'numeric' })}
                                </Text>
                            </Pressable>
                        );
                    })}
                </View>
            ))}
        </TallSheet>
    );
}

const styles = StyleSheet.create({
    header: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', marginBottom: 8 },
    month: { flex: 1, textAlign: 'center', fontSize: 17, lineHeight: 24, fontWeight: '600' },
    week: { flexDirection: 'row', justifyContent: 'space-between' },
    cell: { width: CELL, height: CELL, alignItems: 'center', justifyContent: 'center' },
    // Seven 44pt slots need 348pt with the sheet's sides; on a narrower screen they shrink.
    slot: { flex: 1, maxWidth: CELL, aspectRatio: 1, alignItems: 'center', justifyContent: 'center' },
    weekday: { fontSize: 13, lineHeight: 18, textAlign: 'center' },
    day: { borderRadius: CELL / 2 },
    dayLabel: { fontSize: 16, lineHeight: 22 },
});
