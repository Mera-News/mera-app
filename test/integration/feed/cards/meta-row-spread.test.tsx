// The meta row spreads across the line in three slots (owner, round 3): start
// (flex 1), the age in the centre (never shrinks), end (flex 1, end-justified).
import { render, screen, within } from '@testing-library/react-native';
import React from 'react';
import { Text } from 'react-native';
import { StyleSheet } from 'react-native';

import { ArticleMetaRow } from '@/components/custom/ArticleMetaRow';
import { initI18nEn } from '@/test/helpers';

beforeAll(initI18nEn);

const style = (id: string) => StyleSheet.flatten(screen.getByTestId(id).props.style);

describe.each([
    ['card', { publicationName: 'De Telegraaf' }, 'De Telegraaf'],
    ['screen', { publicationName: 'De Telegraaf' }, 'De Telegraaf'],
    ['card (compact, no publication)', { leadingAccessory: <Text>chip</Text> }, 'chip'],
] as const)('%s', (name, extra, startText) => {
    it('has start, age, end slots in order with flex 1 / shrink 0 / flex 1', async () => {
        await render(
            <ArticleMetaRow
                variant={name.startsWith('screen') ? 'screen' : 'card'}
                pubDate={new Date(Date.now() - 3600_000).toISOString()}
                languageCode="nl"
                countryCode="NL"
                {...extra}
            />,
        );
        const row = screen.getByTestId('meta-row');
        const ids = row.children.map((ch: any) => ch.props?.testID);
        expect(ids).toEqual(['meta-slot-start', 'meta-slot-centre', 'meta-slot-end']);
        expect(style('meta-slot-start').flex).toBe(1);
        expect(style('meta-slot-centre').flexShrink).toBe(0);
        expect(style('meta-slot-end').flex).toBe(1);
        expect(style('meta-slot-end').justifyContent).toBe('flex-end');
        // Exact match on the name's own text node: the slot's whole text also holds
        // the newspaper icon's private-use glyph (U+EB81), which a matcher over the
        // slot sees even though screen readers do not.
        expect(within(screen.getByTestId('meta-slot-start')).getByText(startText)).toBeTruthy();
        expect(screen.getByTestId('meta-slot-centre')).toContainElement(screen.getByTestId('meta-age-slot'));
        expect(screen.getByTestId('meta-slot-end')).toContainElement(screen.getByTestId('meta-language-slot'));
    });
});

it('a compact row with no chip puts the age at the start edge (owner)', async () => {
    await render(
        <ArticleMetaRow variant="card" pubDate={new Date(Date.now() - 3600_000).toISOString()} languageCode="nl" countryCode="NL" />,
    );
    expect(screen.getByTestId('meta-slot-start')).toContainElement(screen.getByTestId('meta-age-slot'));
    expect(screen.queryByTestId('meta-slot-centre')).toBeNull();
});
