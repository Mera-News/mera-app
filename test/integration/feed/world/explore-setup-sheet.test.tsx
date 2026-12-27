// The + chip's sheet: the reader's pages with a minus on all but World, the Add suggestions, and Done handing
// the draft over. Nothing is written by the sheet itself.
import { fireEvent, render, screen } from '@testing-library/react-native';
import React from 'react';

import { initI18nEn } from '@/test/helpers';

jest.mock('@/components/custom/sheets/TallSheet', () => {
    const R = jest.requireActual('react');
    const { View, Pressable, Text } = jest.requireActual('react-native');
    const { GestureHandlerRootView } = jest.requireActual('react-native-gesture-handler');
    return {
        __esModule: true,
        // The real sheet's BottomSheet carries its own gesture root.
        default: ({ visible, footer, testID, children }: any) =>
            visible ? R.createElement(GestureHandlerRootView, null, R.createElement(View, { testID }, children, footer)) : null,
        SheetButton: ({ label, onPress, testID }: any) => R.createElement(Pressable, { onPress, testID }, R.createElement(Text, null, label)),
    };
});
jest.mock('@/components/custom/explore/explore-suggestions', () => ({
    ...jest.requireActual('@/components/custom/explore/explore-suggestions'),
    useSuggestedPublications: (country: string | null) => (country ? [{ id: 'p2', name: 'NOS', countryCode: 'NLD' }] : []),
}));
jest.mock('@/components/custom/publication-preferences/SourcesList', () => () => null);

import ExploreSetupSheet from '@/components/custom/explore/ExploreSetupSheet';
import type { DraftPage, ExploreDraft } from '@/components/custom/explore/explore-setup-draft';

beforeAll(initI18nEn);

const PLACES: DraftPage[] = [
    { kind: 'world', id: 'world', label: 'World' },
    { kind: 'country', id: 'country:NL', label: 'Netherlands', alpha2: 'NL' },
];
const P1: DraftPage = { kind: 'publication', id: 'pub:p1', label: 'Der Spiegel', pub: { publisherId: 'p1', rawName: 'Der Spiegel' } };
const P2: DraftPage = { kind: 'publication', id: 'pub:p2', label: 'NOS', pub: { publisherId: 'p2', rawName: 'NOS' } };

const open = async (side: 'places' | 'publications', pages: DraftPage[]) => {
    const onDone = jest.fn<void, [ExploreDraft]>();
    await render(
        <ExploreSetupSheet visible side={side} pages={pages} placeCountries={['NLD', 'DEU']} tabs={[]} muted={new Set()} onDone={onDone} onClose={() => {}} onClosed={() => {}} />,
    );
    return { onDone, ids: () => onDone.mock.calls[0][0].pages.map((p) => p.id) };
};

it("Places: a country's + keeps the sheet open, World stays, Done hands the draft over, no publication is offered", async () => {
    const { onDone, ids } = await open('places', PLACES);
    expect(screen.getByTestId('explore-setup-sheet')).toBeTruthy();
    // No big hint; the field still has its spoken name.
    const blank = screen.getByTestId('explore-setup-field-input');
    expect(blank.props.placeholder).toBeUndefined();
    expect(blank.props.accessibilityLabel).toContain('City, town, village or country');
    expect(screen.queryByTestId('explore-setup-page-world-remove')).toBeNull();
    expect(screen.queryByTestId('explore-setup-suggest-pub-p2-add')).toBeNull();

    // DE: a place country with no page. NL has its page, so it is not offered.
    expect(screen.queryByTestId('explore-setup-suggest-country-NL')).toBeNull();
    await fireEvent.press(screen.getByTestId('explore-setup-suggest-country-DE-add'));
    expect(screen.getByTestId('explore-setup-page-country:DE')).toBeTruthy();
    expect(onDone).not.toHaveBeenCalled();
    await fireEvent.press(screen.getByTestId('explore-setup-page-country:NL-remove'));
    await fireEvent.press(screen.getByTestId('explore-setup-done'));
    expect(ids()).toEqual(['world', 'country:DE']);
});

it('Publications: a + commits the draft so far and closes, like Done, and no country is offered', async () => {
    const { onDone, ids } = await open('publications', [P1]);
    expect(screen.getByTestId('explore-setup-field-input').props.accessibilityLabel).toContain('A publication you read');
    expect(screen.queryByTestId('explore-setup-suggest-country-DE')).toBeNull();
    await fireEvent.press(screen.getByTestId('explore-setup-page-pub:p1-remove'));
    expect(screen.queryByTestId('explore-setup-page-pub:p1')).toBeNull();
    // A + and no star; it hands the whole draft over at once.
    expect(screen.queryByTestId('explore-setup-suggest-pub-p2-star')).toBeNull();
    await fireEvent.press(screen.getByTestId('explore-setup-suggest-pub-p2-add'));
    expect(onDone).toHaveBeenCalledTimes(1);
    expect(ids()).toEqual(['pub:p2']);
});

it('a tab taken off with the minus is off the draft Done hands over', async () => {
    const { ids } = await open('publications', [P1, P2]);
    await fireEvent.press(screen.getByTestId('explore-setup-page-pub:p2-remove'));
    await fireEvent.press(screen.getByTestId('explore-setup-done'));
    expect(ids()).toEqual(['pub:p1']);
});
