// An onboarding step shown in a tall sheet. The step registers its Continue (flow/continue.ts) once its
// pick is saved, exactly as on the onboarding page; here that registration becomes the footer: "Cancel"
// with a back chevron, one step back (no chevron when `cancelCloses`: the trending sheet's Cancel closes
// it), and "Done", the step's own action. A registration with `keepForSearch` (a follow sheet after a NEW
// follow) puts "Keep articles for" above the buttons. Add a fact registers nothing: its card's Add closes.
//
// In setup the sheet has setup's card over it, unless a step registers (setup's topics page): then the footer
// is one full-width Continue. The sheet leaves when setup moves to another question.
import React, { useEffect, useMemo, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { StyleSheet } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { ContinueContext, type ContinueAction } from '@/components/custom/onboarding/flow/continue';
import { useKeyboardHeight } from '@/components/custom/onboarding/flow/use-keyboard-up';
import SetupCard from '@/components/custom/setup/SetupCard';
import SetupRay from '@/components/custom/setup/SetupRay';
import { useSetupAdded } from '@/components/custom/setup/use-setup-added';
import { TAB_BAR_HEIGHT, useTabBarTop } from '@/lib/navigation/tab-bar';
import { useSetupCardRoom, useSetupOn, useSetupStep } from '@/lib/setup/setup-store';

import KeepArticlesChoice from './KeepArticlesChoice';
import TallSheet, { SheetButton } from './TallSheet';

export default function StepSheet({
    visible,
    onClose,
    onClosed,
    testID,
    children,
}: {
    visible: boolean;
    onClose: () => void;
    onClosed: () => void;
    testID: string;
    children: React.ReactNode;
}) {
    const { t } = useTranslation();
    const [action, setAction] = useState<ContinueAction | null>(null);
    const registry = useMemo(() => ({ set: setAction }), []);
    const inSetup = useSetupOn();
    const step = useSetupStep();
    const [openedAt] = useState(step);
    useEffect(() => {
        if (step !== openedAt) onClose();
    }, [step, openedAt, onClose]);

    const [carded, setCarded] = useState(false);
    const card = inSetup && !action ? <OpeningCard onShow={setCarded} /> : null;
    // Where SetupCard sits: its height (the host's card reports it) over the tab bar.
    const barTop = useTabBarTop();
    const insets = useSafeAreaInsets();
    const cardRoom = useSetupCardRoom();
    const keyboard = useKeyboardHeight();
    const room =
        card && carded && keyboard === 0
            ? cardRoom + 12 + (barTop !== null && barTop > insets.bottom ? barTop : insets.bottom + TAB_BAR_HEIGHT)
            : undefined;

    const ready = !!action?.enabled;
    const footer = !ready ? null : inSetup ? (
        <SetupRay on style={styles.alone}>
            <SheetButton kind="fill" tall label={t('onboarding.v2.top.continue')} onPress={() => action.onPress()} testID={`${testID}-continue`} />
        </SetupRay>
    ) : (
        <>
            <SheetButton kind="ghost" icon={action.cancelCloses ? undefined : 'back'} label={t('common.cancel')} onPress={() => action.onCancel?.()} testID={`${testID}-cancel`} />
            <SheetButton kind="fill" label={t('common.done')} onPress={() => action?.onPress()} testID={`${testID}-done`} />
        </>
    );
    const footerTop = ready && action.keepForSearch ? <KeepArticlesChoice search={action.keepForSearch} testID={`${testID}-keep-for`} /> : null;
    return (
        <TallSheet visible={visible} onClose={onClose} onClosed={onClosed} footer={footer} footerTop={footerTop} overlay={card} overlayRoom={room} testID={testID}>
            <ContinueContext.Provider value={registry}>{children}</ContinueContext.Provider>
        </TallSheet>
    );
}

/** Setup's card, only on a sheet opened with nothing added; decided once for the opening. */
function OpeningCard({ onShow }: { onShow: (shown: boolean) => void }) {
    const added = useSetupAdded(useSetupStep());
    const [first, setFirst] = useState<number | null>(null);
    if (first === null && added !== null) setFirst(added);
    useEffect(() => {
        if (first === 0) onShow(true);
    }, [first, onShow]);
    return first === 0 ? <SetupCard inSheet /> : null;
}

const styles = StyleSheet.create({
    // A row, so the button's own flex is its width.
    alone: { flex: 1, flexDirection: 'row' },
});
