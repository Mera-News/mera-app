// "Or follow what's big today": a few everyday topics from the headlines the reader has just seen.
// Headlines are where an extremist example once came from, so what reaches the screen is filtered
// before and after the model, and a doubtful topic is dropped rather than shown. No fallback list.
import { useMemo } from 'react';

import { countryEnglish } from '@/components/custom/onboarding/flow/country-name';
import { suggestFollowHints, useOnboardingSuggest } from '@/lib/hooks/use-onboarding-ai';
import { isSafeTopic } from '@/lib/onboarding-data/topic-safety';

const MIN_SAFE_HEADLINES = 3;
const MAX_TOPICS = 10;
const NONE = { topics: [] as readonly string[], loading: false };

/** Topics for the follow chips, in the reader's language; empty when none is safe or Mera is unreachable. */
export function useTodayTopics(
    country: string | null,
    headlines: readonly string[],
): { topics: readonly string[]; loading: boolean } {
    const key = headlines.join('\n');
    const input = useMemo(() => {
        const safe = key.split('\n').filter((h) => h.trim() && isSafeTopic(h));
        return country && safe.length >= MIN_SAFE_HEADLINES
            ? { country: { code: country, name: countryEnglish(country) }, headlines: safe }
            : null;
    }, [country, key]);
    const { data, loading } = useOnboardingSuggest(suggestFollowHints, input);
    const topics = useMemo(() => {
        const seen = new Set<string>();
        return (data ?? [])
            .filter((t) => isSafeTopic(t) && !seen.has(t.toLowerCase()) && !!seen.add(t.toLowerCase()))
            .slice(0, MAX_TOPICS);
    }, [data]);
    return input === null ? NONE : { topics, loading };
}
