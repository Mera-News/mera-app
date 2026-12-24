// Opens an InlineChoiceChip's menu in jest, where nothing has a native layout: the chip measures itself in the
// window, then the menu waits for its content's and its rows' sizes before it is drawn.
import { act, fireEvent, screen } from '@testing-library/react-native';

const MockNativeMethods = jest.requireActual('@react-native/jest-preset/jest/MockNativeMethods').default;

export async function openChoiceMenu(testID: string, options: readonly string[]): Promise<void> {
    MockNativeMethods.measureInWindow.mockImplementation((cb: (...n: number[]) => void) => cb(100, 300, 160, 34));
    await act(async () => {
        await fireEvent.press(screen.getByTestId(`${testID}-toggle`));
    });
    const hidden = { includeHiddenElements: true };
    const layout = (id: string, y: number, height: number) =>
        fireEvent(screen.getByTestId(id, hidden), 'layout', { nativeEvent: { layout: { x: 0, y, width: 200, height } } });
    await act(async () => {
        for (const [i, option] of options.entries()) await layout(`${testID}-${option}`, 4 + i * 44, 44);
        await layout(`${testID}-content`, 0, 8 + options.length * 44);
    });
}
