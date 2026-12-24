// What a follow sheet shows once its pick is saved (owner): "Following <story>" with a check, then that
// story's news as onboarding's follow step shows it (NewsPage's follow group, here inside the sheet's own
// scroller). The footer's Cancel and Done are the step's (StepSheet); `onFetched` tells the sheet when
// the news has come back (cards or the empty line), so it can hold them until then (owner).
import { MaterialIcons } from '@expo/vector-icons';
import React, { useEffect, useState } from 'react';
import { StyleSheet, Text, View } from 'react-native';
import { useTranslation } from 'react-i18next';

import { DECORATIVE_ICON_A11Y } from '@/components/custom/decorative-icon';
import { followedStoryId, useOnboardingNews } from '@/components/custom/onboarding/flow/deps';
import { useOnboardingDirection } from '@/components/custom/onboarding/flow/direction';
import { useNewsProblem } from '@/components/custom/onboarding/parts/news-problem';
import NewsPage from '@/components/custom/onboarding/parts/NewsPage';
import { useColors } from '@/lib/theme/tokens';

export default function SheetFollowed({
    label,
    search,
    testID,
    onFetched,
}: {
    label: string;
    search: string;
    testID: string;
    onFetched?: (fetched: boolean) => void;
}) {
    const { t } = useTranslation();
    const colors = useColors();
    const dir = useOnboardingDirection();
    const [storyId, setStoryId] = useState<string | null>(null);
    useEffect(() => {
        let live = true;
        followedStoryId(search)
            .then((id) => live && setStoryId(id))
            .catch(() => undefined);
        return () => {
            live = false;
        };
    }, [search]);
    // shortcut: the hook also fetches the World and country headline pages the sheet never shows; split
    // the follow groups out of useOnboardingNews if that request matters.
    const { groups } = useOnboardingNews();
    const group = storyId ? groups.find((g) => g.kind === 'follow' && g.storyId === storyId) : undefined;
    // Offline or a failed sync releases the sheet's buttons too: the follow is saved, and a swipe would undo it.
    const problem = useNewsProblem();
    const fetched = problem !== null || (group !== undefined && group.status !== 'loading');
    useEffect(() => {
        onFetched?.(fetched);
    }, [fetched, onFetched]);

    return (
        <View style={styles.root} testID={testID}>
            <View style={[styles.done, { flexDirection: dir.row }]}>
                <MaterialIcons {...DECORATIVE_ICON_A11Y} name="check" size={28} color={colors.ink2} style={styles.check} />
                <Text style={[styles.following, { color: colors.ink }, dir.text]}>{t('sheets.following', { story: label })}</Text>
            </View>
            <NewsPage kind="follow" group={group} embedded testID={`${testID}-news`} />
        </View>
    );
}

const styles = StyleSheet.create({
    root: { flexGrow: 1, gap: 4 },
    done: { alignItems: 'flex-start', gap: 8 },
    // The question's size: the story stands where the blank was.
    following: { flex: 1, fontSize: 30, lineHeight: 45, fontWeight: '600' },
    check: { marginTop: 9 },
});
