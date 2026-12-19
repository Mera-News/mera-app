// What a follow sheet shows when the pick matched a story the reader already follows ("Bhopal" then "Bhopal
// news"): no second follow is made. "Already following in <story>", where the story's name opens its page
// (the sheet closes first), and a line saying its news arrives there or another angle can be followed.
import { router } from 'expo-router';
import React, { useEffect, useState } from 'react';
import { StyleSheet, Text, View } from 'react-native';
import { useTranslation } from 'react-i18next';

import { splitTagged } from '@/components/custom/for-you/locked/tagged-text';
import { findAlreadyFollowed } from '@/components/custom/onboarding/flow/deps';
import { useOnboardingDirection } from '@/components/custom/onboarding/flow/direction';
import logger from '@/lib/logger';
import { useColors } from '@/lib/theme/tokens';

import { closeAppSheetThen } from './sheet-store';

export default function SheetAlreadyFollowing({
    search,
    subject,
    testID,
}: {
    search: string;
    /** A follow made from an article: its story can be the match too. */
    subject?: { articleId: string; stableClusterId?: string | null };
    testID: string;
}) {
    const { t } = useTranslation();
    const colors = useColors();
    const dir = useOnboardingDirection();
    const [story, setStory] = useState<{ id: string; name: string } | null>(null);
    const articleId = subject?.articleId;
    const clusterId = subject?.stableClusterId ?? null;
    useEffect(() => {
        let live = true;
        findAlreadyFollowed(search, articleId ? { articleId, stableClusterId: clusterId } : undefined)
            .then((found) => live && setStory(found))
            .catch((error: unknown) => logger.warn('[sheets] followed story not found', { error: String(error) }));
        return () => {
            live = false;
        };
    }, [search, articleId, clusterId]);

    const open = (id: string) =>
        closeAppSheetThen(() => router.push({ pathname: '/logged-in/story-timeline', params: { trackedStoryId: id } }));

    return (
        <View style={styles.root} testID={testID}>
            {story ? (
                <Text style={[styles.title, { color: colors.ink }, dir.text]} testID={`${testID}-title`}>
                    {splitTagged(t('sheets.alreadyFollowingIn', { name: story.name })).map((run, i) =>
                        run.tag === 'story' ? (
                            <Text
                                key={i}
                                accessibilityRole="link"
                                onPress={() => open(story.id)}
                                style={[styles.title, styles.link, { color: colors.accentText }]}
                                testID={`${testID}-story`}
                            >
                                {run.text}
                            </Text>
                        ) : (
                            run.text
                        ),
                    )}
                </Text>
            ) : null}
            <Text style={[styles.line, { color: colors.ink2 }, dir.text]}>{t('sheets.alreadyFollowingLine')}</Text>
        </View>
    );
}

const styles = StyleSheet.create({
    root: { gap: 12 },
    // The question's size, as "Following <story>" (SheetFollowed).
    title: { fontSize: 30, lineHeight: 45, fontWeight: '600' },
    link: { textDecorationLine: 'underline' },
    line: { fontSize: 17, lineHeight: 24 },
});
