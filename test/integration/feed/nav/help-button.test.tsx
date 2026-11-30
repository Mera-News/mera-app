// The header's ? sits in a fixed 24pt ring, so its glyph must not grow with
// the system text size: at the largest size it spilled out of the ring and
// read as clipped (iPhone SE device pass).
import { render, screen } from '@testing-library/react-native';
import React from 'react';

import HelpButton from '@/components/custom/nav/HelpButton';
import { MAX_FONT_SCALE } from '@/lib/algorithms/policy';

it('caps the ? at the locked text scale, so it stays inside its ring', async () => {
    await render(<HelpButton onPress={() => {}} label="About Feed" />);
    expect(screen.getByText('?', { includeHiddenElements: true }).props.maxFontSizeMultiplier).toBe(MAX_FONT_SCALE.locked);
});
