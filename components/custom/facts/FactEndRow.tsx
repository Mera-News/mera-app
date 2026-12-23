import { factEndsAt, setFactEndsAt } from '@/lib/database/services/fact-expiry';
import React from 'react';
import { useTranslation } from 'react-i18next';

import { DayChoiceRow } from './DayChoiceRow';

type EndChoice = 'current' | 'never' | 'week' | 'month' | 'quarter' | 'pick';
const DAYS: Record<'week' | 'month' | 'quarter', number> = { week: 7, month: 30, quarter: 91 };

/** A local calendar day, `days` from today, as YYYY-MM-DD. */
export function dayFromToday(days: number, now = new Date()): string {
    const d = new Date(now.getFullYear(), now.getMonth(), now.getDate() + days);
    return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
}

/** A stored day (YYYY-MM-DD) as the reader's language writes a date. */
export function dayLabel(day: string, language: string): string {
    const [y, m, d] = day.split('-').map(Number);
    return new Date(y, m - 1, d).toLocaleDateString(language, { day: 'numeric', month: 'long', year: 'numeric' });
}

/** "Ends": the day a time-bound fact is removed, or never. */
export function FactEndRow({ factId, fact }: { factId: string; fact: Parameters<typeof factEndsAt>[0] }) {
    const { t, i18n } = useTranslation();
    const endsAt = factEndsAt(fact);
    return (
        <DayChoiceRow<EndChoice>
            testID="fact-end"
            title={t('you.fact.ends.title')}
            options={endsAt ? ['current', 'week', 'month', 'quarter', 'pick', 'never'] : ['never', 'week', 'month', 'quarter', 'pick']}
            value={endsAt ? 'current' : 'never'}
            labelOf={(o) => (o === 'current' && endsAt ? dayLabel(endsAt, i18n.language) : t(`you.fact.ends.${o as Exclude<EndChoice, 'current'>}`))}
            day={endsAt}
            onChoose={(o) => void setFactEndsAt(factId, o === 'never' ? null : dayFromToday(DAYS[o as keyof typeof DAYS]))}
            onPick={(day) => void setFactEndsAt(factId, day)}
        />
    );
}
