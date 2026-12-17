// After Done in the Explore setup sheet: one SHORT sheet per newly followed publication, in follow order,
// "Do you subscribe to X?". Yes records Subscribed; No records a decline (followed only, and the publication
// page's subscribe prompt never asks again); a swipe, the scrim or Back writes nothing (SubscribeConfirmDialog's
// rule: a dismissal is not an answer). The next question opens only after the previous sheet is gone.
import React, { useState } from 'react';
import { StyleSheet, Text, View } from 'react-native';
import { useTranslation } from 'react-i18next';

import TallSheet, { SheetButton } from '@/components/custom/sheets/TallSheet';
import { monogramHueOf, monogramInks, monogramOf } from '@/components/custom/publication-page/publication-format';
import type { SetSourcePrefResult } from '@/lib/database/services/publication-pref-ui-actions';
import type { FollowablePublication } from '@/components/custom/publication-preferences/follow-publication';
import { useSubscriptions } from '@/components/custom/publication-preferences/use-subscriptions';
import { useColors } from '@/lib/theme/tokens';

export interface SubscribeAsk {
    readonly pub: FollowablePublication;
    /** As shown (the display name). */
    readonly label: string;
    /** The Preferred boost Done wrote; Subscribed does not keep it (it would sort x3 instead of x2). */
    readonly pref?: SetSourcePrefResult;
}

const TILE = 48;

export default function SubscribeAskSheet({ queue, onDone }: { queue: readonly SubscribeAsk[]; onDone: () => void }) {
    const { t } = useTranslation();
    const colors = useColors();
    const { addSubscription, declineSubscription } = useSubscriptions();
    const [index, setIndex] = useState(0);
    const [open, setOpen] = useState(true);
    const ask = queue[index];
    if (!ask) return null;
    const chosen = { publisherId: ask.pub.publisherId, publisherName: ask.pub.rawName, countryCode: ask.pub.countryCode ?? '', subscriptionUri: null };
    const inks = monogramInks(monogramHueOf(ask.label));
    const answer = (write?: () => Promise<unknown>) => {
        if (write) void write();
        setOpen(false);
    };
    const subscribe = async () => {
        if (!(await addSubscription(chosen)) || !ask.pref) return;
        // eslint-disable-next-line @typescript-eslint/no-require-imports
        const { revertSourcePrefChange } = require('@/lib/database/services/publication-pref-ui-actions') as typeof import('@/lib/database/services/publication-pref-ui-actions');
        await revertSourcePrefChange(ask.pref);
    };
    const footer = (
        <>
            <SheetButton kind="ghost" label={t('explore.subscribeAsk.no')} onPress={() => answer(() => declineSubscription(chosen))} testID="explore-subscribe-ask-no" />
            <SheetButton kind="fill" label={t('explore.subscribeAsk.yes')} onPress={() => answer(subscribe)} testID="explore-subscribe-ask-yes" />
        </>
    );
    return (
        <TallSheet
            visible={open}
            short
            onClose={() => answer()}
            onClosed={() => {
                if (index + 1 >= queue.length) return onDone();
                setIndex(index + 1);
                setOpen(true);
            }}
            footer={footer}
            testID="explore-subscribe-ask"
        >
            <View style={styles.body}>
                <View
                    {...{ accessible: false, accessibilityElementsHidden: true, importantForAccessibility: 'no-hide-descendants' as const }}
                    style={[styles.tile, { backgroundColor: inks.fill, borderColor: inks.border }]}
                >
                    <Text style={[styles.letter, { color: inks.letter }]}>{monogramOf(ask.label)}</Text>
                </View>
                <Text accessibilityRole="header" style={[styles.title, { color: colors.ink }]} testID="explore-subscribe-ask-title">
                    {t('explore.subscribeAsk.title', { publisher: ask.label })}
                </Text>
            </View>
        </TallSheet>
    );
}

const styles = StyleSheet.create({
    body: { alignItems: 'center', gap: 12, paddingTop: 8 },
    tile: { width: TILE, height: TILE, borderRadius: 12, borderWidth: StyleSheet.hairlineWidth, alignItems: 'center', justifyContent: 'center' },
    letter: { fontSize: 20, lineHeight: 27, fontWeight: '700' },
    title: { fontSize: 20, lineHeight: 28, fontWeight: '600', textAlign: 'center' },
});
