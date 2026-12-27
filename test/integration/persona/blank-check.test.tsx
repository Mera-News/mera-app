// The round check beside every question field: it hands in what was typed, as Return does, for a reader who does
// not know the Return key. The real field, place and publication questions and app sheets; model and server faked.
import { act, fireEvent, render, screen } from '@testing-library/react-native';
import { graphql, HttpResponse } from 'msw';
import React from 'react';
import { Keyboard, StyleSheet } from 'react-native';
import { GestureHandlerRootView } from 'react-native-gesture-handler';

import { TrialButton } from '@/components/custom/for-you/locked/trial-offer';
import { createBackRegistry, OnboardingBackContext } from '@/components/custom/onboarding/flow/back';
import { ContinueContext } from '@/components/custom/onboarding/flow/continue';
import type { SetupTabs } from '@/components/custom/onboarding/flow/setup-tabs';
import BlankSentence from '@/components/custom/onboarding/parts/BlankSentence';
import PlaceStep from '@/components/custom/onboarding/steps/PlaceStep';
import TrustStep from '@/components/custom/onboarding/steps/TrustStep';
import AppSheetHost from '@/components/custom/sheets/AppSheetHost';
import { openAddFactSheet, openFollowSheet, useAppSheet } from '@/components/custom/sheets/sheet-store';
import { useAppLanguageStore } from '@/lib/stores/app-language-store';
import { COLORS } from '@/lib/theme/tokens';
import { initI18nEn, mockGql, server } from '@/test/helpers';

jest.mock('@/components/custom/MeraLogo', () => ({ __esModule: true, default: () => null }));
jest.mock('react-native/Libraries/Modal/Modal', () => {
    const { View } = jest.requireActual('react-native');
    return { __esModule: true, default: ({ visible, children }: { visible: boolean; children: React.ReactNode }) => (visible ? <View>{children}</View> : null) };
});
jest.mock('react-native-reanimated', () => {
    const actual = jest.requireActual('react-native-reanimated/mock');
    return { ...actual, __esModule: true, default: actual.default ?? actual, useReducedMotion: () => false };
});
jest.mock('@/lib/config/feature-gates', () => {
    const real = jest.requireActual('@/lib/config/feature-gates');
    return Object.defineProperty({ ...real }, 'PLACE_TABS_ENABLED', { get: () => true, enumerable: true });
});
const mockClean = jest.fn(async (): Promise<unknown> => null);
const mockComplete = jest.fn(async (_input: unknown): Promise<unknown> => null);
jest.mock('@/components/custom/onboarding/flow/deps', () => ({
    ...jest.requireActual('@/components/custom/onboarding/flow/deps'),
    cleanFact: () => mockClean(),
    completeFollow: (input: unknown) => mockComplete(input),
    warmWorldStories: () => undefined,
    suggestFollowIdeas: async () => null,
    useOnboardingModelReach: () => 'cloud',
    useOnboardingCounts: () => ({ country: 'NL', follows: 0, facts: 1, sources: 0 }),
}));

const addCountry = jest.fn(async (_c: string, _o: unknown) => true);
const addPublication = jest.fn(async (_p: unknown) => true);
const tabsWith = (ids: string[]) =>
    ({ pages: ids.map((id) => ({ id, kind: 'country' })), countries: [], loaded: true, open: jest.fn(), addCountry, addPublication, remove: jest.fn() }) as unknown as SetupTabs;
const wrap = (ui: React.ReactElement) =>
    render(
        <ContinueContext.Provider value={{ set: () => undefined }}>
            <OnboardingBackContext.Provider value={createBackRegistry()}>{ui}</OnboardingBackContext.Provider>
        </ContinueContext.Provider>,
    );
const wait = (ms: number) => act(async () => { await new Promise((resolve) => setTimeout(resolve, ms)); });
const press = (id: string) => act(async () => { await fireEvent.press(screen.getByTestId(id)); });
const input = (prefix: string) => screen.getByTestId(`${prefix}-input`);
const type = async (prefix: string, text: string) => {
    await fireEvent(input(prefix), 'focus');
    await fireEvent.changeText(input(prefix), text);
};
const style = (id: string) => StyleSheet.flatten(screen.getByTestId(id).props.style);

