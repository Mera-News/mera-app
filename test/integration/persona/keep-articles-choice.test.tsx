// "Keep articles for" on its own: the line ends in a chip with the current value; a tap on the chip shows
// the 2 days / 1 week / 1 month / Always buttons. The same or a longer window applies at once; a shorter one
// asks first, because it deletes the older articles, and only Delete writes. Cancel keeps the value and writes
// nothing; a failed write puts the old value back. The real component, ConfirmDialog and i18n; the writer is
// faked at flow/deps, where the sheets fake it too. The RN Modal spec is mocked (jest cannot parse it).
import React from 'react';
import { act, fireEvent, render, screen, waitFor } from '@testing-library/react-native';

import KeepArticlesChoice from '@/components/custom/sheets/KeepArticlesChoice';
import { toastManager } from '@/lib/toast-manager';
import { initI18nEn } from '@/test/helpers';

jest.mock('react-native/Libraries/Modal/Modal', () => {
    const { View } = jest.requireActual('react-native');
    return { __esModule: true, default: ({ visible, children }: { visible?: boolean; children?: React.ReactNode }) => (visible ? <View>{children}</View> : null) };
});
const mockSetKeep = jest.fn(async (_id: string, _keepFor: string) => true);
jest.mock('@/components/custom/onboarding/flow/deps', () => ({
    ...jest.requireActual('@/components/custom/onboarding/flow/deps'),
    setStoryKeepFor: (id: string, keepFor: string) => mockSetKeep(id, keepFor),
}));

beforeAll(initI18nEn, 60_000);

const chip = () => screen.getByTestId('k-chip');
const option = (v: string) => screen.getByTestId(`k-control-${v}`);
const dialog = () => screen.queryByTestId('k-confirm');

async function openOn(value: '2d' | '1w' | '1m' | 'always') {
    await render(<KeepArticlesChoice storyId="story-1" value={value} testID="k" />);
    await act(async () => fireEvent.press(chip()));
}

it('the line ends in a chip that shows the current value, with the buttons hidden', async () => {
    await render(<KeepArticlesChoice storyId="story-1" value="1w" testID="k" />);
    expect(screen.getByText('Keep articles for', { includeHiddenElements: true })).toBeTruthy();
    expect(chip().props.accessibilityRole).toBe('button');
    expect(chip().props.accessibilityLabel).toBe('Keep articles for, 1 week');
    expect(chip().props.accessibilityState).toMatchObject({ expanded: false });
    expect(screen.getByText('1 week', { includeHiddenElements: true })).toBeTruthy();
    expect(screen.queryByTestId('k-control')).toBeNull();
});

it('a tap on the chip shows the buttons, on the current value', async () => {
    await openOn('1w');
    expect(screen.getByTestId('k-control')).toBeTruthy();
    expect(chip().props.accessibilityState).toMatchObject({ expanded: true });
    expect(option('1w').props.accessibilityState).toMatchObject({ checked: true });
    expect(option('2d').props.accessibilityRole).toBe('radio');
});

it('a longer window applies at once, with no question', async () => {
    await openOn('1w');
    await act(async () => fireEvent.press(option('always')));
    expect(dialog()).toBeNull();
    expect(mockSetKeep).toHaveBeenCalledTimes(1);
    expect(mockSetKeep).toHaveBeenCalledWith('story-1', 'always');
    await waitFor(() => expect(chip().props.accessibilityLabel).toBe('Keep articles for, Always'));
});

it('a shorter window asks before anything is deleted', async () => {
    await openOn('always');
    await act(async () => fireEvent.press(option('1w')));
    expect(dialog()).toBeTruthy();
    expect(screen.getByText('Delete older articles?')).toBeTruthy();
    expect(screen.getByText("Articles in this story older than 1 week will be deleted. You can't undo this.")).toBeTruthy();
    expect(mockSetKeep).not.toHaveBeenCalled();
    expect(option('always').props.accessibilityState).toMatchObject({ checked: true });
});

it('Cancel keeps the value and writes nothing', async () => {
    await openOn('1m');
    await act(async () => fireEvent.press(option('2d')));
    await act(async () => fireEvent.press(screen.getByTestId('k-confirm-cancel')));
    await waitFor(() => expect(dialog()).toBeNull());
    expect(mockSetKeep).not.toHaveBeenCalled();
    expect(option('1m').props.accessibilityState).toMatchObject({ checked: true });
    expect(chip().props.accessibilityLabel).toBe('Keep articles for, 1 month');
});

it('Delete writes the shorter window once', async () => {
    const onChange = jest.fn();
    await render(<KeepArticlesChoice storyId="story-1" value="always" onChange={onChange} testID="k" />);
    await act(async () => fireEvent.press(chip()));
    await act(async () => fireEvent.press(option('2d')));
    await act(async () => fireEvent.press(screen.getByTestId('k-confirm-confirm')));
    await waitFor(() => expect(onChange).toHaveBeenCalledWith('2d'));
    expect(mockSetKeep).toHaveBeenCalledTimes(1);
    expect(mockSetKeep).toHaveBeenCalledWith('story-1', '2d');
    expect(dialog()).toBeNull();
    expect(chip().props.accessibilityLabel).toBe('Keep articles for, 2 days');
});

it('a failed write puts the old value back', async () => {
    const error = jest.spyOn(toastManager, 'showError').mockImplementation(() => undefined);
    mockSetKeep.mockResolvedValueOnce(false);
    await openOn('always');
    await act(async () => fireEvent.press(option('1w')));
    await act(async () => fireEvent.press(screen.getByTestId('k-confirm-confirm')));
    await waitFor(() => expect(error).toHaveBeenCalledTimes(1));
    expect(chip().props.accessibilityLabel).toBe('Keep articles for, Always');
    expect(option('always').props.accessibilityState).toMatchObject({ checked: true });
    error.mockRestore();
});

it("the chip's value never grows past its fixed pill, and reads as the World and Feed chips do", async () => {
    await render(<KeepArticlesChoice storyId="story-1" value="1m" testID="k" />);
    const value = screen.getByText('1 month', { includeHiddenElements: true });
    // A 34pt pill: at an accessibility text size an unpinned 13/19 label clips top and bottom.
    expect(value.props.maxFontSizeMultiplier).toBe(1);
    expect(value).toHaveStyle({ fontSize: 13, lineHeight: 19, fontWeight: '600' });
});
