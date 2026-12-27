// Hold a tab in Explore's row and drag it, through the real WorldPages, TabPages, strip and pager, with the
// order on the in-memory DB. Faked at the edges: the lists, the sheet, the country pages, and Reanimated
// (shared values kept across renders, styles run at render).
import { act, fireEvent, render, screen, waitFor } from '@testing-library/react-native';
import React from 'react';
import { ScrollView, StyleSheet } from 'react-native';
import { GestureHandlerRootView, State } from 'react-native-gesture-handler';
import { fireGestureHandler, getByGestureTestId } from 'react-native-gesture-handler/jest-utils';

import { getSetting } from '@/lib/database/services/setting-service';
import { removeWorldCountry } from '@/lib/explore/world-pages';
import { hapticLight } from '@/lib/haptics';
import { resetPageOrders, usePageOrderStore, WORLD_ORDER_SETTING_KEY } from '@/lib/navigation/page-order';
import { toastManager } from '@/lib/toast-manager';
import { initI18nEn } from '@/test/helpers';

jest.mock('react-native-reanimated', () => {
    const R = require('react');
    const shared = (value: unknown) => {
        const sv = { value, get: () => sv.value, set: (v: unknown) => void (sv.value = v) };
        return sv;
    };
    return {
        __esModule: true,
        ...require('react-native-reanimated/mock'),
        useComposedEventHandler: () => () => {},
        useSharedValue: (v: unknown) => R.useRef(shared(v)).current,
        makeMutable: shared,
    };
});
jest.mock('expo-router', () => ({
    ...jest.requireActual('expo-router/react-navigation'),
    router: { push: jest.fn() },
    useFocusEffect: () => undefined,
    useIsFocused: () => true,
    useNavigation: () => ({ getParent: () => undefined, isFocused: () => true }),
    useRoute: () => ({ key: 'index' }),
}));
jest.mock('@/lib/hooks/use-collapsible-header', () => {
    const header = {
        scrollHandler: () => {},
        headerStyle: {},
        onHeaderLayout: () => {},
        headerHeight: 0,
        reveal: () => {},
        resetScrollOrigin: () => {},
        hidden: { value: 0 },
    };
    return { useCollapsibleHeader: () => header };
});
jest.mock('@/lib/haptics', () => ({ hapticLight: jest.fn(), hapticSelection: jest.fn() }));
jest.mock('@/lib/explore/world-pages', () => {
    const country = (id: string, alpha3: string, label: string) => ({
        id,
        scope: { id: `country:${alpha3}`, kind: 'country', label, countryCodeAlpha3: alpha3 },
        origin: 'browse',
    });
    const pages = [
        { id: 'world', scope: { id: 'world', kind: 'world', label: '' }, origin: 'world' },
        country('country:NL', 'NLD', 'Netherlands'),
        country('country:FR', 'FRA', 'France'),
        country('country:BE', 'BEL', 'Belgium'),
    ];
    const countries: string[] = [];
    return { useWorldPages: () => ({ pages, loaded: true, countries }), addWorldCountry: jest.fn(), removeWorldCountry: jest.fn() };
});
const mockMounts: string[] = [];
const mockActive: Record<string, boolean> = {};
jest.mock('@/components/custom/explore/ScopeArticleList', () => {
    const { useEffect } = require('react');
    return function List({ scope, active }: any) {
        mockActive[scope.id] = active;
        useEffect(() => void mockMounts.push(scope.id), [scope.id]);
        return null;
    };
});
jest.mock('@/components/custom/explore/PublicationArticleList', () => ({ __esModule: true, default: () => null, CountryLatestList: () => null }));
jest.mock('@/components/custom/explore/ExploreSetupSheet', () => () => null);
jest.mock('@/components/custom/explore/PageSortChip', () => () => null);

import { WorldPages } from '@/components/custom/world/WorldPages';