function Field(props: Partial<React.ComponentProps<typeof BlankSentence>>) {
    const [value, setValue] = React.useState('');
    return <BlankSentence template="I like {blank}" value={value} onChangeText={setValue} fieldLabel="Thing" testID="f" {...props} />;
}

let dismiss: jest.SpyInstance;
beforeAll(initI18nEn);
beforeEach(() => {
    dismiss = jest.spyOn(Keyboard, 'dismiss').mockImplementation(() => undefined);
    jest.clearAllMocks();
    useAppSheet.setState({ sheet: null, closing: false });
});
afterEach(() => useAppLanguageStore.setState({ appLanguage: 'en' }));

describe('the field', () => {
    it('empty and at rest: an outlined check, disabled; focused it only puts the keyboard away', async () => {
        const hand = jest.fn();
        await render(<Field onSubmitEditing={hand} />);
        const check = screen.getByTestId('f-check');
        expect(check.props.accessibilityLabel).toBe('Done');
        expect(check.props.accessibilityState.disabled).toBe(true);
        expect(style('f-check-circle')).toMatchObject({ width: 40, height: 40, borderColor: COLORS.dark.ink3 });
        expect(style('f-check-circle').backgroundColor).toBeUndefined();
        await fireEvent(input('f'), 'focus');
        expect(screen.getByTestId('f-check').props.accessibilityState.disabled).toBe(false);
        await press('f-check');
        expect(dismiss).toHaveBeenCalled();
        expect(hand).not.toHaveBeenCalled();
    });

    it('with text: filled, and a press does exactly what Return does', async () => {
        const hand = jest.fn();
        await render(<Field onSubmitEditing={hand} />);
        await type('f', 'tea');
        expect(style('f-check-circle').backgroundColor).toBe(COLORS.dark.ink);
        await act(async () => { await fireEvent(input('f'), 'submitEditing', { nativeEvent: { text: 'tea' } }); });
        expect(hand.mock.calls).toEqual([[]]);
        await press('f-check');
        expect(hand.mock.calls).toEqual([[], []]);
        expect(dismiss).not.toHaveBeenCalled();
    });

    it('with text and no handler it puts the keyboard away, unfilled and not a second "Done"', async () => {
        await render(<Field />);
        await type('f', 'tea');
        expect(style('f-check-circle').backgroundColor).toBeUndefined();
        expect(screen.getByTestId('f-check').props.accessibilityLabel).toBe('Hide keyboard');
        await press('f-check');
        expect(dismiss).toHaveBeenCalled();
    });

    it('not ready: unfilled, and a press only puts the keyboard away', async () => {
        const hand = jest.fn();
        await render(<Field onSubmitEditing={hand} ready={false} />);
        await type('f', 'I live in');
        expect(style('f-check-circle').backgroundColor).toBeUndefined();
        await press('f-check');
        expect(dismiss).toHaveBeenCalled();
        expect(hand).not.toHaveBeenCalled();
    });

    it('the caret blinks on a half second timer that stops with it', async () => {
        const start = jest.spyOn(global, 'setInterval');
        const stop = jest.spyOn(global, 'clearInterval');
        const view = await render(<Field />);
        const at = start.mock.calls.findIndex(([, ms]) => ms === 500);
        expect(at).toBeGreaterThanOrEqual(0);
        await view.unmount();
        expect(stop).toHaveBeenCalledWith(start.mock.results[at].value);
        start.mockRestore();
        stop.mockRestore();
    });

    it('a field that cannot be edited has no button', async () => {
        await render(<Field editable={false} />);
        expect(screen.queryByTestId('f-check')).toBeNull();
    });

    it('right to left puts the button on the left', async () => {
        useAppLanguageStore.setState({ appLanguage: 'ar' });
        await render(<Field />);
        expect(style('f-line').flexDirection).toBe('row-reverse');
    });
});

