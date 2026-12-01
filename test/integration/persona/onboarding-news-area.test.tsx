// The onboarding news area: today's Feed cards with no actions, a heading per group, Mera's note on a
// fact's cards, and a tap that opens nothing.
import React from 'react';
import { StyleSheet } from 'react-native';
import { fireEvent, render, screen } from '@testing-library/react-native';

import type { OnboardingNewsGroup } from '@/components/custom/onboarding/flow/deps';
import NewsArea from '@/components/custom/onboarding/parts/NewsArea';
import type { ForYouSuggestion } from '@/lib/stores/for-you-store';
import { toastManager } from '@/lib/toast-manager';
import { initI18nEn } from '@/test/helpers';

const row = (id: string, extra: Partial<ForYouSuggestion> = {}) =>
    ({
        _id: id,
        articleId: id,
        relevance: 0.7,
        reason: '',
        title_en: `Headline ${id}`,
        title_original: null,
        language_code: 'en',
        country_code: 'NL',
        publication_name: 'NOS',
        image_url: null,
        firstPubDate: new Date().toISOString(),
        createdAt: new Date().toISOString(),
        ...extra,
    }) as ForYouSuggestion;

const groups: OnboardingNewsGroup[] = [
    {
        key: 'fact-1',
        kind: 'fact',
        subject: 'I cycle to work',
        status: 'ready',
        createdAt: 3,
        cards: [
            { kind: 'fact', key: 'f1', suggestion: row('f1', { reason: 'You cycle this route every day.' }), why: 'done' },
            { kind: 'fact', key: 'f2', suggestion: row('f2'), why: 'reading' },
            { kind: 'fact', key: 'f3', suggestion: row('f3'), why: 'timedOut' },
        ],
    },
    { key: 'follow:story-1', storyId: 'story-1', kind: 'follow', subject: 'Dutch elections', status: 'empty', createdAt: 2, cards: [] },
    { key: 'source:nos', kind: 'sources', subject: 'NOS', source: { key: 'nos', publisherId: 'pub-nos', names: ['NOS'] }, status: 'ready', createdAt: 1, cards: [{ kind: 'row', key: 's1', suggestion: row('s1'), starred: true }] },
    { key: 'country', kind: 'country', subject: 'NL', status: 'offline', createdAt: 0.5, cards: [] },
    {
        key: 'world',
        kind: 'world',
        status: 'ready',
        createdAt: 0,
        cards: [{ kind: 'headline', key: 'w1', article: { _id: 'w1', title: 'World headline', pubDate: new Date().toISOString() } as never }],
    },
];

beforeAll(initI18nEn);
afterEach(() => jest.restoreAllMocks());

it('draws each group under its heading, Mera’s note on a fact card, and the faint lines', async () => {
    await render(<NewsArea groups={groups} onRetry={jest.fn()} />);

    expect(screen.getByText('Headlines for your fact')).toBeTruthy();
    expect(screen.queryByText('Headlines for stories you follow')).toBeNull();
    expect(screen.getByText('Dutch elections')).toBeTruthy();
    expect(screen.getByText('Nothing yet. Mera keeps watching this story for you.')).toBeTruthy();
    expect(screen.getByText('Top headlines from around the world')).toBeTruthy();
    expect(screen.getByText('Top headlines from the Netherlands')).toBeTruthy();
    expect(screen.getByText("News will appear when you're back online.")).toBeTruthy();
    expect(screen.getByText('Mera is still reading. Reasons will be in your Feed.')).toBeTruthy();
    expect(screen.queryByText("More articles once you're in the app.")).toBeNull();
    expect(screen.getAllByTestId('onboarding-why')).toHaveLength(1);
    expect(screen.getByTestId('onboarding-card-w1')).toBeTruthy();
});

it('a sources group is headed by the publication name, and group headings are the 20 pt lead size', async () => {
    await render(<NewsArea groups={groups} onRetry={jest.fn()} />);
    expect(screen.queryByText('Headlines for you from your sources')).toBeNull();
    const heading = screen.getAllByText('NOS').find((n) => n.props.accessibilityRole === 'header');
    expect(heading).toBeTruthy();
    expect(StyleSheet.flatten(heading?.props.style)).toMatchObject({ fontSize: 20, lineHeight: 28, fontWeight: '600' });
});

it('a tap opens nothing and says the article can be read in the app', async () => {
    const info = jest.spyOn(toastManager, 'showInfo').mockImplementation(() => undefined);
    await render(<NewsArea groups={groups} onRetry={jest.fn()} />);
    await fireEvent.press(screen.getByTestId('onboarding-card-s1'));
    expect(info).toHaveBeenCalledWith("You can read these once you're in the app.");
});

it('a follow’s heading carries the × that removes it; headline groups have none', async () => {
    const onRemove = jest.fn();
    await render(<NewsArea groups={groups} onRetry={jest.fn()} onRemove={onRemove} />);
    await fireEvent.press(screen.getByLabelText('Stop following Dutch elections'));
    expect(onRemove).toHaveBeenCalledWith(expect.objectContaining({ key: 'follow:story-1' }));
    await fireEvent.press(screen.getByLabelText('Remove NOS'));
    expect(onRemove).toHaveBeenCalledWith(expect.objectContaining({ key: 'source:nos' }));
    expect(screen.queryByTestId('onboarding-news-remove-world')).toBeNull();
});
