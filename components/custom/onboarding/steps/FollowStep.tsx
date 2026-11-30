// Step 2, follow: "I want to follow ___" with a rotating hint. Typing shows Mera's completions as a
// multi-select list (the typed row first); each tap follows or unfollows a story and puts or takes
// its chip under the sentence. Three follows light the top bar's Next (the flow owns it). Mera's line
// hides while typing. A follow is the reader's own text: no AI reads the story.
import React, { useMemo, useState } from 'react';
import { StyleSheet, View } from 'react-native';
import { useTranslation } from 'react-i18next';

import logger from '@/lib/logger';

import { countryEnglish } from '../flow/country-name';
import {
    completeFollow,
    deleteTrackedStoryById,
    followOnboardingStory,
    suggestFollowHints,
    useOnboardingSuggest,
    useStoredFollows,
    type FollowSuggestion,
    type StoredFollow,
} from '../flow/deps';
import type { StepProps } from '../flow/step-props';
import { useRotatingHint } from '../flow/use-rotating-hint';
import BlankSentence from '../parts/BlankSentence';
import ChipField, { type ChipItem } from '../parts/ChipField';
import MeraLine from '../parts/MeraLine';
import SuggestionList from '../parts/SuggestionList';

const norm = (s: string) => s.trim().toLocaleLowerCase();

export default function FollowStep({ counts, news }: StepProps) {
    const { t } = useTranslation();
    const code = counts.country ?? '';
    const country = useMemo(() => (code ? { code, name: countryEnglish(code) } : null), [code]);
    const [typed, setTyped] = useState('');
    // The stored follows, oldest first: a resume shows the follows made before it.
    const stored = useStoredFollows();
    const [busy, setBusy] = useState(false);

    // Hints read the headlines on screen; the key keeps the input steady while they stay the same.
    const titlesKey = news.shownHeadlineTitles().join('\n');
    const hintInput = useMemo(() => (country ? { country, headlines: titlesKey ? titlesKey.split('\n') : [] } : null), [country, titlesKey]);
    const hints = useOnboardingSuggest(suggestFollowHints, hintInput, { debounceMs: 0, minChars: 0 });
    const hint = useRotatingHint(hints.data, typed.length === 0);

    const text = typed.trim();
    const pickedKey = stored.map((p) => p.search ?? p.label).join('\n');
    const completeInput = useMemo(
        () => (country && text.length >= 2 ? { typed: text, country, picked: pickedKey ? pickedKey.split('\n') : [] } : null),
        [country, text, pickedKey],
    );
    const completions = useOnboardingSuggest(completeFollow, completeInput, { debounceMs: 500, minChars: 2 });

    // Mera's rows when she answered; otherwise only the typed row (offline or unreachable).
    const rows: FollowSuggestion[] = text ? (completions.data?.length ? completions.data : [{ label: text, search: text, own: true }]) : [];
    const storedFor = (s: FollowSuggestion) => stored.find((p) => p.search != null && norm(p.search) === norm(s.search));

    const run = async (write: () => Promise<unknown>) => {
        if (busy) return;
        setBusy(true);
        try {
            await write();
        } catch (error) {
            logger.warn('[onboarding] follow not saved', { error: String(error) });
        } finally {
            setBusy(false);
        }
    };
    const unfollow = (story: StoredFollow) => run(() => deleteTrackedStoryById(story.id));
    const toggle = (s: FollowSuggestion) => {
        const story = storedFor(s);
        return story ? unfollow(story) : run(() => followOnboardingStory({ label: s.label, searchText: s.search }));
    };

    const chips: ChipItem[] = stored.map((p) => ({ key: p.id, label: p.label }));
    return (
        <View style={styles.root} testID="onboarding-follow">
            <MeraLine text={t('onboarding.v2.follow.mera')} show={!typed} working={news.anyLoading} />
            <BlankSentence
                template={t('onboarding.v2.follow.sentence')}
                value={typed}
                onChangeText={setTyped}
                fieldLabel={t('onboarding.v2.follow.field')}
                hint={hint}
                returnKeyType="done"
                onSubmitEditing={() => rows[0] && void toggle(rows[0])}
                testID="onboarding-follow-field"
            />
            <ChipField
                items={chips}
                onRemove={(chip) => {
                    const story = stored.find((p) => p.id === chip.key);
                    if (story) void unfollow(story);
                }}
                removeLabel={(chip) => t('onboarding.v2.follow.remove', { label: chip.label })}
                testID="onboarding-follow-chips"
            />
            {rows.length ? (
                <SuggestionList
                    items={rows.map((r) => ({ key: norm(r.search), label: r.label, own: r.own, checked: !!storedFor(r) }))}
                    onToggle={(item) => {
                        const row = rows.find((r) => norm(r.search) === item.key);
                        if (row) void toggle(row);
                    }}
                    disabled={busy}
                    testID="onboarding-follow-suggestions"
                />
            ) : null}
        </View>
    );
}

const styles = StyleSheet.create({
    root: { gap: 18 },
});
