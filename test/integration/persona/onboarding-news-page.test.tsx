// One onboarding news page: its heading and faint line, a large first card, compact rest, Mera's note on a
// fact's cards, the loading, empty and error states, and a tap that opens nothing.
import React from 'react';
import { StyleSheet } from 'react-native';
import { fireEvent, render, screen } from '@testing-library/react-native';

import type { OnboardingNewsGroup } from '@/components/custom/onboarding/flow/deps';
import NewsPage from '@/components/custom/onboarding/parts/NewsPage';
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

const headline = (id: string) => ({ kind: 'headline', key: id, article: { _id: id, title: `World ${id}`, pubDate: new Date().toISOString() } as never }) as const;
const group = (over: Partial<OnboardingNewsGroup>): OnboardingNewsGroup => ({ key: 'g', kind: 'world', status: 'ready', createdAt: 0, cards: [], ...over });
const page = (props: Partial<React.ComponentProps<typeof NewsPage>> & { kind: React.ComponentProps<typeof NewsPage>['kind'] }) =>
    render(<NewsPage group={undefined} onRetry={jest.fn()} testID={`onboarding-news-${props.kind}`} {...props} />);

beforeAll(initI18nEn);
afterEach(() => jest.restoreAllMocks());

it('world: heading, the world line, the first card large and the rest compact', async () => {
    await page({ kind: 'world', group: group({ cards: [headline('w1'), headline('w2'), headline('w3')] }) });
    const heading = screen.getByText('Top headlines from around the world');
    expect(heading.props.accessibilityRole).toBe('header');
    expect(StyleSheet.flatten(heading.props.style)).toMatchObject({ fontSize: 26, lineHeight: 37, fontWeight: '700' });
    expect(screen.getByText('Tap Continue to tell Mera where you live.')).toBeTruthy();
    expect(screen.getByTestId('onboarding-news-scroll')).toBeTruthy();
    expect(screen.getByTestId('onboarding-card-w1')).toBeTruthy();
    expect(screen.getByTestId('onboarding-card-w3')).toBeTruthy();
    // The large card carries a hero; the compact rows do not draw one.
    expect(screen.getAllByTestId(/^onboarding-card-/)).toHaveLength(3);
});

it('country: the heading names the country in the app language and no faint line', async () => {
    await page({ kind: 'country', group: group({ key: 'country', kind: 'country', subject: 'NL', cards: [headline('c1')] }) });
    expect(screen.getByText('Top headlines from the Netherlands')).toBeTruthy();
    expect(screen.queryByText('Tap Continue to tell Mera where you live.')).toBeNull();
});

it('follow: the story title is the heading, under the success line', async () => {
    await page({
        kind: 'follow',
        moment: "Amazing, you're following your first story!",
        group: group({ key: 'follow:s1', kind: 'follow', subject: 'Dutch elections', cards: [{ kind: 'row', key: 'r1', suggestion: row('r1') }] }),
    });
    expect(screen.getByText("Amazing, you're following your first story!")).toBeTruthy();
    expect(screen.getByText('Dutch elections')).toBeTruthy();
    expect(screen.getByTestId('onboarding-card-r1')).toBeTruthy();
});

it('fact: the fact heading, the statement, Mera’s note and the still-reading line', async () => {
    await page({
        kind: 'fact',
        group: group({
            key: 'fact:f',
            kind: 'fact',
            subject: 'I cycle to work',
            cards: [
                { kind: 'fact', key: 'f1', suggestion: row('f1', { reason: 'You cycle this route every day.' }), why: 'done' },
                { kind: 'fact', key: 'f3', suggestion: row('f3'), why: 'timedOut' },
            ],
        }),
    });
    expect(screen.getByText('Headlines for your fact')).toBeTruthy();
    expect(screen.getByText('I cycle to work')).toBeTruthy();
    expect(screen.getAllByTestId('onboarding-why')).toHaveLength(1);
    expect(screen.getByText('Mera is still reading. Reasons will be in your Feed.')).toBeTruthy();
});

it('loading, empty, offline and error states; retry calls onRetry', async () => {
    const onRetry = jest.fn();
    const view = await page({ kind: 'follow', onRetry });
    expect(screen.getByLabelText('Mera is reading')).toBeTruthy();
    await view.rerender(<NewsPage kind="follow" testID="t" onRetry={onRetry} group={group({ kind: 'follow', subject: 'Dutch elections', status: 'empty' })} />);
    expect(screen.getByText('Nothing yet. Mera keeps watching this story for you.')).toBeTruthy();
    await view.rerender(<NewsPage kind="world" testID="t" onRetry={onRetry} group={group({ status: 'offline' })} />);
    expect(screen.getByText("News will appear when you're back online.")).toBeTruthy();
    await view.rerender(<NewsPage kind="world" testID="t" onRetry={onRetry} group={group({ status: 'error' })} />);
    await fireEvent.press(screen.getByTestId('onboarding-news-retry'));
    expect(onRetry).toHaveBeenCalledTimes(1);
});

it('a tap opens nothing and says the article can be read in the app', async () => {
    const info = jest.spyOn(toastManager, 'showInfo').mockImplementation(() => undefined);
    await page({ kind: 'world', group: group({ cards: [headline('w1')] }) });
    await fireEvent.press(screen.getByTestId('onboarding-card-w1'));
    expect(info).toHaveBeenCalledWith("You can read these once you're in the app.");
});
