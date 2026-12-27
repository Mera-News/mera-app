// "Publications I read ___": names of the home country's publications pass through the empty blank, a tap
// lists them, and typing finds any publication Mera News reads. A pick becomes a tab. Nothing typed is stored or logged.
import { getLocales } from 'expo-localization';
import React, { useRef, useState } from 'react';
import { Keyboard, type TextInput } from 'react-native';
import { useTranslation } from 'react-i18next';
import Animated from 'react-native-reanimated';

import { appearIn, appearOut } from '@/components/ui/appear/presets';

import { useCloseOnBack } from '../flow/back';
import { useContinue } from '../flow/continue';
import type { OnboardingCounts } from '../flow/onboarding-step';
import type { SetupTabs } from '../flow/setup-tabs';
import type { Outlet } from '../flow/use-outlets';
import { usePublicationMatches } from '../flow/use-publication-matches';
import BlankSentence from '../parts/BlankSentence';
import CyclingHint from '../parts/CyclingHint';
import { PublicationMatchList } from '../parts/MatchLists';
import { useAnchor } from '../parts/SuggestOverlay';

interface TrustStepProps {
    readonly tabs: SetupTabs;
    readonly counts: OnboardingCounts;
    readonly onDone: () => void;
}

export default function TrustStep({ tabs, counts, onDone }: TrustStepProps) {
    const { t } = useTranslation();
    const country = counts.country ?? tabs.pages.find((p) => p.kind === 'country')?.id.slice('country:'.length) ?? '';
    // With no country picked the list is the phone's region's, to browse: nothing is saved for it.
    const listed = country || (getLocales()[0]?.regionCode ?? '');
    const [typed, setTyped] = useState('');
    const [focused, setFocused] = useState(false);
    const [anchor, onQuestionLayout] = useAnchor();
    const field = useRef<React.ComponentRef<typeof TextInput>>(null);
    const hasTab = (o: Outlet) => tabs.pages.some((p) => p.id === `pub:${o.id}`);
    const { query, outlets, rows, waiting, failed, none, retry } = usePublicationMatches(typed, listed, hasTab);
    const open = focused && (rows.length > 0 || waiting || failed || none);
    const names = (country ? outlets : []).filter((o) => !hasTab(o)).map((o) => o.name);

    const close = () => {
        setFocused(false);
        Keyboard.dismiss();
    };
    useCloseOnBack(open, close);
    useContinue(open ? null : { enabled: true, onPress: onDone });

    const pick = (o: Outlet) => {
        close();
        setTyped('');
        if (hasTab(o)) {
            tabs.open(`pub:${o.id}`);
            return;
        }
        void tabs.addPublication({ publisherId: o.id, rawName: o.name, countryCode: o.countryCode });
    };

    return (
        <>
            <Animated.View entering={appearIn()} exiting={appearOut()} onLayout={onQuestionLayout} testID="onboarding-trust-question">
                <BlankSentence
                    template={t('onboarding.v2.sources.sentence')}
                    value={typed}
                    onChangeText={(text) => {
                        setTyped(text);
                        setFocused(true);
                    }}
                    fieldLabel={t('onboarding.v2.sources.field')}
                    hintNode={!focused && !typed && names.length ? <CyclingHint names={names} /> : undefined}
                    autoCapitalize="words"
                    returnKeyType="done"
                    onSubmitEditing={() => {
                        // The list is closed: show it again, never pick a row the reader cannot see.
                        if (!focused) {
                            setFocused(true);
                            field.current?.focus();
                        } else if (!query) close();
                        else if (rows[0]) pick(rows[0]);
                    }}
                    inputRef={field}
                    onFocus={() => setFocused(true)}
                    onBlur={() => setFocused(false)}
                    testID="onboarding-trust-field"
                />
            </Animated.View>
            {open ? (
                <PublicationMatchList
                    anchor={anchor}
                    query={query}
                    rows={rows}
                    labelOf={(o) => t('onboarding.v2.sources.pickA11y', { name: o.name })}
                    onPick={pick}
                    searching={waiting}
                    failed={failed}
                    onRetry={retry}
                    noMatch={none}
                    testID="onboarding-trust"
                />
            ) : null}
        </>
    );
}
