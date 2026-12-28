// For you > About you (ProfileHub) on the in-memory database: "+ Add a fact", then every fact as a
// card with its unread numbers (the first five, then "Show N more"), and the empty, blocked and delete states.
import { act, fireEvent, render, screen, waitFor } from '@testing-library/react-native';
import { router } from 'expo-router';
import React from 'react';

import FactCard from '@/components/custom/facts/FactCard';
import { openAddFactSheet } from '@/components/custom/sheets/sheet-store';
import ProfileHub, { __resetProfileFoldForTests } from '@/components/custom/you/ProfileHub';
import { addFact, getFacts } from '@/lib/database/services/fact-service';
import { setPreferenceKind } from '@/lib/database/services/publication-preference-service';
import { createTopics } from '@/lib/database/services/topic-service';
import { settleDialog, useDialogQueue } from '@/lib/dialog';
import { buildFactRows } from '@/lib/stores/fact-rows-selector';
import { useForYouStore, type ForYouSuggestion } from '@/lib/stores/for-you-store';
import { useUserStore } from '@/lib/stores/user-store';
import { initI18nEn } from '@/test/helpers';

jest.mock('expo-router', () => ({
    ...jest.requireActual('expo-router/react-navigation'),
    router: { push: jest.fn(), back: jest.fn() },
    useIsFocused: () => true,
}));
jest.mock('@/components/custom/sheets/sheet-store', () => ({ openAddFactSheet: jest.fn() }));
jest.mock('@/components/custom/floating-chat/ChatSample', () => () => null);
jest.mock('@/lib/stores/fact-rows-selector', () => {
    const actual = jest.requireActual('@/lib/stores/fact-rows-selector');
    return { ...actual, buildFactRows: jest.fn(actual.buildFactRows) };
});

jest.mock('@/components/custom/facts/FactCard', () => {
    const actual = jest.requireActual('@/components/custom/facts/FactCard');
    const Card = jest.fn((props: object) => <actual.default {...props} />);
    return { __esModule: true, default: Card };
});

const cards = jest.mocked(FactCard as unknown as () => null);
const passes = jest.mocked(buildFactRows);
const ROWS = ['config-publications', 'config-changes', 'config-auto-insert', 'feed-minimap-switch'];
/** The test ids drawn, in page order. */
const drawn = () => screen.root!.queryAll((n) => typeof n.props.testID === 'string', { includeSelf: true }).map((n) => n.props.testID as string);
const header = { scrollHandler: () => undefined, headerHeight: 0, hidden: { value: 0 }, reveal: () => undefined } as never;

const story = (id: string, topicId: string, publication: string, title: string) =>
    ({
        _id: id,
        articleId: id,
        status: 'complete',
        relevance: 0.9,
        reason: 'because',
        title_en: title,
        title_original: null,
        language_code: 'en',
        country_code: null,
        publication_name: publication,
        image_url: null,
        clusters: [],
        userTopicIds: [],
        matchedTopics: [{ topicId, text: 'cycling' }],
        firstPubDate: new Date(Date.now() - 60_000).toISOString(),
        createdAt: new Date(Date.now() - 60_000).toISOString(),
    }) as unknown as ForYouSuggestion;

const press = (testID: string) => act(async () => void fireEvent.press(screen.getByTestId(testID)));
const answer = (yes: boolean) =>
    act(async () => settleDialog(useDialogQueue.getState().queue[0].id, yes));

beforeAll(initI18nEn);
afterEach(async () => {
    __resetProfileFoldForTests();
    await act(async () => useForYouStore.setState({ suggestions: [] }));
    useUserStore.setState({ userPersona: null });
});

it('opens Add a fact from the first row', async () => {
    await render(<ProfileHub header={header} active />);
    await press('profile-facts-add');
    expect(openAddFactSheet).toHaveBeenCalledTimes(1);
});

it('says what goes here while there is no fact', async () => {
    await render(<ProfileHub header={header} active />);
    await waitFor(() => screen.getByText('Nothing yet. Tell Mera about your life and it shows up here.'));
    expect(screen.getByText('Learn what goes in your profile')).toBeTruthy();
    expect(screen.getByTestId('profile-facts-sample')).toBeTruthy();
});