const IDS = ['world', 'country:NL', 'country:FR', 'country:BE'];
const WIDTH = 100;
const at = (i: number) => 14 + i * (WIDTH + 8);
const hidden = { includeHiddenElements: true } as const;
const pill = (id: string) => screen.getByTestId(`page-pill-${id}`);
const grips = () => screen.queryAllByTestId(/^page-pill-.*-grip$/, hidden).length;

/** The chips as the strip draws them now, in order. */
const drawn = () =>
    screen
        .getAllByTestId(/^page-pill-.*-frame$/, hidden)
        .map((el) => String(el.props.testID).slice('page-pill-'.length, -'-frame'.length))
        .filter((id) => id !== 'held');

async function measure(): Promise<void> {
    await fireEvent(screen.getByTestId('world-pages-pager'), 'layout', { nativeEvent: { layout: { width: 390 } } });
    await fireEvent(screen.getByTestId('page-strip-scroll'), 'layout', { nativeEvent: { layout: { x: 0, width: 390 } } });
    await fireEvent(screen.getByTestId('page-strip-pills'), 'layout', { nativeEvent: { layout: { x: 0, width: at(4) + 50 } } });
    for (const [i, id] of drawn().entries()) {
        await fireEvent(screen.getByTestId(`page-pill-${id}-frame`).parent!, 'layout', { nativeEvent: { layout: { x: at(i), width: WIDTH } } });
    }
}

const measure240 = async () => {
    await measure();
    await fireEvent(screen.getByTestId('page-strip-scroll'), 'layout', { nativeEvent: { layout: { x: 0, width: 240 } } });
};

/** Hold the chip at `from` and move it `dx`, the finger still down unless `end`. */
const drag = (from: number, dx: number, end: State = State.END) =>
    act(async () => {
        const x = at(from) + 30;
        fireGestureHandler(getByGestureTestId('explore-tab-drag'), [
            { state: State.BEGAN, x },
            { state: State.ACTIVE, x, translationX: 0 },
            { state: State.ACTIVE, x: x + dx, translationX: dx },
            { state: end, x: x + dx, translationX: dx },
        ]);
    });

beforeAll(initI18nEn);
beforeEach(async () => {
    mockMounts.length = 0;
    resetPageOrders();
    await render(
        <GestureHandlerRootView>
            <WorldPages />
        </GestureHandlerRootView>,
    );
    await waitFor(() => expect(drawn()).toEqual(IDS));
    await measure();
});

it('a drag moves the tab and saves the order; the open page stays open and is not loaded again', async () => {
    expect(grips()).toBe(0);
    await drag(2, -300);
    expect(drawn()).toEqual(['country:FR', 'world', 'country:NL', 'country:BE']);
    expect(usePageOrderStore.getState().stored).toEqual(['country:FR', 'world', 'country:NL', 'country:BE']);
    await waitFor(async () => expect(JSON.parse((await getSetting(WORLD_ORDER_SETTING_KEY)) ?? '[]')[0]).toBe('country:FR'));
    expect(hapticLight).toHaveBeenCalledTimes(1);
    expect(pill('world').props.accessibilityState).toMatchObject({ selected: true });
    expect(mockActive.world).toBe(true);
    expect(mockMounts.filter((id) => id === 'world')).toHaveLength(1);

    // The row stays ready: every tab keeps its grip, and World moves too.
    expect(grips()).toBe(4);
    await measure();
    await drag(1, 5000);
    expect(usePageOrderStore.getState().stored).toEqual(['country:FR', 'country:NL', 'country:BE', 'world']);
    expect(mockMounts.filter((id) => id === 'world')).toHaveLength(1);

    // A tap elsewhere ends it.
    await fireEvent.press(screen.getByTestId('explore-remove-mode-scrim', hidden));
    expect(grips()).toBe(0);
    expect(screen.queryByTestId('page-pill-country:NL-remove')).toBeNull();
});

