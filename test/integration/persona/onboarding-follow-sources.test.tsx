// The Follow a story sheet's ask step at its seam: the model calls and the story writers are faked at the
// screen's seam (flow/deps), so this covers what the step decides (rows, pick, Back).
import React from 'react';
import { StyleSheet } from 'react-native';
import { act, fireEvent, render, screen, waitFor } from '@testing-library/react-native';

import { createBackRegistry, OnboardingBackContext } from '@/components/custom/onboarding/flow/back';
import { ContinueContext, type ContinueAction } from '@/components/custom/onboarding/flow/continue';
import { lookupFollowCache, storeFollowCache } from '@/components/custom/onboarding/flow/follow-cache';
import FollowStep from '@/components/custom/onboarding/steps/FollowStep';
import type { HotTopics } from '@/components/custom/onboarding/flow/hot-topics';
import { followOnboardingStory } from '@/lib/onboarding-data/answers';
import { toastManager } from '@/lib/toast-manager';
import { resetFollowPool } from '@/lib/onboarding-ai/follow-pool';
import { initI18nEn, mockGql, server } from '@/test/helpers';

// What the sheet shows after a pick has its own suite (sheets-follow).
jest.mock('@/components/custom/sheets/SheetFollowed', () => () => null);
jest.mock('@/components/custom/sheets/SheetAlreadyFollowing', () => () => null);
jest.mock('@/components/custom/MeraLogo', () => ({ __esModule: true, default: () => null }));
jest.mock('react-native/Libraries/Modal/Modal', () => {
    const { View } = jest.requireActual('react-native');
    return { __esModule: true, default: ({ visible, children }: { visible: boolean; children: unknown }) => (visible ? <View>{children}</View> : null) };
});

// The story writers are the real ones (the stored follows are read back), observed here.
const mockFollow = jest.fn();
const mockUnfollow = jest.fn();
const mockState = { completions: null as unknown, loading: false };
type Run = (input: unknown, opts: unknown) => Promise<unknown>;
/** What the step asks Mera through, and her answer to it. */
const mockAsk = { run: null as Run | null, answer: null as unknown };
jest.mock('@/components/custom/onboarding/flow/deps', () => {
    const actual = jest.requireActual('@/components/custom/onboarding/flow/deps');
    return {
        ...actual,
        followOnboardingStory: (s: { label: string; searchText: string }) => mockFollow(s) ?? actual.followOnboardingStory(s),
        unfollowOnboardingStory: (search: string) => {
            mockUnfollow(search);
            return actual.unfollowOnboardingStory(search);
        },
        completeFollow: async () => mockAsk.answer,
        useOnboardingSuggest: (run: Run, input: unknown) => {
            mockAsk.run = run;
            return input
                ? { data: mockState.completions, loading: mockState.loading, skipped: false }
                : { data: null, loading: false, skipped: true };
        },
    };
});

const COUNTS = { country: 'NL', follows: 0, facts: 0, sources: 0 };

let action: ContinueAction | null = null;
const registry = createBackRegistry();
const onDone = jest.fn();
type FollowExtra = { hotTopics?: HotTopics };
const mockKeyboard = { height: 0 };
jest.mock('@/components/custom/onboarding/flow/use-keyboard-up', () => ({ useKeyboardHeight: () => mockKeyboard.height }));
const followTree = (extra: FollowExtra = {}) => (
    <ContinueContext.Provider value={{ set: (a) => void (action = a) }}>
        <OnboardingBackContext.Provider value={registry}>
            <FollowStep counts={COUNTS} onDone={onDone} hotTopics={extra.hotTopics} />
        </OnboardingBackContext.Provider>
    </ContinueContext.Provider>
);
const openFollow = (extra: FollowExtra = {}) => render(followTree(extra));
const same = (...labels: string[]) => labels.map((label) => ({ label, search: label }));
const HOT: HotTopics = { rows: [...same('Dutch cabinet crisis'), { label: 'NS-staking', search: 'NS rail strike' }, ...same('Ajax title race')], loading: false };
const hotLabels = () => screen.queryAllByTestId(/^onboarding-follow-hot-\d+$/).map((n) => n.props.accessibilityLabel);
const pickLabels = () => screen.getAllByTestId(/^onboarding-follow-pick-(own|\d+)$/).map((n) => [n.props.testID, n.props.accessibilityLabel]);
const field = () => screen.getByTestId('onboarding-follow-field-input');
const pressContinue = () => act(async () => action!.onPress());

