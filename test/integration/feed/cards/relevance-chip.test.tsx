// The level pill (board .lv): 11pt, weight 700, spaced capitals. High is ink
// with a crimson dot before it, Medium ink2, Low ink3, and Emergency a crimson
// fill with a white label. Crimson is never the label's own colour.
import { render, screen } from '@testing-library/react-native';
import React from 'react';
import { StyleSheet } from 'react-native';

import RelevanceChip from '@/components/custom/RelevanceChip';
import { COLORS } from '@/lib/theme/tokens';
import { initI18nEn } from '@/test/helpers';

const c = COLORS.dark;
const label = () => StyleSheet.flatten(screen.getByTestId('relevance-chip-label').props.style);
const chip = () => StyleSheet.flatten(screen.getByTestId('relevance-chip').props.style) ?? {};

beforeAll(initI18nEn);

// Size and leading come from the kit's 2xs token (11/16, pinned by the kit's
// type-scale test); jest does not resolve the class, so they are not read here.
it('draws every level in the board type: 700, spaced capitals', async () => {
    await render(<RelevanceChip relevance={0.65} />);
    expect(label()).toMatchObject({ fontWeight: '700', letterSpacing: 0.8, textTransform: 'uppercase' });
});

it('High is ink text after a crimson dot, on no fill', async () => {
    await render(<RelevanceChip relevance={0.85} />);
    expect(label().color).toBe(c.ink);
    expect(StyleSheet.flatten(screen.getByTestId('relevance-chip-dot').props.style).backgroundColor).toBe(c.accentMark);
    expect(chip().backgroundColor).toBeUndefined();
});

it('Medium is ink2 and Low is ink3, with no dot and no fill', async () => {
    await render(<RelevanceChip relevance={0.65} />);
    expect(label().color).toBe(c.ink2);
    expect(screen.queryByTestId('relevance-chip-dot')).toBeNull();
    await render(<RelevanceChip relevance={0.45} />);
    expect(label().color).toBe(c.ink3);
    expect(chip().backgroundColor).toBeUndefined();
});

it('Emergency is a crimson fill with a white label, never crimson text', async () => {
    await render(<RelevanceChip relevance={1.2} />);
    expect(chip()).toMatchObject({ backgroundColor: c.accentMark, borderRadius: 4 });
    expect(label().color).toBe('#FFFFFF');
});
