// In the reader's language a stored English fact statement, follow subject render through
// the translator, not raw. The translation service is cached for Hindi, as the translator leaves it.
import React from 'react';
import { act, cleanup, render, screen, waitFor } from '@testing-library/react-native';

import type { OnboardingNewsGroup } from '@/components/custom/onboarding/flow/deps';
import NewsPage from '@/components/custom/onboarding/parts/NewsPage';
import { CompactNewsCard } from '@/components/custom/onboarding/parts/NewsCard';
import { __translationCacheBufferSizeForTests, flushTranslationCacheWrites } from '@/lib/database/services/translation-cache-service';
import { useAppLanguageStore } from '@/lib/stores/app-language-store';
import { getTranslationQueueStats } from '@/lib/translation-queue';
import { initI18nEn } from '@/test/helpers';

beforeAll(initI18nEn);
beforeEach(() => {
    useAppLanguageStore.setState({ appLanguage: 'hi' });
    for (const [en, hi] of [['I cycle to work', 'मैं काम पर साइकिल चलाता हूं'], ['Dutch elections', 'डच चुनाव'], ['Amsterdam housing', 'एम्स्टर्डम आवास']]) {
        useAppLanguageStore.getState().cacheTranslation(en, hi, { forLanguage: 'hi', source: 'en' });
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
    { key: 'fact-1', kind: 'fact', subject: 'I cycle to work', status: 'ready', createdAt: 2, cards: [] },
    { key: 'follow:s1', storyId: 's1', kind: 'follow', subject: 'Dutch elections', status: 'ready', createdAt: 1, cards: [] },
];

it('the fact statement renders through the translator', async () => {
    const fact = groups[0];
    await render(<NewsPage kind="fact" group={fact} testID="p" />);
    expect(await screen.findByText('मैं काम पर साइकिल चलाता हूं')).toBeTruthy();
    expect(screen.queryByText('I cycle to work')).toBeNull();
    // The translated statement sits inside the one header heading, on the highlighter.
    expect(screen.getByRole('header')).toHaveTextContent(/मैं काम पर साइकिल चलाता हूं/);
});

it('the followed story page in a sheet shows the compact heading', async () => {
    const follow = groups[1];
    await render(<NewsPage kind="follow" group={follow} testID="p" embedded />);
    expect(screen.getByRole('header')).toHaveTextContent('A few headlines');
});

it('a news card title renders through the translator', async () => {
    useAppLanguageStore.getState().cacheTranslation('Dutch cabinet falls', 'डच सरकार गिरी', { forLanguage: 'hi', source: 'en' });
    const card = {
        key: 'r1',
        kind: 'row',
        suggestion: { _id: 'r1', title_en: 'Dutch cabinet falls', title_original: 'Dutch cabinet falls', language_code: 'en', publication_name: 'NOS', country_code: 'NL', createdAt: '2026-01-01T00:00:00Z' },
    } as unknown as React.ComponentProps<typeof CompactNewsCard>['card'];
    await render(<CompactNewsCard card={card} />);
    expect(await screen.findByText('डच सरकार गिरी')).toBeTruthy();
});

// A remembered translation flushes on a 1.5 s timer (beforeEach seeds three). Left pending when the
// file ended, the timer fired into the next test file in the same worker and threw from the
// torn-down Sentry facade (seen as a headline-depth-model failure in the full run).
afterAll(() => {
    expect(__translationCacheBufferSizeForTests()).toBe(0);
});