describe('the country field', () => {
    it('pressed while the town search is out: the words stay and the pick lands', async () => {
        let release!: () => void;
        const out = new Promise<void>((resolve) => (release = resolve));
        server.use(graphql.query('PlaceSearch', async () => {
            await out;
            const utrecht = {
                __typename: 'Place', _id: 'NL-Utrecht', city: 'Utrecht', region: null, countryCode: 'NL',
                displayName: 'Utrecht', normalized: 'utrecht', population: 1, search_keys: ['utrecht'],
            };
            return HttpResponse.json({ data: { placeSearch: [utrecht] } });
        }));
        await wrap(<PlaceStep kind="live" tabs={tabsWith(['country:NL'])} counts={{ country: 'NL', follows: 0, facts: 0, sources: 0 }} onDone={jest.fn()} newsSettled />);
        await press('onboarding-country-statement');
        await type('onboarding-country-field', 'utrecht');
        await press('onboarding-country-field-check');
        await fireEvent(input('onboarding-country-field'), 'blur');
        expect(input('onboarding-country-field').props.value).toBe('utrecht');
        expect(addCountry).not.toHaveBeenCalled();
        release();
        await wait(600);
        expect(addCountry).toHaveBeenCalledWith('NL', { town: expect.objectContaining({ city: 'Utrecht' }) });
    });
});

describe('the publication field', () => {
    it('picks the first row; with no row the list stays open and the words stay', async () => {
        const publisher = { __typename: 'NewsPublisher', _id: 'p-alpha', name: 'Alpha Post', website_url: null, country_code: 'NLD', subscription_uri: null, publicationSources: [] };
        server.use(
            mockGql('GetNewsPublishers', { newsPublishers: { __typename: 'NewsPublishersResponse', newsPublishers: [publisher], pageInfo: { __typename: 'CursorPageInfo', endCursor: null, hasNextPage: false, pageSize: 40 } } }),
            mockGql('SearchPublishers', () => ({ searchPublishers: { __typename: 'PublisherSearchResponse', publishers: [], pageInfo: { __typename: 'PageInfo', endCursor: null, hasNextPage: false, pageSize: 20 } } })),
        );
        await wrap(<TrustStep tabs={tabsWith(['country:NL'])} counts={{ country: 'NL', follows: 0, facts: 0, sources: 0 }} onDone={jest.fn()} />);
        await wait(300);
        await fireEvent(screen.getByTestId('onboarding-trust-question'), 'layout', { nativeEvent: { layout: { x: 0, y: 0, width: 300, height: 100 } } });
        await type('onboarding-trust-field', 'zzzz');
        await press('onboarding-trust-field-check');
        expect(screen.getByTestId('onboarding-trust-list')).toBeTruthy();
        expect(input('onboarding-trust-field').props.value).toBe('zzzz');
        await type('onboarding-trust-field', 'alpha');
        await press('onboarding-trust-field-check');
        expect(addPublication).toHaveBeenCalledWith({ publisherId: 'p-alpha', rawName: 'Alpha Post', countryCode: 'NLD' });
    });
});

describe('the app sheets', () => {
    const sheets = async (open: () => void) => {
        await render(
            <GestureHandlerRootView>
                <AppSheetHost />
            </GestureHandlerRootView>,
        );
        await act(async () => open());
        await wait(100);
    };

    it.each([
        ['What should Mera know?', openAddFactSheet, 'onboarding-fact', mockClean],
        ['Follow a story', openFollowSheet, 'onboarding-follow-field', mockComplete],
    ])('%s: the check hands in at once', async (_name, open, prefix, asked) => {
        await sheets(open);
        await type(prefix, 'alpha story');
        await press(`${prefix}-check`);
        await wait(50);
        expect(asked).toHaveBeenCalledTimes(1);
    });
});

describe('a list the reader closed', () => {
    const open = async (testID: string) =>
        fireEvent(screen.getByTestId(testID), 'layout', { nativeEvent: { layout: { x: 0, y: 0, width: 300, height: 100 } } });

    it('countries: the same', async () => {
        server.use(mockGql('PlaceSearch', { placeSearch: [] }));
        const prefix = 'onboarding-country';
        await wrap(<PlaceStep kind="live" tabs={tabsWith([])} counts={{ country: null, follows: 0, facts: 0, sources: 0 }} onDone={jest.fn()} newsSettled />);
        await open(`${prefix}-question`);
        await type(`${prefix}-field`, 'germany');
        await wait(600);
        await fireEvent(input(`${prefix}-field`), 'blur');
        await press(`${prefix}-field-check`);
        expect(addCountry).not.toHaveBeenCalled();
        expect(screen.getByTestId(`${prefix}-list`)).toBeTruthy();
        expect(input(`${prefix}-field`).props.value).toBe('germany');
        await press(`${prefix}-field-check`);
        await wait(50);
        expect(addCountry).toHaveBeenCalledTimes(1);
    });

    it('publications: the same', async () => {
        const publisher = { __typename: 'PublisherSearchHit', _id: 'p-alpha', name: 'Alpha Post', country_code: 'NLD' };
        server.use(mockGql('SearchPublishers', () => ({ searchPublishers: { __typename: 'PublisherSearchResponse', publishers: [publisher], pageInfo: { __typename: 'PageInfo', endCursor: null, hasNextPage: false, pageSize: 20 } } })));
        await wrap(<TrustStep tabs={tabsWith(['country:NL'])} counts={{ country: 'NL', follows: 0, facts: 0, sources: 0 }} onDone={jest.fn()} />);
        await open('onboarding-trust-question');
        await type('onboarding-trust-field', 'alpha');
        await wait(600);
        await fireEvent(input('onboarding-trust-field'), 'blur');
        await press('onboarding-trust-field-check');
        expect(addPublication).not.toHaveBeenCalled();
        expect(screen.getByTestId('onboarding-trust-list')).toBeTruthy();
        await press('onboarding-trust-field-check');
        expect(addPublication).toHaveBeenCalledTimes(1);
    });
});

