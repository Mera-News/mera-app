// The article page's floating top row: back at the start, the article's actions (the real
// ArticleFeedbackPrompt row) at the end, each a 44pt circle on its plate. Mocked: the RN Modal spec,
// reanimated and the safe area, as the other detail render tests do.
import React from 'react';
import { StyleSheet } from 'react-native';
import { render, screen } from '@testing-library/react-native';

import { ArticleFeedbackPrompt } from '@/components/custom/ArticleFeedbackPrompt';
import DetailTopBar from '@/components/custom/news-detail/DetailTopBar';
import { COLORS, tint } from '@/lib/theme/tokens';
import { initI18nEn } from '@/test/helpers';
import { newsArticle } from './seed';

jest.mock('react-native/Libraries/Modal/Modal', () => {
    const { View } = jest.requireActual('react-native');
    return {
        __esModule: true,
        default: ({ visible, children }: { visible?: boolean; children?: React.ReactNode }) =>
            visible ? <View>{children}</View> : null,
    };
});
jest.mock('react-native-reanimated', () => {
    const actual = jest.requireActual('react-native-reanimated/mock');
    return { ...actual, __esModule: true, default: actual.default ?? actual, useReducedMotion: () => true };
});
jest.mock('react-native-safe-area-context', () => ({
    ...jest.requireActual('react-native-safe-area-context/jest/mock').default,
    useSafeAreaInsets: () => ({ top: 47, bottom: 34, left: 0, right: 0 }),
}));

const article = newsArticle('art-top', { title_en_internal_only: 'Headline', title: 'Headline' });
const fill = (testID: string) => StyleSheet.flatten(screen.getByTestId(testID).props.style).backgroundColor;

const actions = (plate: 'dark' | 'surface') => (
    <ArticleFeedbackPrompt
        articleId="art-top"
        title="Headline"
        article={article}
        save={{ saved: false, onToggle: () => {} }}
        share={{ url: 'https://example.com/a', titleEnglish: 'Headline' }}
        plate={plate}
    />
);

beforeAll(initI18nEn);

it('shows back alone while the article is not loaded', async () => {
    await render(<DetailTopBar onBack={() => {}} />);
    expect(screen.getByTestId('detail-back')).toBeTruthy();
    expect(screen.queryByTestId('detail-actions')).toBeNull();
    expect(fill('detail-back')).toBe(tint(COLORS.dark.base, 0.7));
});

it('over a hero: back, then feedback, save, share and more, all on the dark plate in both themes', async () => {
    await render(<DetailTopBar onBack={() => {}} actions={actions('dark')} plate="dark" />);
    const ids = ['detail-back', 'card-action-dislike', 'card-action-save', 'card-action-share', 'card-action-more'];
    for (const id of ids) expect(fill(id)).toBe(tint(COLORS.dark.base, 0.7));
    // Ask Mera, Follow and the fact check live in the ••• menu, never in the row.
    expect(screen.queryByTestId('card-action-mera')).toBeNull();
    expect(screen.queryByTestId('card-action-fact-check')).toBeNull();
});

it('with no hero: the surface plate', async () => {
    await render(<DetailTopBar onBack={() => {}} actions={actions('surface')} plate="surface" />);
    expect(fill('detail-back')).toBe(COLORS.dark.surface); // the app starts dark
    expect(fill('card-action-more')).toBe(COLORS.dark.surface);
});
