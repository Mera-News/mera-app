// "Keep articles for" (owner): how long one followed story keeps its articles, 2 days, 1 week, 1 month or
// Always. The follow sheets show it above Cancel and Done after a new follow; the story page shows it under
// its header. A tap writes at once (setStoryKeepFor), and a shorter window drops the older articles at once,
// with no confirm (owner). The story comes as an id or as the search text it was followed with; with no
// `value` the stored setting is read. `onChange` runs after the write landed (the story page reloads then).
import React, { useEffect, useState } from 'react';
import { StyleSheet, Text, View } from 'react-native';
import { useTranslation } from 'react-i18next';

import {
    followedStoryId,
    readStoryKeepFor,
    setStoryKeepFor,
    STORY_KEEP_FOR_VALUES,
    type StoryKeepFor,
} from '@/components/custom/onboarding/flow/deps';
import { SegmentedControl } from '@/components/ui/segmented-control';
import logger from '@/lib/logger';
import { useColors } from '@/lib/theme/tokens';
import { toastManager } from '@/lib/toast-manager';

const LABEL_KEY = {
    '2d': 'trackedStories.keepFor.twoDays',
    '1w': 'trackedStories.keepFor.oneWeek',
    '1m': 'trackedStories.keepFor.oneMonth',
    always: 'trackedStories.keepFor.always',
} as const satisfies Record<StoryKeepFor, string>;

export default function KeepArticlesChoice({
    storyId,
    search,
    value,
    onChange,
    testID,
}: {
    /** The story's id; or `search`, the text it was followed with. */
    storyId?: string | null;
    search?: string;
    /** The stored setting when the host already has it; read from the story otherwise. */
    value?: StoryKeepFor;
    onChange?: (keepFor: StoryKeepFor) => void;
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

    const pick = async (next: StoryKeepFor) => {
        if (!id || pending || next === shown) return;
        setPending(next);
        // A paired phone's command can reject when the server is out of reach.
        const ok = await setStoryKeepFor(id, next).catch(() => false);
        if (ok) setStored(next);
        setPending(null);
        if (ok) onChange?.(next);
        else toastManager.showError(t('errors.somethingWentWrong'), '');
    };

    // Nothing until the story and its setting are known: a guessed value would flash.
    if (!id || !shown) return null;
    const label = t('trackedStories.keepFor.label');
    return (
        <View style={styles.root} testID={testID}>
            <Text style={[styles.label, { color: colors.ink2 }]} importantForAccessibility="no" accessibilityElementsHidden>
                {label}
            </Text>
            <SegmentedControl<StoryKeepFor>
                stretch
                accessibilityLabel={label}
                value={shown}
                onChange={(next) => void pick(next)}
                options={STORY_KEEP_FOR_VALUES.map((v) => ({ value: v, label: t(LABEL_KEY[v]) }))}
                testID={`${testID}-control`}
            />
        </View>
    );
}

const styles = StyleSheet.create({
    root: { gap: 8 },
    label: { fontSize: 15, lineHeight: 21, fontWeight: '600' },
});
