// The matched-facts line is for a row WITHOUT a reason only (owner): once the reason is written it
// says why on its own, and a facts line under it repeats it. The fakes are the facts query and the
// glyph, which only shows what it was asked to draw.
import { act, render } from '@testing-library/react-native';
import React from 'react';
import ReasonNote from '@/components/custom/cards/ReasonNote';
import { translationCacheKey, useAppLanguageStore } from '@/lib/stores/app-language-store';
import { initI18nEn } from '@/test/helpers';

const mockFacts = jest.fn();
jest.mock('@/lib/database/services/fact-service', () => ({
    ...jest.requireActual('@/lib/database/services/fact-service'),
    getFactsForTopicTexts: (...a: unknown[]) => mockFacts(...a),
}));

jest.mock('@/components/custom/state-glyph/StateGlyph', () => {
    const { View } = require('react-native');
    return {
        __esModule: true,
        default: ({ kind, moving }: { kind: string; moving: boolean }) => <View testID={`glyph-${kind}-${moving ? 'moving' : 'still'}`} />,
    };
});

beforeAll(initI18nEn);

describe('ReasonNote with a reason', () => {
    it('shows the reason and no matched facts line', async () => {
        mockFacts.mockResolvedValue([{ statement: 'follows arsenal' }]);
        const { getByText, queryByText } = await render(
            <ReasonNote relevance={0.8} reason="A transfer story." topicIds={['t-1']} testID="note" maxNoteLines={4} />,
        );
        await act(async () => {});
        expect(getByText('A transfer story.')).toBeTruthy();
        expect(queryByText(/Follows Arsenal/)).toBeNull();
    });
});

describe('ReasonNote waiting for a reason', () => {
    it('moves the pen only while Mera writes this very note', async () => {
        mockFacts.mockResolvedValue([]);
        const note = (writingNow: boolean) => <ReasonNote relevance={0.8} reason="" pendingMode="writing" writingNow={writingNow} />;
        const view = await render(note(false));
        await act(async () => {});
        expect(view.getByTestId('glyph-pen-still', { includeHiddenElements: true })).toBeTruthy();
        await view.rerender(note(true));
        expect(view.getByTestId('glyph-pen-moving', { includeHiddenElements: true })).toBeTruthy();
    });
});

it('a row without a reason names its facts in the reader\'s language', async () => {
    mockFacts.mockResolvedValue([{ statement: 'Lives in Jabalpur' }]);
    useAppLanguageStore.setState({
        appLanguage: 'hi',
        cache: new Map([[translationCacheKey('Lives In Jabalpur', null), 'जाबलपुर में रहते हैं']]),
    });
    const view = await render(<ReasonNote relevance={0.1} reason="" pendingMode="failed" topicIds={['t-1']} testID="note" />);
    await act(async () => {});
    expect(view.getByTestId('note-facts')).toHaveTextContent('जाबलपुर में रहते हैं');
    await act(async () => useAppLanguageStore.setState({ appLanguage: 'en', cache: new Map() }));
});
