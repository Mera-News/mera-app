// An onboarding step shown in a tall sheet. The step registers its Continue (flow/continue.ts) once its
// pick is saved, exactly as on the onboarding page; here that registration becomes the footer: "Add
// another" gives a fresh step (the saved pick stays) and "Done" runs the step's own action, which ends
// in its onDone, which closes the sheet. So the sheet's buttons follow the step's own gating. A step that
// registers `onCancel` (the follow sheets) gets "Cancel" with a back chevron there instead: one step back
// (no chevron when `cancelCloses`: the trending sheet's Cancel closes it). A registration with
// `keepForSearch` (a follow sheet after a NEW follow) puts "Keep articles for" above the buttons.
import React, { useMemo, useState } from 'react';
import { useTranslation } from 'react-i18next';

import { ContinueContext, type ContinueAction } from '@/components/custom/onboarding/flow/continue';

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
    /** The step for one round: `round` changes on Add another, so a step keyed on it starts fresh. */
    children: (round: number) => React.ReactNode;
}) {
    const { t } = useTranslation();
    const [round, setRound] = useState(0);
    const [action, setAction] = useState<ContinueAction | null>(null);
    const registry = useMemo(() => ({ set: setAction }), []);
    const ready = !!action?.enabled;
    const footer = ready ? (
        <>
            {action.onCancel ? (
                <SheetButton kind="ghost" icon={action.cancelCloses ? undefined : 'back'} label={t('common.cancel')} onPress={() => action.onCancel?.()} testID={`${testID}-cancel`} />
            ) : (
            <SheetButton
                kind="ghost"
                label={t('sheets.addAnother')}
                onPress={() => {
                    setAction(null);
                    setRound((n) => n + 1);
                }}
                testID={`${testID}-add-another`}
            />
            )}
            <SheetButton kind="fill" label={t('common.done')} onPress={() => action?.onPress()} testID={`${testID}-done`} />
        </>
    ) : null;
    const footerTop = ready && action.keepForSearch ? <KeepArticlesChoice search={action.keepForSearch} testID={`${testID}-keep-for`} /> : null;
    return (
        <TallSheet visible={visible} onClose={onClose} onClosed={onClosed} footer={footer} footerTop={footerTop} testID={testID}>
            <ContinueContext.Provider value={registry}>{children(round)}</ContinueContext.Provider>
        </TallSheet>
    );
}