describe('hand-ins that did nothing', () => {
    const sheet = async (open: () => void) => {
        await render(
            <GestureHandlerRootView>
                <AppSheetHost />
            </GestureHandlerRootView>,
        );
        await act(async () => open());
        await wait(100);
    };

    it.each(['F1', '\u95a2\u7a0e'])('a short story (%s) is offered in the reader\'s words, never followed unasked', async (words) => {
        await sheet(openFollowSheet);
        await type('onboarding-follow-field', words);
        expect(screen.queryByTestId('onboarding-follow-pick-own')).toBeNull();
        await press('onboarding-follow-field-check');
        await wait(50);
        expect(screen.getByTestId('onboarding-follow-pick-own')).toBeTruthy();
        expect(screen.queryByTestId('sheet-follow-followed')).toBeNull();
    });

    it('one Latin letter is no story: the check stays unfilled', async () => {
        await sheet(openFollowSheet);
        await type('onboarding-follow-field', 'F');
        expect(style('onboarding-follow-field-check-circle').backgroundColor).toBeUndefined();
        await press('onboarding-follow-field-check');
        expect(screen.queryByTestId('onboarding-follow-pick-own')).toBeNull();
    });

    it('a skipped fact card comes back on the check', async () => {
        mockClean.mockResolvedValue([{ statement: 'Teaches at a school', skillId: 'topics/job' }]);
        await sheet(openAddFactSheet);
        await type('onboarding-fact', 'i teach at a school');
        await press('onboarding-fact-check');
        await wait(100);
        await press('fact-choice-dismiss-0');
        expect(screen.queryByTestId('fact-choice-add-0')).toBeNull();
        await press('onboarding-fact-check');
        await wait(100);
        expect(screen.getByTestId('fact-choice-add-0')).toBeTruthy();
    });

    it.each([['the check', () => press('onboarding-fact-check')], ['Return', () => act(async () => { await fireEvent(input('onboarding-fact'), 'submitEditing', { nativeEvent: {} }); })]])(
        'a two-character fact is read by Mera on %s, not while typing',
        async (_how, handIn) => {
            mockClean.mockResolvedValue([{ statement: 'Works as a teacher', skillId: 'topics/job' }]);
            await sheet(openAddFactSheet);
            await type('onboarding-fact', '\u6559\u5e2b');
            await wait(700);
            expect(mockClean).not.toHaveBeenCalled();
            await handIn();
            await wait(100);
            expect(mockClean).toHaveBeenCalledTimes(1);
            expect(screen.getByTestId('fact-choice-option-0-0').props.accessibilityLabel).toBe('Works as a teacher');
        },
    );

    it.each(['I live in', 'a'])('Add a fact: "%s" alone leaves the check unfilled', async (words) => {
        await sheet(openAddFactSheet);
        await type('onboarding-fact', words);
        expect(style('onboarding-fact-check-circle').backgroundColor).toBeUndefined();
    });
});

it.each([false, true])('the trial buttons stop growing with the sheet text (secondary: %s)', async (secondary) => {
    await render(<TrialButton testID="t" label="Try free" secondary={secondary} onPress={jest.fn()} />);
    expect(screen.getByText('Try free').props.maxFontSizeMultiplier).toBe(1.4);
});
