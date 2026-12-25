// An onboarding step shown in a tall sheet. The step registers its Continue (flow/continue.ts) once its
// pick is saved, exactly as on the onboarding page; here that registration becomes the footer: "Cancel"
// with a back chevron, one step back (no chevron when `cancelCloses`: the trending sheet's Cancel closes
// it), and "Done", the step's own action. A registration with `keepForSearch` (a follow sheet after a NEW
// follow) puts "Keep articles for" above the buttons. Add a fact registers nothing: its card's Add closes.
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
    children: React.ReactNode;
}) {
    const { t } = useTranslation();
    const [action, setAction] = useState<ContinueAction | null>(null);
    const registry = useMemo(() => ({ set: setAction }), []);
    const ready = !!action?.enabled;
    const footer = ready ? (
        <>
            <SheetButton kind="ghost" icon={action.cancelCloses ? undefined : 'back'} label={t('common.cancel')} onPress={() => action.onCancel?.()} testID={`${testID}-cancel`} />
            <SheetButton kind="fill" label={t('common.done')} onPress={() => action?.onPress()} testID={`${testID}-done`} />
        </>
    ) : null;
    const footerTop = ready && action.keepForSearch ? <KeepArticlesChoice search={action.keepForSearch} testID={`${testID}-keep-for`} /> : null;
    return (
        <TallSheet visible={visible} onClose={onClose} onClosed={onClosed} footer={footer} footerTop={footerTop} testID={testID}>
            <ContinueContext.Provider value={registry}>{children}</ContinueContext.Provider>
        </TallSheet>
    );
}
