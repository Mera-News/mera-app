// A note that lands while the box shows "writing" appears as one fade of the whole note: no word overlay,
// and the text is the real note, whole.
import { act, render, screen } from '@testing-library/react-native';
import React from 'react';

import ReasonNote from '@/components/custom/cards/ReasonNote';
import { initI18nEn } from '@/test/helpers';

jest.mock('@/lib/database/services/fact-service', () => ({
    ...jest.requireActual('@/lib/database/services/fact-service'),
    getFactsForTopicTexts: async () => [],
}));

beforeAll(initI18nEn);

it('shows a landed note whole, with no word-by-word overlay', async () => {
    const view = await render(<ReasonNote relevance={0.65} reason="" pendingMode="writing" topicIds={[]} testID="note" maxNoteLines={4} />);
    await act(async () => {});
    await view.rerender(<ReasonNote relevance={0.65} reason="Rents rise in your city" pendingMode="writing" topicIds={[]} testID="note" maxNoteLines={4} />);
    expect(screen.queryByTestId('note-word-reveal', { includeHiddenElements: true })).toBeNull();
    expect(screen.getByText('Rents rise in your city', { includeHiddenElements: true })).toBeTruthy();
});