it('ends with the four Config rows while there is no fact', async () => {
    await render(<ProfileHub header={header} active />);
    await waitFor(() => screen.getByTestId('profile-facts-sample'));
    const ids = drawn();
    for (const id of ROWS) expect(ids.indexOf(id)).toBeGreaterThan(ids.indexOf('profile-facts-sample'));
});

it('puts the four rows under the last fact, and a switch tap redraws no card', async () => {
    const fact = await addFact('I swim before work');
    await render(<ProfileHub header={header} active />);
    await waitFor(() => screen.getByTestId(`fact-card-${fact.id}`));
    const ids = drawn();
    for (const id of ROWS) expect(ids.indexOf(id)).toBeGreaterThan(ids.indexOf(`fact-card-${fact.id}`));
    await act(async () => new Promise((r) => setTimeout(r, 100)));
    const before = cards.mock.calls.length;
    await act(async () => void fireEvent(screen.getByTestId('config-auto-insert'), 'valueChange', false));
    expect(screen.getByTestId('config-auto-insert').props.value).toBe(false);
    expect(cards.mock.calls.length).toBe(before);
    await act(async () => void fireEvent(screen.getByTestId('config-auto-insert'), 'valueChange', true));
});

it('keeps the blocked notice on top', async () => {
    useUserStore.setState({ userPersona: { blockedByLlm: true, blockedByLlmReason: 'Repeated abuse' } as never });
    await render(<ProfileHub header={header} active />);
    expect(screen.getByText(/Repeated abuse/)).toBeTruthy();
});

it('lists all 30 facts with one pass, newest first, and opens one', async () => {
    // Apart in time: the list sorts by it, and a shared millisecond falls back to the random id.
    for (let i = 0; i < 30; i++) {
        await addFact(`Fact number ${i}`);
        await new Promise((r) => setTimeout(r, 2));
    }
    await render(<ProfileHub header={header} active />);
    await waitFor(() => screen.getByText('Fact number 29'), { timeout: 10_000 });
    await press('profile-facts-more');
    // Opened: the oldest is a scroll away. Jest has no layout, so the list is told its size.
    const list = screen.getByTestId('profile-hub');
    const size = { width: 390, height: 844 };
    for (let y = 0; y <= 3000; y += 600) {
        await act(async () => {
            fireEvent(list, 'layout', { nativeEvent: { layout: { x: 0, y: 0, ...size } } });
            fireEvent(list, 'contentSizeChange', 390, 3600);
            fireEvent.scroll(list, {
                nativeEvent: { contentOffset: { x: 0, y }, contentSize: { width: 390, height: 3600 }, layoutMeasurement: size },
            });
            await new Promise((r) => setTimeout(r, 60));
        });
        if (screen.queryByText('Fact number 0')) break;
    }
    await waitFor(() => screen.getByText('Fact number 0'), { timeout: 10_000 });
    await waitFor(() => expect(passes).toHaveBeenCalled());
    expect(passes).toHaveBeenCalledTimes(1);
    const [newest] = await getFacts().then((f) => f.filter((x) => x.statement === 'Fact number 29'));
    await press(`fact-card-${newest.id}`);
    expect(router.push).toHaveBeenCalledWith(
        expect.objectContaining({ pathname: '/logged-in/app_container/feed/interest' }),
    );
    // 30 saves and real waits for the list's batches: slow beside other suites.
}, 30_000);

it('asks before the minus removes a card', async () => {
    const fact = await addFact('I sail at weekends');
    await render(<ProfileHub header={header} active />);
    await waitFor(() => screen.getByTestId(`fact-card-${fact.id}`));
    const remove = () =>
        act(async () => {
            const card = screen.getByTestId(`fact-card-${fact.id}`);
            fireEvent(card, 'accessibilityAction', { nativeEvent: { actionName: 'remove' } });
        });
    await remove();
    await answer(false);
    expect(await getFacts()).toHaveLength(1);
    await remove();
    await answer(true);
    await waitFor(() => expect(screen.queryByTestId(`fact-card-${fact.id}`)).toBeNull());
});

it('counts again when the reader comes back after hiding a publication', async () => {
    const fact = await addFact('I cycle to work');
    const [topic] = await createTopics([{ factId: fact.id, text: 'cycling', weight: 1 }]);
    await act(async () =>
        useForYouStore.setState({
            suggestions: [
                story('a', topic.id, 'Paper A', 'Mayor opens new cycle bridge'),
                story('b', topic.id, 'Paper B', 'Harbour strike halts container ships'),
            ],
        }),
    );
    const view = await render(<ProfileHub header={header} active />);
    await waitFor(() => screen.getByText(/2 unread/));
    await view.rerender(<ProfileHub header={header} active={false} />);
    await act(() => setPreferenceKind('Paper B', 'mute'));
    await view.rerender(<ProfileHub header={header} active />);
    await waitFor(() => screen.getByText(/1 unread/));
});

