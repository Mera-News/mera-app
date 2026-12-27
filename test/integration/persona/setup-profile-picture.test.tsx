// Setup's "Your profile lives here" page: Profile as a picture, over the real facts and their numbers.
import { MaterialIcons } from '@expo/vector-icons';
import { act, fireEvent, render, screen, waitFor } from '@testing-library/react-native';
import React from 'react';
import { StyleSheet } from 'react-native';

import ProfilePagePicture from '@/components/custom/onboarding/parts/ProfilePagePicture';
import ProfileHub from '@/components/custom/you/ProfileHub';
import { addFact, deleteFact, getFacts } from '@/lib/database/services/fact-service';
import { createTopics } from '@/lib/database/services/topic-service';
import { useAppLanguageStore } from '@/lib/stores/app-language-store';
import { initI18nEn } from '@/test/helpers';

jest.mock('expo-router', () => ({
    ...jest.requireActual('expo-router/react-navigation'),
    router: { push: jest.fn(), back: jest.fn() },
    useIsFocused: () => true,
}));
jest.mock('@/components/custom/floating-chat/ChatSample', () => () => null);

const header = { scrollHandler: () => undefined, headerHeight: 0, hidden: { value: 0 }, reveal: () => undefined } as never;
const hidden = { includeHiddenElements: true };
// Apart in time: the order is by creation.
const add = async (statement: string) => {
    const fact = await addFact(statement);
    await new Promise((r) => setTimeout(r, 5));
    return fact;
};
const cards = () =>
    screen
        .queryAllByTestId(/^fact-card-(?!remove-|chips-|line-|retry-|spinner-)/, hidden)
        .map((n) => [n.props.testID.slice(10), n.props.accessibilityLabel]);
const seed = async () => {
    const home = await add('Lives in Testland');
    const own = await add('I keep bees');
    await createTopics([
        { factId: own.id, text: 'beekeeping', weight: 1 },
        { factId: own.id, text: 'pollinators', weight: 1 },
    ]);
    return { home, own };
};
const named = () =>
    screen
        .getAllByText(/^(Feed|Profile)$/, hidden)
        .map((n) => n.props.children)
        .filter((word, i, all) => all.indexOf(word) === i);

beforeAll(initI18nEn);
afterEach(async () => {
    useAppLanguageStore.setState({ appLanguage: 'en' });
    await act(async () => {
        for (const f of await getFacts()) await deleteFact(f.id);
    });
});

it('shows home first with the numbers Profile shows', async () => {
    const { home, own } = await seed();
    const real = await render(<ProfileHub header={header} active />);
    await waitFor(() => expect(cards()).toHaveLength(2));
    await act(() => new Promise((r) => setTimeout(r, 200)));
    const there = cards();
    await real.unmount();

    await render(<ProfilePagePicture />);
    await waitFor(() => expect(cards()).toEqual(there));
    expect(there.map(([id]) => id)).toEqual([home.id, own.id]);
    expect(screen.getByText('What should Mera know?', hidden)).toBeTruthy();
});

it('can be neither read nor pressed', async () => {
    await seed();
    await render(<ProfilePagePicture />);
    await waitFor(() => expect(cards()).toHaveLength(2));
    expect(screen.queryAllByRole('button')).toEqual([]);
    expect(screen.queryByTestId(/^fact-card-/)).toBeNull();
    expect(screen.getByTestId('setup-profile-picture', hidden).props.pointerEvents).toBe('none');
});

const glyph = (name: 'newspaper' | 'person-outline') => screen.getByText(String.fromCodePoint(MaterialIcons.glyphMap[name] as number), hidden);
// The row that holds a tab's icon and name.
const innerOf = (name: 'newspaper' | 'person-outline') => {
    let n = glyph(name).parent!;
    while (StyleSheet.flatten(n.props.style)?.flexDirection === undefined) n = n.parent!;
    return StyleSheet.flatten(n.props.style).flexDirection;
};

it('draws the switch with its icons, mirrored for a right-to-left language', async () => {
    const view = await render(<ProfilePagePicture />);
    expect([innerOf('newspaper'), innerOf('person-outline')]).toEqual(['row', 'row']);
    await view.unmount();

    useAppLanguageStore.setState({ appLanguage: 'ar' });
    await render(<ProfilePagePicture />);
    expect([innerOf('newspaper'), innerOf('person-outline')]).toEqual(['row-reverse', 'row-reverse']);
});

it('stands without a fact', async () => {
    await render(<ProfilePagePicture />);
    expect(screen.getByTestId('setup-profile-picture', hidden)).toBeTruthy();
    expect(cards()).toEqual([]);
});

it('Arabic mirrors the three names, the add row and the cards', async () => {
    const { own } = await seed();
    const view = await render(<ProfilePagePicture />);
    const measure = () =>
        fireEvent(screen.getByTestId('page-strip-track', hidden), 'layout', { nativeEvent: { layout: { x: 0, y: 0, width: 360, height: 40 } } });
    await measure();
    await waitFor(() => expect(cards()).toHaveLength(2));
    expect(named()).toEqual(['Feed', 'Profile']);
    await view.unmount();

    useAppLanguageStore.setState({ appLanguage: 'ar' });
    await render(<ProfilePagePicture />);
    await measure();
    await waitFor(() => expect(cards()).toHaveLength(2));
    expect(named()).toEqual(['Profile', 'Feed']);
    const card = screen.getByTestId(`fact-card-${own.id}`, hidden).parent!;
    expect(StyleSheet.flatten(card.props.style).flexDirection).toBe('row-reverse');
    const addRow = screen.getByText('What should Mera know?', hidden).parent!;
    expect(StyleSheet.flatten(addRow.props.style).flexDirection).toBe('row-reverse');
});
