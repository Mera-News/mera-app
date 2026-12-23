import { factEndsAt, factStartsAt, isFactWaiting, setFactStartsAt } from '@/lib/database/services/fact-expiry';
import type { Fact } from '@/lib/mera-protocol-toolkit/types';
import { eventWindow, isTravelAttribute, weekBefore } from '@/lib/news-harness/persona-management/fact-rules';
import React from 'react';
import { useTranslation } from 'react-i18next';

import { DayChoiceRow } from './DayChoiceRow';
import { dayLabel } from './FactEndRow';

type StartChoice = 'current' | 'now' | 'weekBefore' | 'pick';

/** "Starts": the day the fact's stories start. A week before is offered when the fact names a dated event
 *  whose week before is still ahead. */
export function FactStartRow({ factId, fact }: { factId: string; fact: Pick<Fact, 'statement' | 'metadata' | 'questionnaireAttribute'> }) {
    const { t, i18n } = useTranslation();
    const startsAt = isFactWaiting(fact) ? factStartsAt(fact) : null;
    const endsAt = factEndsAt(fact);
    const { firstDay } = eventWindow(fact.statement, { endsAt, travel: isTravelAttribute(fact.questionnaireAttribute) }, Date.now());
    const week = firstDay ? weekBefore(firstDay, Date.now()) : null;
    return (
        <DayChoiceRow<StartChoice>
            testID="fact-start"
            title={t('you.fact.starts.title')}
            options={[...(startsAt ? (['current'] as const) : []), 'now', ...(week && week !== startsAt ? (['weekBefore'] as const) : []), 'pick']}
            value={startsAt ? 'current' : 'now'}
            labelOf={(o) =>
                o === 'current' && startsAt
                    ? dayLabel(startsAt, i18n.language)
                    : t(o === 'pick' ? 'you.fact.ends.pick' : `you.fact.starts.${o as 'now' | 'weekBefore'}`)
            }
            day={startsAt}
            max={endsAt}
            onChoose={(o) => void setFactStartsAt(factId, o === 'weekBefore' ? week : null)}
            onPick={(day) => void setFactStartsAt(factId, day)}
        />
    );
}
