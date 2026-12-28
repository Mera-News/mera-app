// InlineChoiceChip: the button grows into its menu and shrinks back into itself. Under test: what a reader can
// do and hear (open, pick, close without a change, stop it half way), and when the choice is handed to the host.
// The animation is held by hand, because Reanimated's mock ends every one at once. The RN Modal spec is mocked
// (jest cannot parse it), with iOS's onDismiss.
import { act, fireEvent, render, screen } from '@testing-library/react-native';
import { NavigationContext } from 'expo-router/react-navigation';
import React, { useState } from 'react';
import { StyleSheet } from 'react-native';

import InlineChoiceChip from '@/components/custom/nav/InlineChoiceChip';
import { openChoiceMenu } from './choice-menu-support';

let mockModal: { onRequestClose?: () => void } = {};
jest.mock('react-native/Libraries/Modal/Modal', () => {
    const { View } = jest.requireActual('react-native');
    const R = jest.requireActual('react');
    function Modal(props: { visible: boolean; children: React.ReactNode; onDismiss?: () => void; onRequestClose?: () => void }) {
        const was = R.useRef(false);
        R.useEffect(() => {
            mockModal = props;
            if (was.current && !props.visible) props.onDismiss?.();
            was.current = props.visible;
        });
        return props.visible ? <View>{props.children}</View> : null;
    }
    return { __esModule: true, default: Modal };
});

type End = (finished: boolean) => void;
let mockHeld: { to: number; end?: End }[] | null = null;
jest.mock('react-native-reanimated', () => {
    const actual = jest.requireMock('react-native-reanimated/mock');
    const R = jest.requireActual('react');
    return {
        ...actual,
        // The mock's own returns a new value on every render, which hides one left behind.
        useSharedValue: (init: unknown) => R.useState(() => actual.useSharedValue(init))[0],
        ReduceMotion: { Never: 'never' },
        withTiming: (to: number, _config: unknown, end?: End) => {
            if (mockHeld) mockHeld.push({ to, end });
            else end?.(true);
            return to;
        },
    };
});

const OPTIONS = ['a', 'b', 'c'] as const;
type O = (typeof OPTIONS)[number];
const NAME = { a: 'Alpha', b: 'Beta', c: 'Gamma' };
const log: string[] = [];
const onChange = jest.fn((next: O) => void log.push(`change ${next}`));

function Host({ icon }: { icon?: 'sort' } = {}) {
    const [value, setValue] = useState<O>('b');
    return (
        <InlineChoiceChip
            options={OPTIONS}
            value={value}
            labelOf={(o) => NAME[o]}
            a11yLabelOf={(o) => `Sort, ${NAME[o]}`}
            onChange={(o) => {
                onChange(o);
                setValue(o);
            }}
            onClosed={() => void log.push('closed')}
            icon={icon}
            rowRole="radio"
            testID="chip"
        />
    );
}

const toggle = () => screen.getByTestId('chip-toggle');
const menu = () => screen.queryByTestId('chip-options');
// Behind the menu, so hidden from screen readers.
const outside = () => screen.getByTestId('chip-outside', { includeHiddenElements: true });
/** The drawn chip's opacity, as of the last render. */
const chipOpacity = () => {
    const drawn = screen.getByTestId('chip-frame').children[0] as ReturnType<typeof toggle>;
    return StyleSheet.flatten((drawn.children[0] as typeof drawn).props.style).opacity;
};
const tap = (id: string) => act(async () => void (await fireEvent.press(screen.getByTestId(id))));
const finishAnimation = () =>
    act(async () => {
        const last = mockHeld!.at(-1)!;
        last.end?.(true);
    });

beforeEach(() => {
    mockHeld = null;
    log.length = 0;
});

it('the button says its label, its value and that it expands; the menu marks the current value', async () => {
    await render(<Host />);
    expect(toggle().props.accessibilityLabel).toBe('Sort, Beta');
    expect(toggle().props.accessibilityState).toMatchObject({ expanded: false });
    await openChoiceMenu('chip', OPTIONS);
    expect(menu()).toBeTruthy();
    expect(screen.getByTestId('chip-b').props.accessibilityState).toMatchObject({ checked: true });
    expect(screen.getByTestId('chip-a').props.accessibilityState).toMatchObject({ checked: false });
});

