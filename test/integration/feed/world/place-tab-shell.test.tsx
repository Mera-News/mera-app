// A town's page id in the shell: it reads as a country page, and it stays out of testIDs.
import { fireEvent, render as bareRender, screen } from '@testing-library/react-native';
import React from 'react';
import { GestureHandlerRootView } from 'react-native-gesture-handler';

import { pageKeyFor } from '@/components/custom/mera-button/mera-pages';
import { tabForSurface, type PageId } from '@/components/custom/nav/page-registry';
import PageStrip from '@/components/custom/nav/PageStrip';
import { deriveExplorePages } from '@/components/custom/explore/use-explore-pages';
import { initI18nEn } from '@/test/helpers';

// The strip always holds a gesture detector, which needs a root, as the app gives it.
const render = (el: React.ReactElement) => bareRender(el, { wrapper: GestureHandlerRootView });

const ID = 'place:NL|overijssel|deventer' as PageId;
const place = { countryCode: 'NL', region: 'Overijssel', city: 'Deventer', normalized: 'deventer' };

beforeAll(initI18nEn);

it('is a page of the Explore tab, with the World hints', () => {
    expect(tabForSurface(ID)).toBe('world');
    expect(pageKeyFor(ID)).toBe('world');
});

it('joins after the countries and before the publications', () => {
    const world = { id: 'world' as const, scope: { id: 'world', kind: 'world' } as never, origin: 'world' as const };
    const pages = deriveExplorePages([world], [{ publisherId: 'a', rawName: 'A' }], null, [place]);
    expect(pages.map((p) => p.id)).toEqual(['world', ID, 'pub:a']);
});

it('its chip has its position in the testID, never the town', async () => {
    const onSelect = jest.fn();
    await render(
        <PageStrip
            tabLabel="Explore"
            pages={[{ id: 'world', label: 'World' }, { id: ID, label: 'Deventer', icon: 'place' }]}
            activeId={ID}
            onSelect={onSelect}
            removable={(id) => id !== 'world'}
            onRemovePill={() => {}}
            inlineRemove
        />,
    );
    await fireEvent.press(screen.getByTestId('page-pill-place-2'));
    expect(onSelect).toHaveBeenCalledWith(ID);
    expect(screen.getByTestId('page-pill-place-2-remove')).toBeTruthy();
    expect(JSON.stringify(screen.toJSON()).match(/"testID":"[^"]*"/g)!.join()).not.toMatch(/deventer/i);
});

it('a chip with a fuller name is read and removed by that name', async () => {
    await render(
        <PageStrip
            tabLabel="Explore"
            pages={[{ id: ID, label: 'Deventer', a11yLabel: 'Deventer, Overijssel', icon: 'place' }]}
            activeId={ID}
            onSelect={() => {}}
            removable={() => true}
            onRemovePill={() => {}}
            inlineRemove
        />,
    );
    expect(screen.getByTestId('page-pill-place-1-remove').props.accessibilityLabel).toContain('Deventer, Overijssel');
    expect(screen.getByTestId('page-pill-place-1').props.accessibilityLabel).toContain('Deventer, Overijssel');
    // The chip still shows the town alone.
    expect(screen.getByText('Deventer', { includeHiddenElements: true })).toBeTruthy();
});
