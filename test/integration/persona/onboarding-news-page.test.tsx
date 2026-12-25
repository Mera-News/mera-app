// One onboarding news page (follow and fact; World and country show the World tab's list): its heading, a
// follow's compact cards, a fact's Feed fact screen as a preview, the waiting states, and a tap that opens nothing.
import React from 'react';
import { StyleSheet } from 'react-native';
import { act, fireEvent, render, screen } from '@testing-library/react-native';

import type { OnboardingNewsGroup } from '@/components/custom/onboarding/flow/deps';
import NewsPage from '@/components/custom/onboarding/parts/NewsPage';
import type { ForYouSuggestion } from '@/lib/stores/for-you-store';
import { useForYouStore } from '@/lib/stores/for-you-store';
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

const group = (over: Partial<OnboardingNewsGroup>): OnboardingNewsGroup => ({ key: 'g', kind: 'follow', status: 'ready', createdAt: 0, cards: [], ...over });
const page = (props: Partial<React.ComponentProps<typeof NewsPage>> & { kind: React.ComponentProps<typeof NewsPage>['kind'] }) =>
    render(<NewsPage group={undefined} testID={`onboarding-news-${props.kind}`} {...props} />);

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
    type Node = { props: { style?: unknown }; children?: (Node | string)[] };
    const walk = (n: Node | string): Node[] => (typeof n === 'string' ? [] : [n, ...(n.children ?? []).flatMap(walk)]);
    for (const node of walk(heading as unknown as Node))
        expect(JSON.stringify(StyleSheet.flatten(node.props.style as never) ?? {})).not.toContain(highlight());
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

