// The why box's left rule takes the level's colour (owner, round 2): Emergency
// and High the crimson mark, Medium warning amber, Low the quiet line grey.
import { act, render, screen } from '@testing-library/react-native';
import React from 'react';
import { StyleSheet } from 'react-native';

import ReasonNote from '@/components/custom/cards/ReasonNote';
import { COLORS } from '@/lib/theme/tokens';
import { initI18nEn } from '@/test/helpers';

jest.mock('@/lib/database/services/fact-service', () => ({
    ...jest.requireActual('@/lib/database/services/fact-service'),
    getFactsForTopicTexts: async () => [],
}));

const c = COLORS.dark;
beforeAll(initI18nEn);

it.each([
    ['Emergency', 1.2, c.accentMark],
    ['High', 0.85, c.accentMark],
    ['Medium', 0.65, c.warning],
    ['Low', 0.45, c.line],
])('%s: the rule is the level colour', async (_name, relevance, colour) => {
    await render(<ReasonNote relevance={relevance} reason="Why it matters." topicIds={[]} testID="note" maxNoteLines={4} />);
    await act(async () => {});
    const box = StyleSheet.flatten(screen.getByTestId('note').props.style);
    expect(StyleSheet.flatten(screen.getByTestId('note-rule').props.style).backgroundColor).toBe(colour);
    // No border: iOS smears a bordered rounded view's rule colour along its edges.
    expect(box.borderLeftColor).toBeUndefined();
    expect(box.borderLeftWidth).toBeUndefined();
});

it('the reason text is start-aligned, as normal text (owner)', async () => {
    await render(<ReasonNote relevance={0.85} reason="Why it matters." topicIds={[]} testID="note" maxNoteLines={4} />);
    await act(async () => {});
    const text = screen.getByText('Why it matters.');
    expect(StyleSheet.flatten(text.props.style).textAlign).toBeUndefined();
});