it('says Mera is reading only while a run reads one of its articles', async () => {
    const fact = await addFact('I row on the Amstel');
    const [topic] = await createTopics([{ factId: fact.id, text: 'rowing', weight: 1 }]);
    const waiting = { ...story('w', topic.id, 'Paper A', 'Regatta moves to the autumn'), status: 'unscored', relevance: 0 };
    await act(async () => useForYouStore.setState({ suggestions: [waiting as never] }));
    await render(<ProfileHub header={header} active />);
    await waitFor(() => screen.getByText(/1 unread/));
    expect(screen.queryByText(/Mera is reading/)).toBeNull();
    await act(async () =>
        useForYouStore.setState({ relevanceRun: { runKey: 'r1', total: new Set([waiting._id]), known: new Set(), reading: new Set([waiting._id]) } }),
    );
    expect(screen.getAllByText('Mera is reading').length).toBeGreaterThan(0);
    await act(async () => useForYouStore.setState({ relevanceRun: null }));
});

/** Adds facts oldest first, apart in time so the order is fixed. */
async function addFacts(statements: string[]) {
    for (const statement of statements) {
        await addFact(statement);
        await new Promise((r) => setTimeout(r, 2));
    }
}
const numbered = (n: number) => Array.from({ length: n }, (_, i) => `Fact number ${i}`);
const more = () => screen.queryByTestId('profile-facts-more');

it('shows all six facts, with no row for the one more', async () => {
    await addFacts(numbered(6));
    await render(<ProfileHub header={header} active />);
    await waitFor(() => screen.getByText('Fact number 0'));
    expect(more()).toBeNull();
});

it('folds after five, opens in place, and stays open until the next launch', async () => {
    await addFacts(numbered(8));
    const view = await render(<ProfileHub header={header} active />);
    await waitFor(() => screen.getByText('Fact number 3'));
    expect(screen.queryByText('Fact number 2')).toBeNull();
    expect(screen.getByText('Show 3 more')).toBeTruthy();
    const row = screen.getByTestId('profile-facts-more');
    expect(row.props.accessibilityLabel).toBe('Show 3 more');
    expect(row.props.accessibilityState).toMatchObject({ expanded: false });
    // 12 pt under the facts, 24 pt before the settings (their own 12 and this 12).
    expect(screen.getByTestId('profile-facts-fold').props.style).toEqual(expect.arrayContaining([{ marginBottom: 12 }]));
    const ids = drawn();
    expect(ids.indexOf('profile-facts-more')).toBeLessThan(ids.indexOf('config-publications'));

    await press('profile-facts-more');
    await waitFor(() => screen.getByText('Fact number 0'));
    expect(more()).toBeNull();

    await view.unmount();
    await render(<ProfileHub header={header} active />);
    await waitFor(() => screen.getByText('Fact number 0'));
    expect(more()).toBeNull();

    await screen.unmount();
    __resetProfileFoldForTests();
    await render(<ProfileHub header={header} active />);
    await waitFor(() => screen.getByTestId('profile-facts-more'));
});

it('opens when a fact just added would land in the folded part', async () => {
    // Homes stand first, so a new fact behind five of them is the sixth.
    await addFacts(['Lives in Porto', 'Lives in Faro', 'Lives in Braga', 'Lives in Lagos', 'Lives in Evora', 'I swim', 'I row']);
    await render(<ProfileHub header={header} active />);
    await waitFor(() => screen.getByTestId('profile-facts-more'));
    await act(async () => void (await addFact('I sail')));
    await waitFor(() => screen.getByText('I sail'));
    expect(more()).toBeNull();
});

it("puts a home written in the reader's own words first, never behind the fold", async () => {
    await addFacts(['I live in the Netherlands', ...numbered(7)]);
    await render(<ProfileHub header={header} active />);
    await waitFor(() => screen.getByText('Fact number 6'));
    expect(screen.getByText('I live in the Netherlands')).toBeTruthy();
});
