import React from 'react';
import { View } from 'react-native';
import { useTranslation } from 'react-i18next';

import { Box } from '@/components/ui/box';
import { Text } from '@/components/ui/text';
import { useForYouDeviceProcessing } from '@/lib/stores/selectors';
import { useIsConnected } from '@/lib/stores/network-store';

import StateGlyph from '@/components/custom/state-glyph/StateGlyph';
import { useColors } from '@/lib/theme/tokens';
import ProcessingArea from './ProcessingArea';
import { PROCESSING_CARD_HEIGHT, PROCESSING_SCENE_SIZE } from './types';
import { useProcessingSnapshot } from './use-processing-snapshot';

/**
 * The list-level processing surface, replacing `FeedPreparingCard` on both feed
 * screens.
 *
 * ## It is EXACTLY `PROCESSING_CARD_HEIGHT`, and that is not decoration
 *
 * This view lives inside a list under `maintainVisibleContentPosition`, where a
 * pull-to-refresh bug was traced to MVCP interacting with constant re-derivation. A
 * list item whose height changes as it loads re-opens that bug class. So: a
 * fixed height, never a `minHeight`, no `layout` transition, and a
 * `numberOfLines` clamp on every string inside so the longest locale cannot
 * push it.
 *
 * ## It has no card chrome, deliberately
 *
 * No border, no radius, no shadow, no glass plate. It used to carry all four,
 * inherited from the card it replaced, which meant an outlined plate floating
 * alone on an otherwise empty page: that reads as a card that failed to load
 * rather than as the page working. The two nested Boxes went with them, since
 * their only job was that RN drops a view's shadow when the same view clips.
 *
 * ## What it keeps
 *
 * It keeps the `feed-preparing-card` testID. Those are not legacy debt: the simulator harness and
 * `components/custom/__tests__/status-cards.test.tsx` both address this surface
 * by them, and renaming them would break a harness runbook for no gain.
 *
 * Every caption here comes from the locale files; none is hardcoded English.
 */
const FeedProcessingCard: React.FC = () => {
    const { t } = useTranslation();
    const colors = useColors();
    const snapshot = useProcessingSnapshot();
    const { isDeviceProcessing } = useForYouDeviceProcessing();
    // Offline, "as soon as they're ready" would promise forever: say why.
    const isConnected = useIsConnected();

    const inner = (
        <Box
            className="w-full px-6 items-center justify-center"
            style={{ height: PROCESSING_CARD_HEIGHT }}
        >
            {snapshot.visible ? (
                <ProcessingArea snapshot={snapshot} onDevice={isDeviceProcessing} />
            ) : (
                // The area resolves to nothing only in the narrow window where
                // the list is empty and no work is in flight, which in practice
                // is a first launch before any run has finished.
                //
                // No work is running here, so the drawing stands still. Its box is the
                // processing area's, so the swap between them does not jump.
                //
                // The copy stays because it is TRUE here and the caught-up copy
                // would not be: this branch is reached while a first feed is
                // still being built, and telling that reader they are all
                // caught up would be the same false claim the offline and
                // capped states were just fixed to stop making.
                <View style={{ alignItems: 'center' }}>
                    <Box
                        className="mb-6 items-center justify-center"
                        style={{ width: PROCESSING_SCENE_SIZE, height: PROCESSING_SCENE_SIZE }}
                    >
                        <StateGlyph testID="feed-preparing-glyph" kind="tray" size={56} color={colors.ink2} moving={false} />
                    </Box>
                    <Text size="md" numberOfLines={2} className="text-ink text-center" testID="feed-preparing-title">
                        {t('feed.findingStories')}
                    </Text>
                    <Text size="sm" numberOfLines={2} className="text-ink-3 text-center mt-2" testID="feed-preparing-body">
                        {isConnected ? t('feed.findingStoriesBody') : t('feed.processingOffline')}
                    </Text>
                </View>
            )}

        </Box>
    );

    // No card chrome. This surface is not one item among many, it is the ONLY
    // thing on the screen while a run is in flight, and an outlined plate
    // floating on an empty page reads as a card that failed to fill rather than
    // as the page itself working. So: no border, no radius, no shadow, and no
    // glass plate, which exists to separate a card from the cards around it and
    // has nothing to separate this from. The backdrop shows through directly.
    //
    // The height stays fixed and the `mb-4` stays with it. Both are about the
    // list, not about the look: this renders inside a list under
    // `maintainVisibleContentPosition`, where an item whose height moves as it
    // loads re-opens a recorded pull-to-refresh bug.
    return (
        <Box testID="feed-preparing-card" className="mb-4">
            {inner}
        </Box>
    );
};

export default FeedProcessingCard;
