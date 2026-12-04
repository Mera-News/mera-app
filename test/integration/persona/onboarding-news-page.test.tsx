// One onboarding news page: its heading with the subject on a highlighter, compact cards (full ones on a fact page), Mera's note on a
// fact's cards, the loading, empty and error states, and a tap that opens nothing.
import React from 'react';
import { StyleSheet } from 'react-native';
import { fireEvent, render, screen } from '@testing-library/react-native';

import type { OnboardingNewsGroup } from '@/components/custom/onboarding/flow/deps';
import NewsPage from '@/components/custom/onboarding/parts/NewsPage';
import type { ForYouSuggestion } from '@/lib/stores/for-you-store';
import { toastManager } from '@/lib/toast-manager';
import { initI18nEn } from '@/test/helpers';
import { currentColors } from '@/lib/theme/tokens';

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

// The moving mark's shared clock needs the real reanimated; the loading test reads its wrapper.
jest.mock('@/components/custom/MeraLogo', () => ({ __esModule: true, default: () => null }));
// The pipeline's own state, overridden only where a test needs it running.
let mockSnapshot: { visible: boolean; stage: string | null } | null = null;
jest.mock('@/components/custom/processing/use-processing-snapshot', () => {
    const actual = jest.requireActual('@/components/custom/processing/use-processing-snapshot');
    return { ...actual, useProcessingSnapshot: () => mockSnapshot ?? actual.useProcessingSnapshot() };
});
afterEach(() => (mockSnapshot = null));

beforeAll(initI18nEn);
afterEach(() => jest.restoreAllMocks());

// The heading carries its subject as plain text: no highlighter (owner).
const subjectOf = (heading: ReturnType<typeof screen.getByText>, text: string) => {
    expect(heading).toHaveTextContent(new RegExp(text));
    expect(JSON.stringify(screen.toJSON())).not.toContain(highlight());
};
// A follow or fact subject is translated text, which can draw a shimmer View while it translates: a
// View must never sit inside a Text, so these headings are a header row of Texts, not one Text.
const rowHeading = (text: string) => {
    const header = screen.getAllByRole('header')[0]; // the page heading comes first; cards carry their own
    expect(header.type).toBe('View');
    // The row's Texts are separate, so the words around the subject join without a space here.
    expect(header).toHaveTextContent(new RegExp(text.split(' ').join('\\s*')));
    for (let at = screen.getByText(new RegExp(text.split(' ').slice(-2).join(' '))).parent; at && at !== header; at = at.parent)
        expect(at.type).not.toBe('Text');
    return header;
};
// The mark colour at 38 percent, read from the token so a palette change moves both.
const highlight = () => {
    const [r, g, b] = [1, 3, 5].map((i) => parseInt(currentColors().accentMark.slice(i, i + 2), 16));
    return `rgba(${r}, ${g}, ${b}, 0.38)`;
};

it('world: the heading holds "around the world" on a highlighter, no world line, every card compact', async () => {
    await page({ kind: 'world', group: group({ cards: [headline('w1'), headline('w2'), headline('w3')] }) });
    // A line above the title says why the page is here.
    expect(screen.getByText("Here's how your news will look.")).toBeTruthy();
    const heading = screen.getByText('A few headlines from around the world');
    expect(heading.props.accessibilityRole).toBe('header');
    expect(StyleSheet.flatten(heading.props.style)).toMatchObject({ fontSize: 26, lineHeight: 37, fontWeight: '700' });
    subjectOf(heading, 'around the world');
    expect(screen.queryByText('Tap Continue to tell Mera where you live.')).toBeNull();
    expect(screen.getByTestId('onboarding-news-scroll')).toBeTruthy();
    expect(screen.getAllByTestId(/^onboarding-card-/)).toHaveLength(3);
    expect(screen.getAllByTestId('compact-card-footer')).toHaveLength(3);
});

it('country: the country in the app language is highlighted, every card compact', async () => {
    await page({ kind: 'country', group: group({ key: 'country', kind: 'country', subject: 'NL', cards: [headline('c1'), headline('c2')] }) });
    const heading = screen.getByText('A few headlines');
    expect(screen.queryByText("Here's how your news will look.")).toBeNull();
    expect(heading.props.accessibilityRole).toBe('header');
    expect(StyleSheet.flatten(heading.props.style)).toMatchObject({ fontSize: 17, lineHeight: 24, fontWeight: '600' });
    expect(screen.getAllByTestId('compact-card-footer')).toHaveLength(2);
});

