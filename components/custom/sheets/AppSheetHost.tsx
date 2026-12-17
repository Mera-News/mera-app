// The app's sheets, drawn once from the logged-in layout (sheet-store says which). Each is an onboarding
// step in a StepSheet: Add a fact (FactsStep), Follow a story (FollowStep with today's hottest stories)
// and Follow this story from an article. The store is cleared once the sheet has gone, never on close,
// so a reopen waits for the Modal to leave.
import React from 'react';

import FactsStep from '@/components/custom/onboarding/steps/FactsStep';
import FollowStep from '@/components/custom/onboarding/steps/FollowStep';
import { useAppHotTopics } from '@/components/custom/onboarding/flow/hot-topics';
import { useOnboardingCounts } from '@/components/custom/onboarding/flow/deps';
import type { OnboardingCounts } from '@/components/custom/onboarding/flow/onboarding-step';

import FollowArticleSheet from './FollowArticleSheet';
import { clearAppSheet, closeAppSheet, useAppSheet, type AppSheet } from './sheet-store';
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
    const testID = sheet.kind === 'fact' ? 'sheet-fact' : sheet.kind === 'follow' ? 'sheet-follow' : 'sheet-follow-article';
    return (
        <StepSheet visible={visible} onClose={closeAppSheet} onClosed={clearAppSheet} testID={testID}>
            {(round) =>
                !counts ? null : sheet.kind === 'fact' ? (
                    <FactsStep key={round} host="sheet" nth={1} counts={counts} onDone={closeAppSheet} />
                ) : sheet.kind === 'follow' ? (
                    <FollowSheetStep key={round} counts={counts} />
                ) : (
                    <FollowArticleSheet key={round} subject={sheet.subject} country={counts.country} onDone={closeAppSheet} />
                )
            }
        </StepSheet>
    );
}

function FollowSheetStep({ counts }: { counts: OnboardingCounts }) {
    const hotTopics = useAppHotTopics(counts.country);
    return <FollowStep host="sheet" nth={1} counts={counts} hotTopics={hotTopics} onDone={closeAppSheet} />;
}
