// The reader's facts, for every screen that lists them in About you's order.

import { useEffect, useState } from 'react';

import { observeFacts } from '@/lib/database/services/fact-service';
import { isHomeEntry } from '@/lib/mera-harness/core/fact-normalise';
import type { Fact } from '@/lib/mera-protocol-toolkit/types';

const isHome = (f: Fact) =>
    isHomeEntry({ statement: f.statement, questionnaire_attribute: f.questionnaireAttribute ?? '' });

/** Home first, then newest first; `id` breaks a tie: two facts saved from one card can
 *  share a millisecond, and "the first two" must not change between reads. */
export function orderFacts(facts: readonly Fact[]): Fact[] {
    return [...facts].sort((a, b) => {
        const d = Number(isHome(b)) - Number(isHome(a)) || Date.parse(b.createdAt) - Date.parse(a.createdAt);
        return d !== 0 ? d : a.id < b.id ? -1 : a.id > b.id ? 1 : 0;
    });
}

/** Facts in that order; null until the first read. */
export function useHubFacts(): readonly Fact[] | null {
    const [facts, setFacts] = useState<readonly Fact[] | null>(null);
    useEffect(() => {
        const sub = observeFacts().subscribe((rows) => setFacts(orderFacts(rows)));
        return () => sub.unsubscribe();
    }, []);
    return facts;
}
