// For you > Profile (ProfileHub) on the in-memory database: no intro line, "+ Add a fact" on the
// Facts label opens the Add a fact sheet, and the publications row reads Publications.
import { fireEvent, render, screen } from '@testing-library/react-native';
import React from 'react';

import ProfileHub from '@/components/custom/you/ProfileHub';
import { openAddFactSheet } from '@/components/custom/sheets/sheet-store';
import { initI18nEn } from '@/test/helpers';

jest.mock('@/components/custom/sheets/sheet-store', () => ({ openAddFactSheet: jest.fn() }));
jest.mock('@/components/custom/floating-chat/ChatSample', () => () => null);

const header = { scrollHandler: () => undefined, headerHeight: 0, hidden: { value: 0 }, reveal: () => undefined } as never;

beforeAll(initI18nEn);

it('has no intro line, opens Add a fact from the Facts label, and names Publications', async () => {
    await render(<ProfileHub header={header} active />);
    expect(screen.queryByText('What Mera knows about you. It stays on this phone.')).toBeNull();
    fireEvent.press(screen.getByTestId('profile-facts-add'));
    expect(openAddFactSheet).toHaveBeenCalledTimes(1);
    expect(screen.getByText('Publications')).toBeTruthy();
});
