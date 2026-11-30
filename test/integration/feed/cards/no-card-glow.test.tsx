// Feed cards are rows with a hairline under them: no glow and no box (owner
// removed the new-card halo). The source gate keeps a crimson-tinted shadow
// from coming back to the card and Feed folders.
import { render, screen } from '@testing-library/react-native';
import fs from 'fs';
import path from 'path';
import React from 'react';
import { Text } from 'react-native';

import FlatCardSurface from '@/components/custom/cards/FlatCardSurface';

it('a Feed row draws no halo, even when asked for one the old way', async () => {
    const props = { halo: true } as object;
    await render(
        <FlatCardSurface {...props}>
            <Text>row</Text>
        </FlatCardSurface>,
    );
    expect(screen.queryByTestId('card-halo', { includeHiddenElements: true })).toBeNull();
});

it('no boxShadow in the card or Feed folders is tinted with the crimson signal', () => {
    const root = path.resolve(__dirname, '../../../..');
    const hits: string[] = [];
    for (const dir of ['components/custom/cards', 'components/custom/feed']) {
        for (const name of fs.readdirSync(path.join(root, dir))) {
            if (!/\.(tsx?|jsx?)$/.test(name)) continue;
            const lines = fs.readFileSync(path.join(root, dir, name), 'utf8').split('\n');
            lines.forEach((l, i) => {
                if (/boxShadow|shadowColor/.test(l) && /accentMark/.test(l)) hits.push(`${dir}/${name}:${i + 1}`);
            });
        }
    }
    expect(hits).toEqual([]);
});
