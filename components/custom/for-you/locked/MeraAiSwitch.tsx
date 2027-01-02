// The reader's Mera AI switch and the one line under it. Off is the reader's own choice, kept over any
// plan (setMeraAiOff). On takes what there is: the plan or this phone, else the free days, else the
// plans page (turnMeraAiOn). The whole row is one control, so a screen reader hears state and line.
import React, { useEffect, useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { AccessibilityInfo, ActivityIndicator, Platform, Pressable, StyleSheet, View } from 'react-native';

import { useOnboardingDirection } from '@/components/custom/onboarding/flow/direction';
import { SHEET_MAX_SCALE } from '@/components/custom/onboarding/parts/BlankSentence';
import { Switch } from '@/components/ui/switch';
import { Text } from '@/components/ui/text';
import { useSubscriptionStore } from '@/lib/stores/subscription-store';
import { turnMeraAiOn } from '@/lib/subscription/mera-ai-navigation';
import { trialOnOffer, useServerTrialOffer } from '@/lib/subscription/trial';
import { meraAiWithoutChoice, setMeraAiOff, useMeraAi, usePlanAi } from '@/lib/subscription/use-mera-ai';
import { useColors } from '@/lib/theme/tokens';

const FAILURE = { used: 'meraAiSwitch.needsPlan', offline: 'trial.offline', failed: 'trial.failed' } as const;

export interface MeraAiSwitchProps {
    testID: string;
    onBusy?: (busy: boolean) => void;
    /** Free days were started by this switch. */
    onStarted?: () => void;
}

export default function MeraAiSwitch({ testID, onBusy, onStarted }: MeraAiSwitchProps) {
    const { t, i18n } = useTranslation();
    const c = useColors();
    const dir = useOnboardingDirection();
    const on = useMeraAi() === 'on';
    const unread = usePlanAi() === 'unknown';
    // Turning it on takes free days or a plan. A store selector, so it is asked again on every render.
    const needsPlan = useSubscriptionStore(() => meraAiWithoutChoice() === 'off');
    // The running free days' end; null on a paid plan.
    const freeEnds = useSubscriptionStore((s) => {
        if (s.serverPaid || s.tier === 'individual' || s.tier === 'professional' || !s.trialEndsAt) return null;
        const ends = Date.parse(s.trialEndsAt);
        return ends > Date.now() ? ends : null;
    });
    const offer = useServerTrialOffer();
    const [busy, setBusy] = useState(false);
    const [failed, setFailed] = useState<keyof typeof FAILURE | null>(null);
    // `busy` arrives with the next render: a second tap before it must not start again.
    const starting = useRef(false);
    // A start that ran out of time may still succeed.
    const late = useRef(false);

    const checked = busy || on;
    const offerUnread = needsPlan && offer === undefined;
    const failure = failed && !checked ? t(FAILURE[failed]) : null;
    let line: string | null = failure;
    if (!line && !unread) {
        if (freeEnds) {
            line = t('meraAiSwitch.freeUntil', { date: new Intl.DateTimeFormat(i18n.language, { day: 'numeric', month: 'long' }).format(freeEnds) });
        } else if (needsPlan && !offerUnread) {
            line = t(trialOnOffer(offer) ? 'meraAiSwitch.unused' : 'meraAiSwitch.needsPlan');
        }
    }

    // accessibilityLiveRegion is Android only.
    useEffect(() => {
        if (failure && Platform.OS === 'ios') AccessibilityInfo.announceForAccessibility(failure);
    }, [failure]);
    useEffect(() => {
        if (!late.current || !on) return;
        late.current = false;
        onStarted?.();
    }, [on, onStarted]);

    const toggle = async () => {
        if (starting.current) return;
        setFailed(null);
        late.current = false;
        if (on) return setMeraAiOff(true);
        starting.current = true;
        setBusy(true);
        onBusy?.(true);
        const result = await turnMeraAiOn();
        starting.current = false;
        setBusy(false);
        onBusy?.(false);
        if (result === 'started') onStarted?.();
        if (result === 'used' || result === 'offline' || result === 'failed') setFailed(result);
        late.current = result === 'offline';
    };

    const label = t('meraAiSwitch.label');
    const disabled = busy || unread || offerUnread;
    const text = [dir.text, { color: failure ? c.ink : c.ink2 }];

    return (
        <Pressable
            testID={testID}
            accessible
            accessibilityRole="switch"
            accessibilityLabel={line ? `${label}, ${line}` : label}
            accessibilityState={{ checked, busy, disabled }}
            disabled={disabled}
            onPress={() => void toggle()}
        >
            <View testID={`${testID}-row`} style={[styles.row, { flexDirection: dir.row }]}>
                <Text maxFontSizeMultiplier={SHEET_MAX_SCALE} style={[styles.label, dir.text, { color: c.ink }]}>
                    {label}
                </Text>
                {busy ? <ActivityIndicator testID={`${testID}-spinner`} color={c.ink2} /> : null}
                {/* Drawn only: the row takes the tap. */}
                <View pointerEvents="none" accessibilityElementsHidden importantForAccessibility="no-hide-descendants">
                    <Switch value={checked} disabled={unread || offerUnread} />
                </View>
            </View>
            {line ? (
                <Text testID={`${testID}-line`} accessibilityLiveRegion="polite" maxFontSizeMultiplier={SHEET_MAX_SCALE} style={[styles.line, text]}>
                    {line}
                </Text>
            ) : null}
        </Pressable>
    );
}

const styles = StyleSheet.create({
    row: { alignItems: 'center', gap: 12, minHeight: 44 },
    label: { flex: 1, fontSize: 17, lineHeight: 24, fontWeight: '600' },
    line: { fontSize: 14, lineHeight: 21 },
});
