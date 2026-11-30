// Step 2, follow: "I want to follow ___" with a rotating hint. Typing shows Mera's completions as a
// multi-select list (the typed row first); each tap follows or unfollows a story and puts or takes
// its chip under the sentence. Three follows light the top bar's Next (the flow owns it). Mera's line
// hides while typing. A follow is the reader's own text: no AI reads the story.
import React, { useEffect, useMemo, useState } from 'react';
import { StyleSheet, View } from 'react-native';
import { useTranslation } from 'react-i18next';

import logger from '@/lib/logger';
import { useMotionAllowed } from '@/lib/motion-gate';

import { countryEnglish } from '../flow/country-name';
import {
    completeFollow,
    followOnboardingStory,
    suggestFollowHints,
    unfollowOnboardingStory,
    useOnboardingSuggest,
    type FollowSuggestion,
} from '../flow/deps';
import type { StepProps } from '../flow/step-props';
import BlankSentence from '../parts/BlankSentence';
import ChipField, { type ChipItem } from '../parts/ChipField';
import MeraLine from '../parts/MeraLine';
import SuggestionList from '../parts/SuggestionList';

const HINT_ROTATE_MS = 3500;
const norm = (s: string) => s.trim().toLocaleLowerCase();

export default function FollowStep({ counts, news }: StepProps) {
    const { t } = useTranslation();
    const code = counts.country ?? '';
    const country = useMemo(() => (code ? { code, name: countryEnglish(code) } : null), [code]);
    const [typed, setTyped] = useState('');
    // The stories picked here, newest last; the stored rows are the truth, this is their drawing.
    const [picked, setPicked] = useState<FollowSuggestion[]>([]);
    const [busy, setBusy] = useState(false);

    // Hints read the headlines on screen; the key keeps the input steady while they stay the same.
    const titlesKey = news.shownHeadlineTitles().join('\n');
    const hintInput = useMemo(() => (country ? { country, headlines: titlesKey ? titlesKey.split('\n') : [] } : null), [country, titlesKey]);
    const hints = useOnboardingSuggest(suggestFollowHints, hintInput, { debounceMs: 0, minChars: 0 });
    const hint = useRotatingHint(hints.data, typed.length === 0);

    const text = typed.trim();
    const pickedKey = picked.map((p) => p.search).join('\n');
    const completeInput = useMemo(
        () => (country && text.length >= 2 ? { typed: text, country, picked: pickedKey ? pickedKey.split('\n') : [] } : null),
        [country, text, pickedKey],
    );
    const completions = useOnboardingSuggest(completeFollow, completeInput, { debounceMs: 500, minChars: 2 });

    // Mera's rows when she answered; otherwise only the typed row (offline or unreachable).
    const rows: FollowSuggestion[] = text ? (completions.data?.length ? completions.data : [{ label: text, search: text, own: true }]) : [];
    const isPicked = (s: FollowSuggestion) => picked.some((p) => norm(p.search) === norm(s.search));

    const toggle = async (s: FollowSuggestion) => {
        if (busy) return;
        setBusy(true);
        try {
            if (isPicked(s)) {
                await unfollowOnboardingStory(s.search);
                setPicked((list) => list.filter((p) => norm(p.search) !== norm(s.search)));
            } else {
                await followOnboardingStory({ label: s.label, searchText: s.search });
                setPicked((list) => [...list, s]);
            }
        } catch (error) {
            logger.warn('[onboarding] follow not saved', { error: String(error) });
        } finally {
            setBusy(false);
        }
    };

    const chips: ChipItem[] = picked.map((p) => ({ key: norm(p.search), label: p.label }));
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
                    const story = picked.find((p) => norm(p.search) === chip.key);
                    if (story) void toggle(story);
                }}
                removeLabel={(chip) => t('onboarding.v2.follow.remove', { label: chip.label })}
                testID="onboarding-follow-chips"
            />
            {rows.length ? (
                <SuggestionList
                    items={rows.map((r) => ({ key: norm(r.search), label: r.label, own: r.own, checked: isPicked(r) }))}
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

/** The faint hint in the empty blank, turning every few seconds; steady under Lite and Reduce Motion. */
function useRotatingHint(hints: string[] | null, active: boolean): string | undefined {
    const motion = useMotionAllowed();
    const [i, setI] = useState(0);
    const count = hints?.length ?? 0;
    useEffect(() => {
        if (!motion || !active || count < 2) return;
        const id = setInterval(() => setI((n) => n + 1), HINT_ROTATE_MS);
        return () => clearInterval(id);
    }, [motion, active, count]);
    return count ? hints![i % count] : undefined;
}

const styles = StyleSheet.create({
    root: { gap: 18 },
});