it('with one icon the closed button shows no text but still says its value; the menu has every name', async () => {
    await render(<Host icon="sort" />);
    expect(screen.queryByText('Beta', { includeHiddenElements: true })).toBeNull();
    expect(toggle().props.accessibilityLabel).toBe('Sort, Beta');
    await openChoiceMenu('chip', OPTIONS);
    for (const o of OPTIONS) expect(screen.getAllByText(NAME[o], { includeHiddenElements: true })).toHaveLength(1);
    expect(screen.getByTestId('chip-b').props.accessibilityState).toMatchObject({ checked: true });
    await tap('chip-c');
    expect(onChange).toHaveBeenLastCalledWith('c');
    expect(screen.queryByText('Gamma', { includeHiddenElements: true })).toBeNull();
});

it('a pick marks the row, shrinks back into the button, and only then reaches the host', async () => {
    await render(<Host />);
    await openChoiceMenu('chip', OPTIONS);
    mockHeld = [];
    await tap('chip-c');
    expect(mockHeld.at(-1)?.to).toBe(0);
    expect(screen.getByTestId('chip-c').props.accessibilityState).toMatchObject({ checked: true });
    expect(toggle().props.accessibilityLabel).toBe('Sort, Gamma');
    expect(onChange).not.toHaveBeenCalled();
    await finishAnimation();
    expect(menu()).toBeNull();
    expect(log).toEqual(['change c', 'closed']);
    expect(toggle().props.accessibilityLabel).toBe('Sort, Gamma');
});

it('the current value, a touch outside, Android back and a screen reader escape close it without a change', async () => {
    await render(<Host />);
    const ways: (() => Promise<unknown>)[] = [
        () => tap('chip-b'),
        () => act(async () => void (await fireEvent(outside(), 'pressIn', { nativeEvent: { pageX: 5, pageY: 5 } }))),
        () => act(async () => mockModal.onRequestClose?.()),
        () => act(async () => void (await fireEvent(menu()!, 'accessibilityEscape'))),
    ];
    for (const way of ways) {
        await openChoiceMenu('chip', OPTIONS);
        expect(menu()).toBeTruthy();
        await way();
        expect(menu()).toBeNull();
    }
    expect(onChange).not.toHaveBeenCalled();
    expect(toggle().props.accessibilityLabel).toBe('Sort, Beta');
});

it('leaving the screen closes it at once, without a change, and the button shows again', async () => {
    const listeners: Record<string, () => void> = {};
    const navigation = {
        isFocused: () => true,
        addListener: (event: string, cb: () => void) => {
            listeners[event] = cb;
            return () => undefined;
        },
    };
    const tree = () => (
        <NavigationContext.Provider value={navigation as never}>
            <Host />
        </NavigationContext.Provider>
    );
    await render(tree());
    await openChoiceMenu('chip', OPTIONS);
    await screen.rerender(tree());
    expect(chipOpacity()).toBe(0);
    await act(async () => listeners.blur());
    expect(menu()).toBeNull();
    expect(onChange).not.toHaveBeenCalled();
    await act(async () => listeners.focus());
    await screen.rerender(tree());
    expect(chipOpacity()).toBe(1);
});

it('a tap on the button while it is closing opens it again', async () => {
    await render(<Host />);
    await openChoiceMenu('chip', OPTIONS);
    mockHeld = [];
    await act(async () => mockModal.onRequestClose?.());
    expect(mockHeld.at(-1)?.to).toBe(0);
    await act(async () => void (await fireEvent(outside(), 'pressIn', { nativeEvent: { pageX: 150, pageY: 310 } })));
    expect(mockHeld.at(-1)?.to).toBe(1);
    expect(menu()).toBeTruthy();
});

it('a pick is not lost when the screen goes away while the menu is closing', async () => {
    const view = await render(<Host />);
    await openChoiceMenu('chip', OPTIONS);
    mockHeld = [];
    await tap('chip-a');
    expect(onChange).not.toHaveBeenCalled();
    await view.unmount();
    expect(onChange).toHaveBeenCalledTimes(1);
    expect(onChange).toHaveBeenCalledWith('a');
});

it('a long label wraps in its row and grows with the text size; the pill stays pinned', async () => {
    await render(<Host />);
    await openChoiceMenu('chip', OPTIONS);
    const row = screen.getByText('Alpha', { includeHiddenElements: true });
    expect(row.props.numberOfLines).toBeUndefined();
    expect(row.props.maxFontSizeMultiplier).toBe(2);
});

// Jest lays nothing out: this only holds the rule that keeps a long label inside a narrow row.
it('beside a title the button may get narrower, never lower than its touch height', async () => {
    await render(<Host />);
    const frame = StyleSheet.flatten(screen.getByTestId('chip-frame').props.style);
    expect(frame.flexShrink).toBe(1);
    expect(frame.minHeight).toBe(frame.height);
});