it('a hold without moving shows × and the grips, changes no width and saves nothing', async () => {
    const look = () => StyleSheet.flatten(screen.getByTestId('page-pill-country:NL-chip', hidden).props.style);
    const before = look();
    await drag(1, 0);
    expect(usePageOrderStore.getState().stored).toBeNull();
    expect(screen.getByTestId('page-pill-country:NL-remove')).toBeTruthy();
    expect(screen.queryByTestId('page-pill-world-remove')).toBeNull();
    expect(grips()).toBe(4);
    expect(look()).toEqual(before);
    // Drawn over the chip's own side padding, so the name does not move.
    expect(StyleSheet.flatten(screen.getByTestId('page-pill-country:NL-grip', hidden).props.style)).toMatchObject({ position: 'absolute' });

    const toast = jest.spyOn(toastManager, 'showUndoToast').mockImplementation(() => undefined);
    await fireEvent.press(screen.getByTestId('page-pill-country:BE-remove'));
    await waitFor(() => expect(toast).toHaveBeenCalled());
    expect(removeWorldCountry).toHaveBeenCalledWith('BE');
    toast.mockRestore();
});

it('a drag the system cuts short saves nothing', async () => {
    await drag(2, -300, State.CANCELLED);
    expect(usePageOrderStore.getState().stored).toBeNull();
    expect(drawn()).toEqual(IDS);
});

it('a tap still opens a tab, and shows no × or grip', async () => {
    await fireEvent.press(pill('country:NL'));
    expect(pill('country:NL').props.accessibilityState).toMatchObject({ selected: true });
    expect(grips()).toBe(0);
    expect(usePageOrderStore.getState().stored).toBeNull();
});

it('screen readers move a tab earlier and later, and remove it', async () => {
    const names = (id: string) => pill(id).props.accessibilityActions.map((a: { name: string }) => a.name);
    expect(names('world')).toEqual(['later']);
    expect(names('country:NL')).toEqual(['earlier', 'later', 'remove']);
    expect(names('country:BE')).toEqual(['earlier', 'remove']);
    expect(pill('country:NL').props.accessibilityActions[0].label).toBe('Move earlier');
    await fireEvent(pill('country:NL'), 'accessibilityAction', { nativeEvent: { actionName: 'earlier' } });
    expect(usePageOrderStore.getState().stored).toEqual(['country:NL', 'world', 'country:FR', 'country:BE']);
    await fireEvent(pill('country:NL'), 'accessibilityAction', { nativeEvent: { actionName: 'later' } });
    expect(usePageOrderStore.getState().stored).toEqual(IDS);
});

it('a drop past the edge scrolls the row just enough to show the whole tab; one already in view does not', async () => {
    const scrollTo = jest.spyOn(ScrollView.prototype as unknown as { scrollTo: () => void }, 'scrollTo').mockImplementation(() => undefined);
    await fireEvent(screen.getByTestId('page-strip-scroll'), 'layout', { nativeEvent: { layout: { x: 0, width: 240 } } });
    await fireEvent(screen.getByTestId('page-strip-scroll'), 'contentSizeChange', at(4) + 50, 46);
    await drag(1, 0);
    expect(scrollTo).not.toHaveBeenCalled();
    await measure240();
    await drag(1, 5000);
    // The last place: x + width + inset - viewport.
    expect(scrollTo).toHaveBeenCalledWith({ x: at(3) + WIDTH + 14 - 240, animated: true });
    scrollTo.mockRestore();
});

it('a long name is cut to leave the next tab showing; the full name is still read', async () => {
    const chip = StyleSheet.flatten(screen.getByTestId('page-pill-country:BE-chip', hidden).props.style);
    // Row 390, less the inset (14), the gap (8) and 48 of the next tab.
    expect(chip.maxWidth).toBe(320);
    expect(screen.getByText('Belgium', hidden).props.numberOfLines).toBe(1);
    expect(StyleSheet.flatten(screen.getByText('Belgium', hidden).parent!.props.style)).toMatchObject({ flexShrink: 1 });
    expect(pill('country:BE').props.accessibilityLabel).toContain('Belgium');
});
