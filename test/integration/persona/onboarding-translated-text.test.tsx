// In the reader's language a stored English fact statement, follow subject and topic render through
// the translator, not raw. The translation service is cached for Hindi, as the translator leaves it.
import React from 'react';
import { act, cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react-native';

import type { OnboardingNewsGroup } from '@/components/custom/onboarding/flow/deps';
import NewsArea from '@/components/custom/onboarding/parts/NewsArea';
import { CompactNewsCard } from '@/components/custom/onboarding/parts/NewsCard';
import TopicSuggestions from '@/components/custom/onboarding/parts/TopicSuggestions';
import { __translationCacheBufferSizeForTests, flushTranslationCacheWrites } from '@/lib/database/services/translation-cache-service';
import { useAppLanguageStore } from '@/lib/stores/app-language-store';
import { getTranslationQueueStats } from '@/lib/translation-queue';
import * as visibilityTick from '@/lib/visibility-tick';
import { initI18nEn } from '@/test/helpers';

jest.mock('@/components/custom/onboarding/flow/deps', () => ({
    ...jest.requireActual('@/components/custom/onboarding/flow/deps'),
    useFactTopicSuggestions: () => ({
        topics: [{ id: 't1', text: 'Amsterdam housing' }],
        status: 'ready',
        remove: jest.fn(),
        addOwn: jest.fn(),
        suggestMore: jest.fn(),
    }),
}));

beforeAll(initI18nEn);
beforeEach(() => {
    useAppLanguageStore.setState({ appLanguage: 'hi' });
    for (const [en, hi] of [['I cycle to work', 'मैं काम पर साइकिल चलाता हूं'], ['Dutch elections', 'डच चुनाव'], ['Amsterdam housing', 'एम्स्टर्डम आवास']]) {
        useAppLanguageStore.getState().cacheTranslation(en, hi);
    }
});
afterEach(async () => {
    // Unmount, let the last translations land, then write what they remembered now, while the
    // database and the test host are alive, rather than on the 1.5 s timer after the file ends.
    cleanup();
    await waitFor(() => {
        const q = getTranslationQueueStats();
        expect(q.pending + q.inFlight).toBe(0);
    });
    await act(async () => {});
    useAppLanguageStore.setState({ appLanguage: 'en' });
    await flushTranslationCacheWrites();
});

const groups: OnboardingNewsGroup[] = [
    { key: 'fact-1', kind: 'fact', subject: 'I cycle to work', status: 'empty', createdAt: 2, cards: [] },
    { key: 'follow:s1', storyId: 's1', kind: 'follow', subject: 'Dutch elections', status: 'empty', createdAt: 1, cards: [] },
];

it('the fact statement and followed story title render through the translator', async () => {
    await render(<NewsArea groups={groups} onRetry={jest.fn()} />);
    expect(await screen.findByText('मैं काम पर साइकिल चलाता हूं')).toBeTruthy();
    expect(await screen.findByText('डच चुनाव')).toBeTruthy();
    expect(screen.queryByText('I cycle to work')).toBeNull();
});

it('a topic chip renders through the translator', async () => {
    await render(<TopicSuggestions factId="f1" />);
    expect(await screen.findByText('एम्स्टर्डम आवास')).toBeTruthy();
});

it('a news card title renders through the translator', async () => {
    useAppLanguageStore.getState().cacheTranslation('Dutch cabinet falls', 'डच सरकार गिरी');
    const card = {
        key: 'h1',
        kind: 'headline',
        article: { _id: 'a1', title: 'Dutch cabinet falls', title_en: 'Dutch cabinet falls', original_language_code: 'en', pubDate: '2026-01-01T00:00:00Z', publicationSource: null },
    } as unknown as React.ComponentProps<typeof CompactNewsCard>['card'];
    await render(<CompactNewsCard card={card} />);
    expect(await screen.findByText('डच सरकार गिरी')).toBeTruthy();
});

it('the topic chip row ticks the visibility check on scroll and on content size', async () => {
    const spy = jest.spyOn(visibilityTick, 'notifyScrollTick');
    await render(<TopicSuggestions factId="f1" />);
    const row = await screen.findByText('एम्स्टर्डम आवास');
    fireEvent.scroll(row, { nativeEvent: { contentOffset: { x: 10, y: 0 } } });
    fireEvent(row, 'contentSizeChange', 400, 100);
    expect(spy).toHaveBeenCalledTimes(2);
});

// A remembered translation flushes on a 1.5 s timer (beforeEach seeds three). Left pending when the
// file ended, the timer fired into the next test file in the same worker and threw from the
// torn-down Sentry facade (seen as a headline-depth-model failure in the full run).
afterAll(() => {
    expect(__translationCacheBufferSizeForTests()).toBe(0);
});
