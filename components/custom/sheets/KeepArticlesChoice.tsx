// "Keep articles for" (owner): how long one followed story keeps its articles, 2 days, 1 week, 1 month or
// Always. The follow sheets show it above Cancel and Done after a new follow; the story page shows it under
// its header. The line ends in a chip with the current value; a tap on it shows the buttons (owner). The same
// or a longer window writes at once (setStoryKeepFor); a shorter one deletes the older articles, so it asks
// first and writes only on Delete (owner). The story comes as an id or as the search text it was followed
// with; with no `value` the stored setting is read. `onChange` runs after the write landed (the story page
// reloads then).
import { MaterialIcons } from '@expo/vector-icons';
import React, { useEffect, useState } from 'react';
import { Pressable, StyleSheet, Text, View } from 'react-native';
import { useTranslation } from 'react-i18next';

import {
    followedStoryId,
    readStoryKeepFor,
    setStoryKeepFor,
    STORY_KEEP_FOR_VALUES,
    type StoryKeepFor,
} from '@/components/custom/onboarding/flow/deps';
import { ConfirmDialog } from '@/components/ui/confirm-dialog';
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
    const [open, setOpen] = useState(false);
    // A shorter window waiting on the question; nothing is written until Delete.
    const [asking, setAsking] = useState<Exclude<StoryKeepFor, 'always'> | null>(null);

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
        if (ok) {
            setOpen(false);
            onChange?.(next);
        } else toastManager.showError(t('errors.somethingWentWrong'), '');
    };

    const pick = (next: StoryKeepFor) => {
        if (!id || !shown || pending || asking || next === shown) return;
        if (next !== 'always' && rank(next) < rank(shown)) setAsking(next);
        else void apply(next);
    };

    // Nothing until the story and its setting are known: a guessed value would flash.
    if (!id || !shown) return null;
    const label = t('trackedStories.keepFor.label');
    const valueLabel = t(LABEL_KEY[shown]);
    return (
        <View style={styles.root} testID={testID}>
            <View style={styles.line}>
                <Text style={[styles.label, { color: colors.ink2 }]} importantForAccessibility="no" accessibilityElementsHidden>
                    {label}
                </Text>
                {/* Childless and labelled, over a hidden pill: a glyph inside a button reads on its own on iOS. */}
                <Pressable
                    onPress={() => setOpen((o) => !o)}
                    accessibilityRole="button"
                    accessibilityLabel={`${label}, ${valueLabel}`}
                    accessibilityState={{ expanded: open }}
                    testID={`${testID}-chip`}
                    style={styles.chipFrame}
                >
                    <View
                        style={[styles.pill, { backgroundColor: colors.surface, borderColor: colors.line }]}
                        accessible={false}
                        accessibilityElementsHidden
                        importantForAccessibility="no-hide-descendants"
                    >
                        {/* Pinned like InlineChoiceChip: the pill is a fixed 34pt, so a scaled label would clip. */}
                        <Text style={[styles.chipLabel, { color: colors.ink }]} numberOfLines={1} maxFontSizeMultiplier={1}>
                            {valueLabel}
                        </Text>
                        <MaterialIcons name={open ? 'expand-less' : 'expand-more'} size={16} color={colors.muted} />
                    </View>
                </Pressable>
            </View>
            {open ? (
                <SegmentedControl<StoryKeepFor>
                    stretch
                    accessibilityLabel={label}
                    value={shown}
                    onChange={pick}
                    options={STORY_KEEP_FOR_VALUES.map((v) => ({ value: v, label: t(LABEL_KEY[v]) }))}
                    testID={`${testID}-control`}
                />
            ) : null}
            {/* Its own native window: in the follow sheets this sits inside an RN Modal. */}
            <ConfirmDialog
                open={asking !== null}
                useRNModal
                destructive
                title={t('trackedStories.keepFor.confirm.title')}
                body={asking ? t(CONFIRM_KEY[asking]) : undefined}
                confirmLabel={t('common.delete')}
                cancelLabel={t('common.cancel')}
                onConfirm={() => {
                    const next = asking;
                    setAsking(null);
                    if (next) void apply(next);
                }}
                onCancel={() => setAsking(null)}
                testID={`${testID}-confirm`}
            />
        </View>
    );
}

const PILL = 34;
const FRAME = 44;

const styles = StyleSheet.create({
    root: { gap: 8 },
    line: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: 12 },
    label: { flexShrink: 1, fontSize: 15, lineHeight: 21, fontWeight: '600' },
    // A 34pt pill in a 44pt frame, given back by negative margins (InlineChoiceChip's chip).
    chipFrame: { minHeight: FRAME, marginVertical: -(FRAME - PILL) / 2, justifyContent: 'center' },
    pill: {
        height: PILL,
        borderRadius: 999,
        borderWidth: 1,
        flexDirection: 'row',
        alignItems: 'center',
        justifyContent: 'center',
        gap: 4,
        paddingLeft: 12,
        paddingRight: 8,
    },
    chipLabel: { fontSize: 13, lineHeight: 19, fontWeight: '600' },
});