it('follow in setup: the title is the one header, no "A few headlines", compact cards, more after onboarding', async () => {
    await page({
        kind: 'follow',
        title: 'Alpha story',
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
    expect(screen.getAllByRole('header')[0]).toHaveTextContent('Alpha story');
    expect(screen.queryByText('A few headlines')).toBeNull();
    expect(screen.getByTestId('onboarding-news-more')).toHaveTextContent('More news for you after onboarding.');
    expect(screen.getByTestId('onboarding-card-r1')).toBeTruthy();
    expect(screen.getAllByTestId('compact-card-footer')).toHaveLength(2);
});

it('follow in a sheet keeps "A few headlines" and the Feed line', async () => {
    const cards = [{ kind: 'row', key: 'r1', suggestion: row('r1') }] as OnboardingNewsGroup['cards'];
    await page({ kind: 'follow', embedded: true, group: group({ kind: 'follow', cards }) });
    expect(screen.getByRole('header')).toHaveTextContent('A few headlines');
    expect(screen.getByTestId('onboarding-news-more')).toHaveTextContent('More news for you in your Feed.');
});

it('a followed story with its cards shows no stage pill while the pipeline runs', async () => {
    mockSnapshot = { visible: true, stage: 'fetching' };
    const cards = [{ kind: 'row', key: 'r1', suggestion: row('r1') }] as OnboardingNewsGroup['cards'];
    await page({ kind: 'follow', group: group({ key: 'follow:s1', kind: 'follow', subject: 'Dutch elections', cards }) });
    expect(screen.getByTestId('onboarding-card-r1')).toBeTruthy();
    expect(screen.queryByTestId('onboarding-news-processing')).toBeNull();
});

// A fact page shows the fact screen the reader opens from the Feed, as a preview: its cards come from the
// For You store, grouped by the Feed's own selector, under the fact's section (snapshots faked at the hook).
const NOW = Date.now();
const factRow = (id: string, extra: Partial<ForYouSuggestion> = {}) =>
    row(id, {
        status: 'complete',
        reason: 'You cycle this route every day.',
        clusters: [],
        userTopicIds: [],
        matchedTopics: [{ topicId: 't1', text: 'cycling' }],
        factIds: ['f1'],
        firstPubDate: new Date(NOW - 3_600_000).toISOString(),
        createdAt: new Date(NOW - 3_600_000).toISOString(),
        ...extra,
    });
jest.mock('@/components/custom/for-you/use-section-snapshots', () => ({
    useSectionSnapshots: () => ({
        topics: new Map([['t1', { factId: 'f1', weight: 0.8, highPriority: false, status: 'active' }]]),
        facts: new Map([['f1', { weight: 1, createdAtMs: 100, statement: 'I cycle to work' }]]),
        locations: new Map(),
        factStatements: new Map([['f1', 'I cycle to work']]),
        hasTopics: true,
    }),
}));
const factGroup = (over: Partial<OnboardingNewsGroup> = {}) =>
    group({ key: 'fact:f1', kind: 'fact', factId: 'f1', subject: 'I cycle to work', ...over });
const setRows = (rows: ForYouSuggestion[]) => useForYouStore.setState({ suggestions: rows });
afterEach(() => setRows([]));

it('fact: two copies of one story sharing a cluster id but not a story key show as one card', async () => {
    // The ship story: two outlets, two titles, one server cluster, no story key.
    const ship = { clusters: [{ clusterId: 'c-ship', stableClusterId: null, confidence: 0.9 }] } as unknown as Partial<ForYouSuggestion>;
    setRows([
        factRow('ship-a', { ...ship, title_en: 'Container ship runs aground in the Westerschelde' }),
        factRow('ship-b', { ...ship, title_en: 'Antwerp port traffic halted after vessel grounding' }),
    ]);
    await page({ kind: 'fact', group: factGroup() });
    const shown = ['ship-a', 'ship-b'].filter((id) => screen.queryByTestId(`card-${id}`));
    expect(shown).toHaveLength(1);
});

it('fact: the heading, the full Feed card with Mera\'s note, no action row, and a tap that only says read later', async () => {
    const info = jest.spyOn(toastManager, 'showInfo').mockImplementation(() => undefined);
    setRows([factRow('f1a')]);
    await page({ kind: 'fact', group: factGroup() });
    rowHeading('I cycle to work');
    expect(screen.queryAllByTestId('compact-card-footer')).toHaveLength(0);
    expect(screen.getByTestId('card-reason')).toHaveTextContent(/You cycle this route every day/);
    for (const action of ['card-action-dislike', 'card-action-save', 'card-action-share', 'card-action-more'])
        expect(screen.queryByTestId(action)).toBeNull();
    // The fact screen's own header and Next footer belong to the Feed: the question is the header here.
    expect(screen.queryByTestId('fact-feed-header')).toBeNull();
    const card = screen.getByTestId('card-f1a');
    const at = { nativeEvent: { pageX: 10, pageY: 10 } };
    await fireEvent(card, 'pressIn', at);
    await fireEvent(card, 'pressOut', at);
    await fireEvent.press(card);
    expect(info).toHaveBeenCalledWith("You can read this & more once you've completed onboarding.");
    expect(screen.getByTestId('onboarding-news-more')).toBeTruthy();
});

it('a fact page shows a scored story before its note, with no stage pill while the pipeline runs', async () => {
    mockSnapshot = { visible: true, stage: 'summarising' };
    setRows([factRow('f1a', { status: 'reason_pending', reason: '' })]);
    await page({ kind: 'fact', group: factGroup() });
    expect(screen.getByTestId('card-f1a')).toBeTruthy();
    expect(screen.queryByTestId('onboarding-news-loading')).toBeNull();
    expect(screen.queryByTestId('onboarding-news-processing')).toBeNull();
});

it('a fact page lists a row Mera has not read yet with the not-read line, with no loader and no pill', async () => {
    mockSnapshot = { visible: true, stage: 'analysing' };
    setRows([factRow('f1a', { status: 'unscored', relevance: 0, reason: '' })]);
    await page({ kind: 'fact', group: factGroup() });
    expect(screen.getByTestId('card-f1a')).toBeTruthy();
    expect(screen.getByTestId('card-not-read')).toBeTruthy();
    expect(screen.queryByTestId('onboarding-news-loading')).toBeNull();
    expect(screen.queryByTestId('onboarding-news-processing')).toBeNull();
});

// Continue rides on this: the loader shows only while the list has no row at all.
it('a fact page reports shown only once its preview has a card or the keep-watching line, never over the loader', async () => {
    const shown = jest.fn();
    mockSnapshot = { visible: true, stage: 'analysing' };
    setRows([]);
    await page({ kind: 'fact', group: factGroup(), onShownChange: shown });
    expect(screen.getByTestId('onboarding-news-loading')).toBeTruthy();
    expect(shown).not.toHaveBeenCalledWith(true);
    await act(async () => setRows([factRow('f1a', { status: 'unscored', relevance: 0, reason: '' })]));
    await screen.findByTestId('card-f1a');
    expect(shown).toHaveBeenLastCalledWith(true);
});

it('a fact page whose rows Mera read and left out, with nothing reading, says Mera keeps watching', async () => {
    mockSnapshot = { visible: false, stage: null };
    setRows([factRow('f1a', { relevance: 0.1, reason: '' })]);
    await page({ kind: 'fact', group: factGroup() });
    expect(screen.queryByTestId('card-f1a')).toBeNull();
    expect(screen.queryByTestId('onboarding-news-loading')).toBeNull();
    expect(screen.getByTestId('onboarding-news-watching')).toHaveTextContent('Mera will keep watching the news for you.');
});

it('a tap opens nothing and says the article can be read in the app', async () => {
    const info = jest.spyOn(toastManager, 'showInfo').mockImplementation(() => undefined);
    await page({ kind: 'follow', group: group({ kind: 'follow', subject: 'Dutch elections', cards: [{ kind: 'row', key: 'r1', suggestion: row('r1') }] }) });
    await fireEvent.press(screen.getByTestId('onboarding-card-r1'));
    expect(info).toHaveBeenCalledWith("You can read this & more once you've completed onboarding.");
});

describe('a story or fact page waiting on its news', () => {
    it('loading: the run where the list will be, under the title', async () => {
        await page({ kind: 'follow', title: 'Alpha story', group: group({ kind: 'follow', status: 'loading' }) });
        expect(screen.getByRole('header')).toHaveTextContent('Alpha story');
        const wait = screen.getByTestId('onboarding-news-loading');
        // A followed story is only fetched: no "(1/3)" stage count.
        expect(wait.props.accessibilityLabel).toBe('Fetching news');
        expect(screen.getByText('Fetching news')).toBeTruthy();
        expect(screen.queryByTestId('onboarding-news-scroll')).toBeNull();
    });

    it('loading a fact shows the moving mark alone, with no stage text', async () => {
        mockSnapshot = { visible: true, stage: 'summarising' };
        await page({ kind: 'fact', group: factGroup({ status: 'loading' }) });
        subjectOf(screen.getAllByRole('header')[0], 'I cycle to work');
        expect(screen.getByTestId('onboarding-news-loading').props.accessibilityLabel).toBe('Fetching news');
        expect(screen.queryByText(/Fetching news|Writing|Scoring|\(\d\/3\)/)).toBeNull();
    });

    it('loaded with none in a sheet: no heading, no "Nothing yet", one centred line under it', async () => {
        const view = await page({ kind: 'follow', embedded: true, group: group({ kind: 'follow', status: 'empty' }) });
        // No "A few headlines" over an empty line (a heading over nothing).
        expect(screen.queryByRole('header')).toBeNull();
        expect(screen.queryByText('A few headlines')).toBeNull();
        expect(screen.queryByText(/Nothing yet/)).toBeNull();
        const line = screen.getByTestId('onboarding-news-watching');
        expect(line).toHaveTextContent('Mera will keep watching this story for you.');
        expect(StyleSheet.flatten(line.props.style)).toMatchObject({ textAlign: 'center' });
        await view.rerender(<NewsPage kind="fact" testID="t" group={factGroup({ status: 'empty' })} />);
        expect(screen.getByTestId('onboarding-news-watching')).toHaveTextContent('Mera will keep watching the news for you.');
    });
});