jest.setTimeout(30000);
beforeAll(initI18nEn);
beforeEach(() => {
    action = null;
    mockFollow.mockClear();
    mockUnfollow.mockClear();
    mockState.completions = null;
    mockState.loading = false;
    mockKeyboard.height = 0;
    onDone.mockClear();
});

describe('follow ask page', () => {
    it('with the blank empty today\'s hot stories sit under it as rows and there is no Continue; typing replaces them', async () => {
        await openFollow({ hotTopics: HOT });
        expect(hotLabels()).toEqual(['Dutch cabinet crisis, Suggested by Mera', 'NS-staking, Suggested by Mera', 'Ajax title race, Suggested by Mera']);
        expect(screen.queryByTestId('chat-sample')).toBeNull();
        // Not a greyed Continue: none at all.
        expect(action).toBeNull();
        await fireEvent.changeText(field(), 'Formula 1');
        expect(screen.queryByTestId('onboarding-follow-hot')).toBeNull();
    });

    it('a skeleton holds the hot rows while Mera is asked, and tells screen readers', async () => {
        await openFollow({ hotTopics: { rows: null, loading: true } });
        const skeleton = screen.getByTestId('onboarding-follow-hot-loading');
        expect(skeleton.props.accessible).toBe(true);
        expect(skeleton.props.accessibilityLabel).toBeTruthy();
        expect(hotLabels()).toEqual([]);
    });

    it('a hot row tap follows that story, and Continue closes', async () => {
        await openFollow({ hotTopics: HOT });
        await fireEvent.press(screen.getByTestId('onboarding-follow-hot-1'));
        // Followed by its English name, the one Mera's news was searched with.
        await waitFor(() => expect(mockFollow).toHaveBeenCalledWith({ label: 'NS-staking', searchText: 'NS rail strike' }));
        await waitFor(() => expect(action).toMatchObject({ enabled: true }));
        await pressContinue();
        expect(onDone).toHaveBeenCalled();
    });

    it("a name from the phone's headlines is followed by a search without its year, as Mera's own rows are", async () => {
        resetFollowPool();
        server.use(mockGql('GetHeadlineTitles', { worldHeadlines: { headlines: [{ article: { title: 'Vienna hosts Eurovision 2027 final', title_en_internal_only: 'Vienna hosts Eurovision 2027 final', original_language_code: 'en' } }] } }));
        await openFollow();
        await fireEvent.changeText(field(), 'eurovis');
        await waitFor(() => expect(pickLabels()).toContainEqual(['onboarding-follow-pick-0', 'Eurovision 2027, Suggested by Mera']));
        await fireEvent.press(screen.getByTestId('onboarding-follow-pick-0'));
        await waitFor(() => expect(mockFollow).toHaveBeenCalledWith({ label: 'Eurovision 2027', searchText: 'Eurovision' }));
        resetFollowPool();
    });

    it('offers no hot story the reader already follows (case and spacing ignored)', async () => {
        await followOnboardingStory({ label: 'NS rail strike', searchText: 'NS rail strike' });
        mockFollow.mockClear();
        await openFollow({ hotTopics: { rows: same('Dutch cabinet crisis', 'ns  Rail strike', 'Ajax title race'), loading: false } });
        expect(hotLabels()).toEqual(['Dutch cabinet crisis, Suggested by Mera', 'Ajax title race, Suggested by Mera']);
    });

    it("offers no story already followed by its search, whatever its name in the reader's language", async () => {
        await followOnboardingStory({ label: 'NS-staking van december', searchText: 'NS rail strike' });
        mockFollow.mockClear();
        await openFollow({ hotTopics: HOT });
        expect(hotLabels()).toEqual(['Dutch cabinet crisis, Suggested by Mera', 'Ajax title race, Suggested by Mera']);
    });

    it('the empty blank shows no big hint; its words are still its spoken name', async () => {
        await openFollow();
        expect(field().props.placeholder).toBeUndefined();
        expect(field().props.accessibilityLabel).toContain('A story to follow');
    });

    it('the matches sit under the blank, no overlay: the reader\'s words first, then Mera\'s rows shortest first', async () => {
        mockState.completions = [
            { label: 'Formula 1', search: 'Formula 1', own: true },
            { label: 'Formula 1 racing', search: 'Formula 1 racing' },
            { label: 'Max Verstappen', search: 'Max Verstappen' },
        ];
        await openFollow();
        await fireEvent.changeText(field(), 'Formula 1');
        expect(await screen.findByText('Pick the one you mean.')).toBeTruthy();
        // The reader's own words lead, as typed, not "(as I wrote it)".
        expect(pickLabels()).toEqual([
            ['onboarding-follow-pick-own', 'Formula 1'],
            ['onboarding-follow-pick-0', 'Max Verstappen, Suggested by Mera'],
            ['onboarding-follow-pick-1', 'Formula 1 racing, Suggested by Mera'],
        ]);
        expect(screen.queryByText(/as I wrote it/)).toBeNull();
        expect(StyleSheet.flatten(screen.getByTestId('onboarding-follow-pick').props.style)?.position).toBeUndefined();
    });

    it('stories with a headline behind them stand over the ones Mera knows itself, however long their names', async () => {
        mockState.completions = [
            { label: 'Democrats demand Epstein files', search: 'Democrats Epstein files' },
            { label: 'Epstein estate', search: 'Epstein estate', known: true },
        ];
        await openFollow();
        await fireEvent.changeText(field(), 'epstein');
        await screen.findByTestId('onboarding-follow-pick-1');
        expect(pickLabels().map(([, label]) => label)).toEqual(['epstein', 'Democrats demand Epstein files, Suggested by Mera', 'Epstein estate, Suggested by Mera']);
    });

    it('typing on reuses the last answer only while three of its rows still fit, and the same words get all of it', () => {
        const rows = same('Wexford bridge', 'Wexford harbour', 'Wexford hospital', 'County Wexford floods');
        const none = new Set<string>();
        storeFollowCache('IE|en', 'wexf', rows);
        expect(lookupFollowCache('IE|en', 'wexf', none)).toEqual({ rows, enough: true });
        expect(lookupFollowCache('IE|en', 'wexford', none)).toEqual({ rows, enough: true });
        expect(lookupFollowCache('IE|en', 'wexford h', none)).toEqual({ rows: rows.slice(1, 3), enough: false });
        // Another country's or language's answer, and a story followed since, are none.
        expect(lookupFollowCache('NL|en', 'wexf', none)).toEqual({ rows: [], enough: false });
        expect(lookupFollowCache('IE|ga', 'wexf', none)).toEqual({ rows: [], enough: false });
        expect(lookupFollowCache('IE|en', 'wexford', new Set(['wexford bridge']))).toEqual({ rows: rows.slice(1), enough: true });
        // A short answer is shown again, and Mera is asked again.
        storeFollowCache('IE|en', 'sligo', same('Sligo port plan'));
        expect(lookupFollowCache('IE|en', 'sligo', none)).toEqual({ rows: same('Sligo port plan'), enough: false });
    });

    it('a row fits by any of its words, in its label or its search, and in a script without spaces', () => {
        const none = new Set<string>();
        const fits = (typed: string) => lookupFollowCache('JP|ja', typed, none).rows.map((r) => r.label);
        storeFollowCache('JP|ja', '関', [{ label: '米国の関税', search: 'US tariffs' }]);
        storeFollowCache('JP|ja', 'oek', [{ label: "Vrede in Oekraïne", search: 'Ukraine peace talks' }, { label: 'Het zoekplaatje', search: 'Oekaki' }]);
        expect(fits('関税')).toEqual(['米国の関税']);
        expect(fits('oekrai')).toEqual(['Vrede in Oekraïne']);
        expect(fits('oekaki')).toEqual(['Het zoekplaatje']);
        expect(fits('oek plaatje')).toEqual([]);
    });

    it('typing on from "epst" to "epstein files" never blanks the rows that still fit', async () => {
        const rows = ['Jeffrey Epstein files release', 'Epstein estate lawsuits', 'Jeffrey Epstein victims'];
        storeFollowCache('NL|en', 'epst', same(...rows));
        mockState.loading = true;
        await openFollow();
        const shown = () => pickLabels().slice(1).map(([, label]) => label.replace(', Suggested by Mera', '')).sort();
        for (const typed of ['epst', 'epste', 'epstein', 'epstein ']) {
            await fireEvent.changeText(field(), typed);
            expect(shown()).toEqual([...rows].sort());
            expect(screen.queryByTestId('onboarding-follow-pick-loading')).toBeNull();
        }
        for (const typed of ['epstein f', 'epstein files']) {
            await fireEvent.changeText(field(), typed);
            expect(shown()).toEqual(['Jeffrey Epstein files release']);
            expect(screen.getByTestId('onboarding-follow-pick-loading')).toBeTruthy();
        }
    });

    it("the reader's own row keeps its place when Mera finds nothing: the line over it goes, its space does not", async () => {
        const line = (hidden: boolean) => screen.queryByText('Pick the one you mean.', { includeHiddenElements: hidden });
        mockState.loading = true;
        const view = await openFollow();
        await fireEvent.changeText(field(), 'qzxv');
        expect(line(false)).toBeTruthy();
        const height = (n: ReturnType<typeof line>) => StyleSheet.flatten(n?.props.style)?.lineHeight;
        const before = height(line(false));
        mockState.loading = false;
        await view.rerender(followTree());
        expect(line(false)).toBeNull();
        expect(height(line(true))).toBe(before);
        expect(StyleSheet.flatten(line(true)?.props.style).opacity).toBe(0);
    });

    it('a name of two lines has the same space over and under it as a name of one', async () => {
        await openFollow({ hotTopics: HOT });
        const style = StyleSheet.flatten(screen.getByTestId('onboarding-follow-hot-0').props.style);
        // One line (24) with its hairline (1) still makes a row of 52.
        expect(style).toMatchObject({ minHeight: 52, paddingVertical: 13 });
    });

    it('one or two rows that still fit stay while Mera is asked again, in place, and when she has no answer', async () => {
        storeFollowCache('NL|en', 'kerr', same('Kerry airport', 'Kerry greenway plan', 'Kerr sworn in'));
        mockState.loading = true;
        const view = await openFollow();
        await fireEvent.changeText(field(), 'kerry');
        const kept = ['kerry', 'Kerry airport, Suggested by Mera', 'Kerry greenway plan, Suggested by Mera'];
        const labels = () => pickLabels().map(([, label]) => label);
        expect(labels()).toEqual(kept);
        mockState.loading = false;
        await view.rerender(followTree());
        expect(labels()).toEqual(kept);
        mockState.completions = [...same('Kerry GAA'), { label: 'kerry  Airport', search: 'Kerry airport' }];
        await view.rerender(followTree());
        expect(labels()).toEqual([...kept, 'Kerry GAA, Suggested by Mera']);
    });

    it('a kept row is still there after a letter is typed and deleted again', async () => {
        storeFollowCache('NL|en', 'clar', same('Clare ferry plan', 'Clarinet strike', 'Clark trial'));
        mockState.completions = mockAsk.answer = same('Clare hospital', 'Clare wind farms');
        await openFollow();
        await fireEvent.changeText(field(), 'clare');
        const labels = () => pickLabels().map(([, label]) => label.replace(', Suggested by Mera', '')).sort();
        const all = ['Clare ferry plan', 'Clare hospital', 'Clare wind farms', 'clare'];
        expect(labels()).toEqual(all);
        await act(async () => void (await mockAsk.run!({ typed: 'clare', country: { code: 'NL', name: 'Netherlands' }, picked: [] }, { language: 'en' })));
        await fireEvent.changeText(field(), 'clarex');
        await fireEvent.changeText(field(), 'clare');
        expect(labels()).toEqual(all);
    });

    it("the reader's own words show at once, with a skeleton under them while Mera writes", async () => {
        mockState.loading = true;
        await openFollow();
        await fireEvent.changeText(field(), 'bad bunny');
        expect(screen.getByTestId('onboarding-follow-pick-loading')).toBeTruthy();
        expect(pickLabels()).toEqual([['onboarding-follow-pick-own', 'bad bunny']]);
    });

    it('two characters show no pick list', async () => {
        await openFollow({ hotTopics: HOT });
        await fireEvent.changeText(field(), 'ba');
        expect(screen.queryByTestId('onboarding-follow-pick')).toBeNull();
        expect(screen.queryByTestId('onboarding-follow-hot')).toBeNull();
    });

    it('with no answer from Mera the reader\'s own words are the one row', async () => {
        await openFollow();
        await fireEvent.changeText(field(), 'bad bunny');
        expect(pickLabels()).toEqual([['onboarding-follow-pick-own', 'bad bunny']]);
        expect(screen.queryByTestId('onboarding-follow-pick-loading')).toBeNull();
    });

    it('one match shows with no line, keyboard up or not, and the keyboard tick follows it', async () => {
        mockKeyboard.height = 300;
        await openFollow();
        await fireEvent.changeText(field(), 'bad bunny');
        expect(screen.getByTestId('onboarding-follow-pick-own')).toBeTruthy();
        expect(screen.queryByText('Pick the one you mean.')).toBeNull();
        expect(mockFollow).not.toHaveBeenCalled();
        await fireEvent(field(), 'submitEditing');
        await waitFor(() => expect(mockFollow).toHaveBeenCalledWith({ label: 'bad bunny', searchText: 'bad bunny' }));
    });

    it('the tick before Mera has answered follows nothing when two or more matches come', async () => {
        mockState.loading = true;
        const view = await openFollow();
        await fireEvent.changeText(field(), 'Formula 1');
        await fireEvent(field(), 'submitEditing');
        mockState.loading = false;
        mockState.completions = [{ label: 'Formula 1 racing', search: 'Formula 1 racing' }];
        await view.rerender(followTree());
        expect(await screen.findByText('Pick the one you mean.')).toBeTruthy();
        expect(mockFollow).not.toHaveBeenCalled();
    });

    it('a Mera row with the same words as typed (case and spacing ignored) replaces the reader\'s own row', async () => {
        mockState.completions = [
            { label: 'Elections NL', search: 'Elections NL' },
            { label: 'Dutch  Elections', search: 'Dutch general election' },
            { label: 'Dutch election polls', search: 'Dutch election polls' },
        ];
        await openFollow();
        await fireEvent.changeText(field(), 'dutch elections');
        expect(await screen.findByTestId('onboarding-follow-pick-0')).toBeTruthy();
        expect(screen.queryByTestId('onboarding-follow-pick-own')).toBeNull();
        // In the own row's place, on top, so the row under the reader's finger keeps its words.
        expect(pickLabels().map(([, label]) => label)).toEqual([
            'Dutch  Elections, Suggested by Mera',
            'Elections NL, Suggested by Mera',
            'Dutch election polls, Suggested by Mera',
        ]);
    });

    it('a tap follows and turns Continue on, with no topics line or chip', async () => {
        mockState.completions = [{ label: 'Formula 1', search: 'Formula 1 racing' }];
        await openFollow();
        await fireEvent.changeText(field(), 'F1 racing');
        await fireEvent.press(await screen.findByTestId('onboarding-follow-pick-0'));
        expect(screen.queryByText('Mera will track these for you')).toBeNull();
        expect(screen.queryByTestId('chat-topics-card')).toBeNull();
        // The pick saves at once so the inline news can show; Continue waits for it.
        await waitFor(() => expect(mockFollow).toHaveBeenCalledWith({ label: 'Formula 1', searchText: 'Formula 1 racing' }));
        await waitFor(() => expect(action).toMatchObject({ enabled: true }));

        await pressContinue();
        expect(onDone).toHaveBeenCalled();
    });
    it('a follow the app could not make says so and stays on the page', async () => {
        const error = jest.spyOn(toastManager, 'showError').mockImplementation(() => undefined);
        mockFollow.mockResolvedValueOnce('skipped');
        await openFollow();
        await fireEvent.changeText(field(), 'NS rail strike');
        await fireEvent.press(await screen.findByTestId('onboarding-follow-pick-own'));
        // The pick saves at once and fails, reverting to the blank.
        await waitFor(() => expect(error).toHaveBeenCalledWith("Couldn't follow that. Try another.", ''));
        expect(onDone).not.toHaveBeenCalled();
        await waitFor(() => expect(action).toBeNull());
        error.mockRestore();
    });

});

