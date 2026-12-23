// The app's sheets, drawn once from the logged-in layout (sheet-store says which). Each is an onboarding
// step in a StepSheet: Add a fact (FactsStep), Follow a story (FollowStep with today's hottest stories)
// Follow this story from an article, and a Trending now story (previewed with Cancel and Done; a close
// without Done is its Cancel, through dismissAppSheet). The store is cleared once the sheet has gone, never on close,
// so a reopen waits for the Modal to leave. The article sheet's "Something else?" turns it into Follow a
// story, in the same sheet.
import React, { useState } from 'react';

import FactsStep from '@/components/custom/onboarding/steps/FactsStep';
import FollowStep from '@/components/custom/onboarding/steps/FollowStep';
import { useAppHotTopics } from '@/components/custom/onboarding/flow/hot-topics';
import { useOnboardingCounts } from '@/components/custom/onboarding/flow/deps';
import type { OnboardingCounts } from '@/components/custom/onboarding/flow/onboarding-step';

import FollowArticleSheet from './FollowArticleSheet';
import FollowTrendingSheet from './FollowTrendingSheet';
import { clearAppSheet, closeAppSheet, dismissAppSheet, useAppSheet, type AppSheet } from './sheet-store';
import StepSheet from './StepSheet';

export default function AppSheetHost() {
    const sheet = useAppSheet((s) => s.sheet);
    const closing = useAppSheet((s) => s.closing);
    if (!sheet) return null;
    return <OpenSheet key={sheet.kind} sheet={sheet} visible={!closing} />;
}

function OpenSheet({ sheet, visible }: { sheet: AppSheet; visible: boolean }) {
    // Null until the first read: a step never decides on a false zero.
    const counts = useOnboardingCounts();
    // The article sheet's "Something else?": from then on the sheet is the free-text follow.
    const [ownWords, setOwnWords] = useState(false);
    const testID =
        sheet.kind === 'fact'
            ? 'sheet-fact'
            : sheet.kind === 'follow'
              ? 'sheet-follow'
              : sheet.kind === 'follow-trending'
                ? 'sheet-follow-trending'
                : 'sheet-follow-article';
    return (
        <StepSheet visible={visible} onClose={dismissAppSheet} onClosed={clearAppSheet} testID={testID}>
            {(round) =>
                !counts ? null : sheet.kind === 'fact' ? (
                    <FactsStep key={round} host="sheet" nth={1} counts={counts} onDone={closeAppSheet} />
                ) : sheet.kind === 'follow-trending' ? (
                    <FollowTrendingSheet key={round} label={sheet.label} search={sheet.search} />
                ) : sheet.kind === 'follow' || ownWords ? (
                    <FollowSheetStep key={round} counts={counts} autoFocus={ownWords} />
                ) : (
                    <FollowArticleSheet
                        key={round}
                        subject={sheet.subject}
                        country={counts.country}
                        onDone={closeAppSheet}
                        onSomethingElse={() => setOwnWords(true)}
                    />
                )
            }
        </StepSheet>
    );
}

function FollowSheetStep({ counts, autoFocus }: { counts: OnboardingCounts; autoFocus?: boolean }) {
    const hotTopics = useAppHotTopics(counts.country);
    return <FollowStep host="sheet" nth={1} counts={counts} hotTopics={hotTopics} onDone={closeAppSheet} autoFocus={autoFocus} />;
}