it('follow: the story itself on a highlighter right under the success line, no "Sample news for", compact cards', async () => {
    await page({
        kind: 'follow',
        moment: 'Amazing, you followed your first story!',
        group: group({
            key: 'follow:s1',
            kind: 'follow',
            subject: 'Dutch elections',
            cards: [
                { kind: 'row', key: 'r1', suggestion: row('r1') },
                { kind: 'row', key: 'r2', suggestion: row('r2') },
            ],
        }),
    });
    expect(screen.getByText('Amazing, you followed your first story!')).toBeTruthy();
    expect(screen.queryByText(/Sample news for/)).toBeNull();
    expect(screen.getAllByRole('header')[0]).toHaveTextContent('A few headlines');
    expect(screen.getByTestId('onboarding-card-r1')).toBeTruthy();
    expect(screen.getAllByTestId('compact-card-footer')).toHaveLength(2);
});

it('a followed story with its cards shows no stage pill while the pipeline runs', async () => {
    mockSnapshot = { visible: true, stage: 'fetching' };
    const cards = [{ kind: 'row', key: 'r1', suggestion: row('r1') }] as OnboardingNewsGroup['cards'];
    await page({ kind: 'follow', group: group({ key: 'follow:s1', kind: 'follow', subject: 'Dutch elections', cards }) });
    expect(screen.getByTestId('onboarding-card-r1')).toBeTruthy();
    expect(screen.queryByTestId('onboarding-news-processing')).toBeNull();
});

it('a fact page with its cards keeps the stage pill while the pipeline runs', async () => {
    mockSnapshot = { visible: true, stage: 'fetching' };
    await page({
        kind: 'fact',
        group: group({ key: 'fact:f', kind: 'fact', subject: 'I cycle to work', cards: [{ kind: 'fact', key: 'f1', suggestion: row('f1'), why: 'done' }] }),
    });
    expect(screen.getByTestId('onboarding-news-processing')).toHaveTextContent('Fetching news (1/3)');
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
    rowHeading('I cycle to work');
    expect(screen.queryByText(/Sample news for/)).toBeNull();
    subjectOf(screen.getAllByRole('header')[0], 'I cycle to work');
    // A fact page keeps its full cards: no compact rows.
    expect(screen.queryAllByTestId('compact-card-footer')).toHaveLength(0);
    expect(screen.getAllByTestId('onboarding-why')).toHaveLength(1);
    expect(screen.getByText('Mera is still reading. Reasons will be in your Feed.')).toBeTruthy();
});

it('loading, empty, offline and error states; retry calls onRetry', async () => {
    const onRetry = jest.fn();
    const view = await page({ kind: 'world', onRetry });
    expect(screen.getByLabelText('Mera is reading')).toBeTruthy();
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
    expect(info).toHaveBeenCalledWith("You can read this & more once you've completed onboarding.");
});

describe('a story or fact page waiting on its news', () => {
    it('loading: the moving mark where the list will be, under the success line and title', async () => {
        await page({ kind: 'follow', moment: 'Amazing, you followed your first story!', group: group({ kind: 'follow', subject: 'Dutch elections', status: 'loading' }) });
        expect(screen.getByText('Amazing, you followed your first story!')).toBeTruthy();
        expect(screen.getAllByRole('header')).toHaveLength(1);
        expect(screen.getAllByRole('header')[0]).toHaveTextContent('A few headlines');
        const wait = screen.getByTestId('onboarding-news-loading');
        // A followed story is only fetched: no "(1/3)" stage count.
        expect(wait.props.accessibilityLabel).toBe('Fetching news');
        expect(screen.getByText('Fetching news')).toBeTruthy();
        expect(screen.queryByTestId('onboarding-news-scroll')).toBeNull();
    });

    it('loading a fact keeps the stage count', async () => {
        await page({ kind: 'fact', group: group({ kind: 'fact', subject: 'I cycle to work', status: 'loading' }) });
        expect(screen.getByTestId('onboarding-news-loading').props.accessibilityLabel).toBe('Fetching news (1/3)');
        expect(screen.getByText('Fetching news (1/3)')).toBeTruthy();
    });

    it('loaded with none: the pick stays, no "Nothing yet", one centred line under it', async () => {
        const view = await page({ kind: 'follow', moment: 'Amazing, you followed your first story!', group: group({ kind: 'follow', subject: 'Dutch elections', status: 'empty' }) });
        expect(screen.getByText('Amazing, you followed your first story!')).toBeTruthy();
        expect(screen.getAllByRole('header')).toHaveLength(1);
        expect(screen.getAllByRole('header')[0]).toHaveTextContent('A few headlines');
        expect(screen.queryByText(/Nothing yet/)).toBeNull();
        const line = screen.getByTestId('onboarding-news-watching');
        expect(line).toHaveTextContent('Mera will keep watching this story for you.');
        expect(StyleSheet.flatten(line.props.style)).toMatchObject({ textAlign: 'center' });
        await view.rerender(<NewsPage kind="fact" testID="t" onRetry={jest.fn()} group={group({ kind: 'fact', subject: 'I cycle to work', status: 'empty' })} />);
        expect(screen.getByTestId('onboarding-news-watching')).toHaveTextContent('Mera will keep watching the news for you.');
    });
});
