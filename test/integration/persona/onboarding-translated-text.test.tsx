// In the reader's language a stored English fact statement, follow subject and topic render through
// the translator, not raw. The translation service is cached for Hindi, as the translator leaves it.
import React from 'react';
import { render, screen } from '@testing-library/react-native';

import type { OnboardingNewsGroup } from '@/components/custom/onboarding/flow/deps';
import NewsArea from '@/components/custom/onboarding/parts/NewsArea';
import TopicSuggestions from '@/components/custom/onboarding/parts/TopicSuggestions';
import { useAppLanguageStore } from '@/lib/stores/app-language-store';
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
afterEach(() => useAppLanguageStore.setState({ appLanguage: 'en' }));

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
