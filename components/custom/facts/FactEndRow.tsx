import InlineChoiceChip from '@/components/custom/nav/InlineChoiceChip';
import { Text } from '@/components/ui/text';
import { factEndsAt, setFactEndsAt } from '@/lib/database/services/fact-expiry';
import { useColors } from '@/lib/theme/tokens';
import React, { useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { View } from 'react-native';

import { DayPickerSheet } from './DayPickerSheet';

type EndChoice = 'current' | 'never' | 'week' | 'month' | 'quarter' | 'pick';
const DAYS: Record<'week' | 'month' | 'quarter', number> = { week: 7, month: 30, quarter: 91 };

/** A local calendar day, `days` from today, as YYYY-MM-DD. */
export function dayFromToday(days: number, now = new Date()): string {
    const d = new Date(now.getFullYear(), now.getMonth(), now.getDate() + days);
    return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
}

/** A stored end day (YYYY-MM-DD) as the reader's language writes a date. */
export function endDayLabel(endsAt: string, language: string): string {
    const [y, m, d] = endsAt.split('-').map(Number);
    return new Date(y, m - 1, d).toLocaleDateString(language, { day: 'numeric', month: 'long', year: 'numeric' });
}

/** "Ends": the day a time-bound fact is removed, or never: presets as quick picks, or any day from today on
 *  through the calendar sheet (plain JS, so it ships without a native build). */
export function FactEndRow({ factId, fact }: { factId: string; fact: Parameters<typeof factEndsAt>[0] }) {
    const { t, i18n } = useTranslation();
    const colors = useColors();
    const endsAt = factEndsAt(fact);
    const options: EndChoice[] = endsAt ? ['current', 'week', 'month', 'quarter', 'pick', 'never'] : ['never', 'week', 'month', 'quarter', 'pick'];
    // The calendar opens once the chip's menu is fully gone, and unmounts once it is (a fresh month each time).
    const pickPending = useRef(false);
    const [calendar, setCalendar] = useState<'closed' | 'open' | 'leaving'>('closed');

    const label = (o: EndChoice): string => {
        if (o === 'current' && endsAt) return endDayLabel(endsAt, i18n.language);
        if (o === 'never') return t('you.fact.ends.never');
        return t(`you.fact.ends.${o as 'week' | 'month' | 'quarter' | 'pick'}`);
    };

    return (
        <View testID="fact-end-row" style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: 8 }}>
            <Text style={{ color: colors.ink, fontSize: 16, fontWeight: '600' }}>{t('you.fact.ends.title')}</Text>
            <InlineChoiceChip<EndChoice>
                testID="fact-end"
                options={options}
                value={endsAt ? 'current' : 'never'}
                labelOf={label}
                a11yLabelOf={(o) => `${t('you.fact.ends.title')}: ${label(o)}`}
                onChange={(o) => {
                    if (o === 'current') return;
                    if (o === 'pick') {
                        pickPending.current = true;
                        return;
                    }
                    void setFactEndsAt(factId, o === 'never' ? null : dayFromToday(DAYS[o]));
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
                    value={endsAt}
                    onPick={(day) => {
                        void setFactEndsAt(factId, day);
                        setCalendar('leaving');
                    }}
                    onClose={() => setCalendar('leaving')}
                    onClosed={() => setCalendar('closed')}
                    testID="fact-end-calendar"
                />
            ) : null}
        </View>
    );
}
