// Explore while its tabs load, and a tab's × then Undo, through WorldPages. Real: WorldPages, useExplorePages,
// the tabs row and the page order on the in-memory DB. Faked at the edges: the pager (+ and × as buttons),
// the lists, the sheet, the country pages, and the moment the tabs row is first read.
import { act, fireEvent, render, screen, waitFor } from '@testing-library/react-native';
import React from 'react';

import { addPublicationTab } from '@/lib/explore/publication-tabs';
import { usePageOrderStore } from '@/lib/navigation/page-order';
import { toastManager } from '@/lib/toast-manager';
import { initI18nEn } from '@/test/helpers';

let mockRead = false;
jest.mock('@/lib/explore/publication-tabs', () => {
    const real = jest.requireActual('@/lib/explore/publication-tabs');
    return {
        ...real,
        usePublicationTabs: () => {
            const tabs = real.usePublicationTabs();
            return mockRead ? tabs : null;
        },
    };
});
jest.mock('@/lib/explore/world-pages', () => {
    const pages = [
        { id: 'world', scope: { id: 'world', kind: 'world', label: '' }, origin: 'world' },
        { id: 'country:NL', scope: { id: 'country:NLD', kind: 'country', label: 'Netherlands', countryCodeAlpha3: 'NLD' }, origin: 'browse' },
    ];
    const countries: string[] = [];
    return { useWorldPages: () => ({ pages, loaded: true, countries }), addWorldCountry: jest.fn(), removeWorldCountry: jest.fn() };
});
const mockLists: Record<string, any> = {};
jest.mock('@/components/custom/explore/ScopeArticleList', () => (props: any) => {
    mockLists[props.scope.id] = props;
    return null;
});
jest.mock('@/components/custom/explore/PublicationArticleList', () => ({
    __esModule: true,
    default: (props: any) => {
        mockLists[props.publisherId] = props;
        return null;
    },
    CountryLatestList: () => null,
}));
jest.mock('@/components/custom/explore/ExploreSetupSheet', () => () => {
    const { View } = jest.requireActual('react-native');
    return jest.requireActual('react').createElement(View, { testID: 'sheet' });
});
jest.mock('@/components/custom/explore/PageSortChip', () => () => null);
jest.mock('@/components/custom/explore/AllPublicationsList', () => () => null);
jest.mock('@/components/custom/explore/ExploreSides', () => ({ onSelect }: any) => {
    const { Pressable } = jest.requireActual('react-native');
    return jest.requireActual('react').createElement(Pressable, { testID: 'page-pill-publications', onPress: () => onSelect('publications') });
});
jest.mock('@/components/custom/nav/PageStrip', () => ({ __esModule: true, default: () => null, HEADER_SIDE_PAD: 0 }));
jest.mock('@/components/custom/nav/TabPages', () => {
    const R = jest.requireActual('react');
    const { View, Pressable } = jest.requireActual('react-native');
    return {
        __esModule: true,
        default: ({ pages, renderPage, onAddPages, onRemovePage, top }: any) =>
            R.createElement(
                View,
                null,
                top,
                R.createElement(Pressable, { testID: 'add', onPress: onAddPages }),
                ...pages.map((p: any) =>
                    R.createElement(
                        View,
                        { key: p.id },
                        R.createElement(Pressable, { testID: `remove-${p.id}`, onPress: () => onRemovePage(p.id) }),
                        renderPage({ pageId: p.id, active: false, header: { headerHeight: 0, scrollHandler: () => {} } }),
                    ),
                ),
            ),
    };
});

import SetupExplore from '@/components/custom/onboarding/parts/SetupExplore';
import { WorldPages } from '@/components/custom/world/WorldPages';

const A = { publisherId: 'a', rawName: 'Alpha' };

beforeAll(initI18nEn);
beforeEach(() => {
    mockRead = false;
});

it('waits for the tabs, then × and Undo leave the order as it was shown', async () => {
    await addPublicationTab(A);
    await addPublicationTab({ publisherId: 'b', rawName: 'Bravo' });
    const view = await render(<WorldPages />);

    // Not read yet: nothing loads as loaded, and the + stays shut (a draft now would save no tabs).
    expect(mockLists['country:NLD'].enabled).toBe(false);
    await fireEvent.press(screen.getByTestId('add'));
    expect(screen.queryByTestId('sheet')).toBeNull();

    mockRead = true;
    await view.rerender(<WorldPages />);
    await waitFor(() => expect(mockLists['country:NLD'].enabled).toBe(true));
    await fireEvent.press(screen.getByTestId('page-pill-publications'));
    await waitFor(() => expect(mockLists.a).toBeDefined());
    // No names known: the list still gets the tab's own name.
    expect(mockLists.a.sourceNames).toEqual(['Alpha']);
    await fireEvent.press(screen.getByTestId('add'));
    expect(screen.getByTestId('sheet')).toBeTruthy();

    const toast = jest.spyOn(toastManager, 'showUndoToast').mockImplementation(() => undefined);
    await act(async () => {
        await fireEvent.press(screen.getByTestId('remove-pub:a'));
    });
    await waitFor(() => expect(toast).toHaveBeenCalled());
    await act(async () => {
        await toast.mock.calls[0][0].onUndo();
    });
    expect(usePageOrderStore.getState().stored).toEqual(['world', 'country:NL', 'pub:a', 'pub:b']);
    toast.mockRestore();
});

it("setup's publication list gets the tab's own name when no names are known", async () => {
    const tabs = {
        pages: [{ kind: 'publication', id: 'pub:c', pub: { publisherId: 'c', rawName: 'Charlie' } }],
        activeId: 'pub:c',
        countries: [],
        loaded: true,
    } as never;
    await render(<SetupExplore tabs={tabs} page={false} bottomClearance={0} onSettled={() => {}} />);
    expect(mockLists.c.sourceNames).toEqual(['Charlie']);
});
