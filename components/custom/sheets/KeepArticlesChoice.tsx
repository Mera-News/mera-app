// "Keep articles on your device for" (owner): how long one followed story keeps its articles, 2 days, 1 week, 1 month or
// Always. The follow sheets show it above Cancel and Done after a new follow; the story page shows it under
// its header. The line ends in the chip every choice uses, which grows into its menu (owner). The same or a longer
// window writes at once (setStoryKeepFor); a shorter one deletes the older articles, so it asks first and writes
// only on Delete (owner). The story comes as an id or as the search text it was followed
// with; with no `value` the stored setting is read. `onChange` runs after the write landed (the story page
// reloads then).
import { MaterialIcons } from '@expo/vector-icons';
import React, { useEffect, useState } from 'react';
import { StyleSheet, Text, View } from 'react-native';
import { useTranslation } from 'react-i18next';

import { DECORATIVE_ICON_A11Y } from '@/components/custom/decorative-icon';
import InlineChoiceChip from '@/components/custom/nav/InlineChoiceChip';
import {
    followedStoryId,
    readStoryKeepFor,
    setStoryKeepFor,
    STORY_KEEP_FOR_VALUES,
    type StoryKeepFor,
} from '@/components/custom/onboarding/flow/deps';
import { ConfirmDialog } from '@/components/ui/confirm-dialog';
import { MAX_FONT_SCALE } from '@/lib/algorithms/policy';
import logger from '@/lib/logger';
import { useColors } from '@/lib/theme/tokens';
import { toastManager } from '@/lib/toast-manager';

const LABEL_KEY = {
    '2d': 'trackedStories.keepFor.twoDays',
    '1w': 'trackedStories.keepFor.oneWeek',
    '1m': 'trackedStories.keepFor.oneMonth',
    always: 'trackedStories.keepFor.always',
} as const satisfies Record<StoryKeepFor, string>;

/** The question's body per shorter window (Always is never the shorter one). */
const CONFIRM_KEY = {
    '2d': 'trackedStories.keepFor.confirm.twoDays',
    '1w': 'trackedStories.keepFor.confirm.oneWeek',
    '1m': 'trackedStories.keepFor.confirm.oneMonth',
} as const;

const rank = (v: StoryKeepFor) => STORY_KEEP_FOR_VALUES.indexOf(v);

export default function KeepArticlesChoice({
    storyId,
    search,
    value,
    onChange,
    grouped,
    testID,
}: {
    /** The story's id; or `search`, the text it was followed with. */
    storyId?: string | null;
    search?: string;
    /** The stored setting when the host already has it; read from the story otherwise. */
    value?: StoryKeepFor;
    onChange?: (keepFor: StoryKeepFor) => void;
    /** The label and its chip side by side at the line's start (the story page), not at its two ends. */
    grouped?: boolean;
    testID: string;
}) {
    const { t } = useTranslation();
    const colors = useColors();
    const [id, setId] = useState<string | null>(storyId ?? null);
    // The host's `value` wins when it gives one (it re-reads the story after every sync); what this control
    // read or wrote stands in until the host's value catches up.
    const [stored, setStored] = useState<StoryKeepFor | null>(null);
    const [pending, setPending] = useState<StoryKeepFor | null>(null);
    const [hostValue, setHostValue] = useState(value);
    if (hostValue !== value) {
        setHostValue(value);
        setStored(null);
    }
    const shown = pending ?? stored ?? value ?? null;
    // A shorter window: the chip shows it while the question is up; nothing is written until Delete.
    const [shorter, setShorter] = useState<Exclude<StoryKeepFor, 'always'> | null>(null);
    // The menu it was picked from is gone.
    const [asking, setAsking] = useState(false);

    useEffect(() => {
        let live = true;
        (async () => {
            const found = storyId ?? (search ? await followedStoryId(search) : null);
            if (!live) return;
            setId(found);
            if (found && !value) {
                const read = await readStoryKeepFor(found);
                if (live) setStored(read);
            }
        })().catch((error: unknown) => logger.warn('[sheets] keep setting not read', { error: String(error) }));
        return () => {
            live = false;
        };
        // `value` only spares the read; it is not a reason to read again.
        // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [storyId, search]);

    const apply = async (next: StoryKeepFor) => {
        if (!id) return;
        setPending(next);
        // A paired phone's command can reject when the server is out of reach.
        const ok = await setStoryKeepFor(id, next).catch(() => false);
        if (ok) setStored(next);
        setPending(null);
        if (ok) onChange?.(next);
        else toastManager.showError(t('errors.somethingWentWrong'), '');
    };

    const pick = (next: StoryKeepFor) => {
        if (!shown || pending) return;
        if (next !== 'always' && rank(next) < rank(shown)) {
            setAsking(false);
            setShorter(next);
        } else void apply(next);
    };
    const answer = (yes: boolean) => {
        setAsking(false);
        setShorter(null);
        if (yes && shorter) void apply(shorter);
    };

    // Nothing until the story and its setting are known: a guessed value would flash.
    if (!id || !shown) return null;
    const label = t('trackedStories.keepFor.label');
    return (
        <View style={[styles.line, grouped && styles.lineGrouped]} testID={testID}>
            <View style={[styles.words, grouped && styles.wordsGrouped]}>
                <MaterialIcons {...DECORATIVE_ICON_A11Y} name="smartphone" size={18} color={colors.ink2} />
                <Text
                    maxFontSizeMultiplier={MAX_FONT_SCALE.content}
                    style={[styles.label, { color: colors.ink2 }]}
                    importantForAccessibility="no"
                    accessibilityElementsHidden
                >
                    {label}
                </Text>
            </View>
            <InlineChoiceChip<StoryKeepFor>
                options={STORY_KEEP_FOR_VALUES}
                value={shorter ?? shown}
                labelOf={(v) => t(LABEL_KEY[v])}
                a11yLabelOf={(v) => `${label}, ${t(LABEL_KEY[v])}`}
                onChange={pick}
                // Not in `pick`: iOS shows no dialog over a menu that is still leaving.
                onClosed={() => setAsking(true)}
                rowRole="radio"
                testID={testID}
            />
            {/* Its own native window: in the follow sheets this sits inside an RN Modal. */}
            <ConfirmDialog
                open={asking && shorter !== null}
                useRNModal
                destructive
                title={t('trackedStories.keepFor.confirm.title')}
                body={shorter ? t(CONFIRM_KEY[shorter]) : undefined}
                confirmLabel={t('common.delete')}
                cancelLabel={t('common.cancel')}
                onConfirm={() => answer(true)}
                onCancel={() => answer(false)}
                testID={`${testID}-confirm`}
            />
        </View>
    );
}

const styles = StyleSheet.create({
    line: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: 12 },
    lineGrouped: { flexShrink: 1, justifyContent: 'flex-start', gap: 8 },
    words: { flexShrink: 1, flexDirection: 'row', alignItems: 'center', gap: 6 },
    label: { flexShrink: 1, fontSize: 15, lineHeight: 21, fontWeight: '600' },
    // The words wrap long before the chip, which can shrink too, gives any width away.
    wordsGrouped: { flexShrink: 1000 },
});
