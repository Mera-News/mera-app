// The open chip is in view after the row gets another set of chips (Explore's two sides, one row that stays
// mounted): its place is worked out from the new row's layout and width, never the old row's.
import { act, fireEvent, render as bareRender, screen, waitFor } from '@testing-library/react-native';
import React from 'react';
import { ScrollView, StyleSheet } from 'react-native';
import { GestureHandlerRootView } from 'react-native-gesture-handler';

import PageStrip from '@/components/custom/nav/PageStrip';
import type { PageId } from '@/components/custom/nav/page-registry';

// Shared values and the ref kept across renders, which the global mock does not do.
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
        useAnimatedRef: () => R.useRef(null),
        useAnimatedScrollHandler: (h: any) => (e: any) => h.onScroll(e.nativeEvent),
        makeMutable: shared,
    };
});
jest.mock('react-i18next', () => ({ useTranslation: () => ({ t: (k: string) => k }) }));

jest.setTimeout(30_000);

const PLACES = ['world', 'country:NL', 'country:FR', 'country:GB', 'country:US'] as PageId[];
const PUBS = ['pub:1', 'pub:2'] as PageId[];
const ROW = 300;
const WIDTH = 100;
const at = (i: number) => 14 + i * (WIDTH + 8);
const contentOf = (ids: readonly PageId[]) => at(ids.length) + 6;
const strip = (ids: readonly PageId[], activeId: PageId) => (
  <PageStrip tabLabel="Explore" pages={ids.map((id) => ({ id, label: id }))} activeId={activeId} onSelect={jest.fn()} />
);
const box = (x: number, width: number) => ({ nativeEvent: { layout: { x, y: 0, width, height: 46 } } });
/** The native layout of a row, in one go: the chips' frames, then the content's width. */
const layOut = (ids: readonly PageId[]) =>
  act(async () => {
    void fireEvent(screen.getByTestId('page-strip-scroll'), 'layout', box(0, ROW));
    ids.forEach((id, i) => void fireEvent(screen.getByTestId(`page-pill-${id}-frame`), 'layout', box(at(i), WIDTH)));
    void fireEvent(screen.getByTestId('page-strip-scroll'), 'contentSizeChange', contentOf(ids), 46);
  });

let scrollTo: jest.SpyInstance;
beforeEach(() => {
  scrollTo = jest.spyOn(ScrollView.prototype as unknown as { scrollTo: () => void }, 'scrollTo').mockImplementation(() => undefined);
});
afterEach(() => scrollTo.mockRestore());
const last = { x: at(4) + WIDTH + 14 - ROW };

it('back on a side whose open chip is far along, the row scrolls to it', async () => {
  const view = await bareRender(strip(PLACES, 'world'), { wrapper: GestureHandlerRootView });
  await layOut(PLACES);
  expect(scrollTo).not.toHaveBeenCalled();

  await view.rerender(strip(PLACES, 'country:US'));
  expect(scrollTo).toHaveBeenLastCalledWith({ ...last, animated: true });

  await view.rerender(strip(PUBS, 'pub:1'));
  await layOut(PUBS);
  scrollTo.mockClear();

  await view.rerender(strip(PLACES, 'country:US'));
  // Not with the publications' width, before the new row is laid out.
  expect(scrollTo).not.toHaveBeenCalled();
  await layOut(PLACES);
  await waitFor(() => expect(scrollTo).toHaveBeenCalledTimes(1));
  // A new row starts there: nothing slides.
  expect(scrollTo).toHaveBeenLastCalledWith({ ...last, animated: false });
});

it('a row first drawn with a chip far along open shows it, and a later layout of it moves nothing', async () => {
  await bareRender(strip(PLACES, 'country:US'), { wrapper: GestureHandlerRootView });
  await layOut(PLACES);
  await waitFor(() => expect(scrollTo).toHaveBeenCalledTimes(1));
  expect(scrollTo).toHaveBeenLastCalledWith({ ...last, animated: false });
  await layOut(PLACES);
  await act(async () => void (await new Promise((r) => setTimeout(r, 50))));
  expect(scrollTo).toHaveBeenCalledTimes(1);
});

it('a row that comes back after an empty one is not faded by where the last one was scrolled', async () => {
  const view = await bareRender(strip(PLACES, 'world'), { wrapper: GestureHandlerRootView });
  await layOut(PLACES);
  await fireEvent(screen.getByTestId('page-strip-scroll'), 'scroll', { nativeEvent: { contentOffset: { x: 250, y: 0 } } });
  // Explore's Publications with no tab draws no row, and the next one starts at its beginning.
  await view.rerender(strip([], 'world'));
  await view.rerender(strip(PUBS, 'pub:1'));
  await layOut(PUBS);
  await view.rerender(strip(PUBS, 'pub:1'));
  expect(StyleSheet.flatten(screen.getByTestId('page-pill-pub:1-frame').props.style).opacity).toBe(1);
});

it('with room kept at the end, the open last chip stops short of it', async () => {
  const clear = 176;
  await bareRender(
    <PageStrip tabLabel="Explore" pages={PLACES.map((id) => ({ id, label: id }))} activeId="country:US" onSelect={jest.fn()} endClear={clear} />,
    { wrapper: GestureHandlerRootView },
  );
  await act(async () => {
    void fireEvent(screen.getByTestId('page-strip-scroll'), 'layout', box(0, ROW));
    PLACES.forEach((id, i) => void fireEvent(screen.getByTestId(`page-pill-${id}-frame`), 'layout', box(at(i), WIDTH)));
    void fireEvent(screen.getByTestId('page-strip-scroll'), 'contentSizeChange', contentOf(PLACES) + clear, 46);
  });
  await waitFor(() => expect(scrollTo).toHaveBeenCalled());
  expect(scrollTo.mock.lastCall![0].x).toBe(at(4) + WIDTH + 14 - (ROW - clear));
});
