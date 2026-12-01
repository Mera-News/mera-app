// The word-by-word reveal draws over the note in the same place the final text
// sits: end-aligned (owner, round 3), so the words never jump sides when the
// reveal hands over to the real text. Spaces lead each word but the first, so
// no line ends one space short of the end edge.
import { act, render, screen } from '@testing-library/react-native';
import React from 'react';
import { StyleSheet } from 'react-native';

import ReasonNote from '@/components/custom/cards/ReasonNote';
import { initI18nEn } from '@/test/helpers';

jest.mock('@/lib/motion-gate', () => ({ ...jest.requireActual('@/lib/motion-gate'), useMotionAllowed: () => true }));
jest.mock('@/lib/database/services/fact-service', () => ({
    ...jest.requireActual('@/lib/database/services/fact-service'),
    getFactsForTopicTexts: async () => [],
}));

beforeAll(initI18nEn);

it('aligns the reveal overlay to the end edge, with no trailing space on a word', async () => {
    const view = await render(<ReasonNote relevance={0.65} reason="" pendingMode="writing" topicIds={[]} testID="note" maxNoteLines={4} />);
    await act(async () => {});
    await view.rerender(<ReasonNote relevance={0.65} reason="Rents rise in your city" pendingMode="writing" topicIds={[]} testID="note" maxNoteLines={4} />);
    const overlay = screen.getByTestId('note-word-reveal', { includeHiddenElements: true });
    expect(StyleSheet.flatten(overlay.props.style).justifyContent).toBe('flex-end');
    const words = screen.getAllByText(/Rents|rise|city/, { includeHiddenElements: true }).map((n) => n.props.children);
    expect(words).toContain('Rents');
    expect(words).toContain(' rise');
    expect(words.some((w: string) => w.endsWith(' '))).toBe(false);
});
