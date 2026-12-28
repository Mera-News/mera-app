// "Keep articles for" on its own: the line ends in a chip with the current value; a tap grows the chip into its
// menu of 2 days / 1 week / 1 month / Always. The same or a longer window applies at once; a shorter one asks
// first, because it deletes the older articles, and only Delete writes. Cancel keeps the value and writes
// nothing; a failed write puts the old value back. The real component, chip, ConfirmDialog and i18n; the writer
// is faked at flow/deps, where the sheets fake it too. The RN Modal spec is mocked (jest cannot parse it).
import React from 'react';
import { act, fireEvent, render, screen, waitFor } from '@testing-library/react-native';
import { StyleSheet } from 'react-native';

import KeepArticlesChoice from '@/components/custom/sheets/KeepArticlesChoice';
import { toastManager } from '@/lib/toast-manager';
import { STORY_KEEP_FOR_VALUES } from '@/lib/tracking/story-keep';
import { initI18nEn } from '@/test/helpers';
import { openChoiceMenu } from '@/test/integration/feed/nav/choice-menu-support';

jest.mock('react-native/Libraries/Modal/Modal', () => {
    const R = jest.requireActual('react');
    const { View } = jest.requireActual('react-native');
    // iOS says a Modal is gone through onDismiss; the question waits for it.
    const MockModal = ({ visible, children, onDismiss }: { visible?: boolean; children?: React.ReactNode; onDismiss?: () => void }) => {
        const was = R.useRef(visible);
        R.useEffect(() => {
            if (was.current && !visible) onDismiss?.();
            was.current = visible;
        }, [visible, onDismiss]);
        return visible ? <View>{children}</View> : null;
    };
    return { __esModule: true, default: MockModal };
});
const mockSetKeep = jest.fn(async (_id: string, _keepFor: string) => true);
jest.mock('@/components/custom/onboarding/flow/deps', () => ({
    ...jest.requireActual('@/components/custom/onboarding/flow/deps'),
    setStoryKeepFor: (id: string, keepFor: string) => mockSetKeep(id, keepFor),
}));

beforeAll(initI18nEn, 60_000);

const chip = () => screen.getByTestId('k-toggle');
const dialog = () => screen.queryByTestId('k-confirm');
const press = (id: string) => act(async () => void (await fireEvent.press(screen.getByTestId(id))));

async function openOn(value: '2d' | '1w' | '1m' | 'always') {
    await render(<KeepArticlesChoice storyId="story-1" value={value} testID="k" />);
    await openChoiceMenu('k', STORY_KEEP_FOR_VALUES);
}

it('the line ends in a chip that shows the current value, with the menu closed', async () => {
    await render(<KeepArticlesChoice storyId="story-1" value="1w" testID="k" />);
    expect(screen.getByText('Keep articles on your device for', { includeHiddenElements: true })).toBeTruthy();
    expect(chip().props.accessibilityRole).toBe('button');
    expect(chip().props.accessibilityLabel).toBe('Keep articles on your device for, 1 week');
    expect(chip().props.accessibilityState).toMatchObject({ expanded: false });
    expect(screen.getByText('1 week', { includeHiddenElements: true })).toBeTruthy();
    expect(screen.queryByTestId('k-options')).toBeNull();
});

it('a tap on the chip opens every choice, on the current value', async () => {
    await openOn('1w');
    expect(chip().props.accessibilityState).toMatchObject({ expanded: true });
    for (const v of STORY_KEEP_FOR_VALUES) {
        const row = screen.getByTestId(`k-${v}`);
        expect(row.props.accessibilityRole).toBe('radio');
        expect(row.props.accessibilityState).toMatchObject({ checked: v === '1w' });
    }
});

it('a longer window applies at once, with no question, and closes the menu', async () => {
    await openOn('1w');
    await press('k-always');
    expect(dialog()).toBeNull();
    expect(screen.queryByTestId('k-options')).toBeNull();
    expect(mockSetKeep).toHaveBeenCalledTimes(1);
    expect(mockSetKeep).toHaveBeenCalledWith('story-1', 'always');
    await waitFor(() => expect(chip().props.accessibilityLabel).toBe('Keep articles on your device for, Always'));
});

it('a shorter window asks before anything is deleted, once the menu is gone', async () => {
    await openOn('always');
    await press('k-1w');
    expect(screen.queryByTestId('k-options')).toBeNull();
    expect(dialog()).toBeTruthy();
    expect(screen.getByText('Delete older articles?')).toBeTruthy();
    expect(screen.getByText("Articles in this story older than 1 week will be deleted. You can't undo this.")).toBeTruthy();
    expect(mockSetKeep).not.toHaveBeenCalled();
});

it('Cancel keeps the value and writes nothing', async () => {
    await openOn('1m');
    await press('k-2d');
    await press('k-confirm-cancel');
    await waitFor(() => expect(dialog()).toBeNull());
    expect(mockSetKeep).not.toHaveBeenCalled();
    expect(chip().props.accessibilityLabel).toBe('Keep articles on your device for, 1 month');
});

it('Delete writes the shorter window once', async () => {
    const onChange = jest.fn();
    await render(<KeepArticlesChoice storyId="story-1" value="always" onChange={onChange} testID="k" />);
    await openChoiceMenu('k', STORY_KEEP_FOR_VALUES);
    await press('k-2d');
    await press('k-confirm-confirm');
    await waitFor(() => expect(onChange).toHaveBeenCalledWith('2d'));
    expect(mockSetKeep).toHaveBeenCalledTimes(1);
    expect(mockSetKeep).toHaveBeenCalledWith('story-1', '2d');
    expect(dialog()).toBeNull();
    expect(chip().props.accessibilityLabel).toBe('Keep articles on your device for, 2 days');
});

it('a failed write puts the old value back', async () => {
    const error = jest.spyOn(toastManager, 'showError').mockImplementation(() => undefined);
    mockSetKeep.mockResolvedValueOnce(false);
    await openOn('always');
    await press('k-1w');
    await press('k-confirm-confirm');
    await waitFor(() => expect(error).toHaveBeenCalledTimes(1));
    expect(chip().props.accessibilityLabel).toBe('Keep articles on your device for, Always');
    error.mockRestore();
});

it('keeps the label and the chip at the two ends of a follow sheet, and side by side where the host groups them', async () => {
    const line = () => StyleSheet.flatten(screen.getByTestId('k').props.style);
    const view = await render(<KeepArticlesChoice storyId="story-1" value="1w" testID="k" />);
    expect(line()).toEqual({ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: 12 });
    await view.rerender(<KeepArticlesChoice storyId="story-1" value="1w" grouped testID="k" />);
    expect(line()).toMatchObject({ justifyContent: 'flex-start', gap: 8 });
});
