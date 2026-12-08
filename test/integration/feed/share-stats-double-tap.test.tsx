/**
 * MERA-APP-AK: "You don't have access to the provided file" from shareAsync on the Stats share
 * preview. Two Share presses landing before React re-renders both passed the `capturing` state
 * guard, so two share runs wrote, shared and deleted the SAME cache file and one deleted the
 * other's file under the share sheet. The guard is now a ref and every image has its own file.
 * The native edge (capture-and-share) is faked; the card art is stubbed (not under test).
 */
import React from 'react';
import { act, render, screen } from '@testing-library/react-native';
import StatsShareModal from '@/components/custom/share-stats/StatsShareModal';
import type { ReadingStats, StatsCardId } from '@/lib/stats/reading-stats';
import { initI18nEn } from '@/test/helpers';

const mockCaptureAndShare = jest.fn();
jest.mock('@/components/custom/share-stats/capture-and-share', () => ({
    captureAndShare: (...a: unknown[]) => mockCaptureAndShare(...a),
}));
jest.mock('@/components/custom/share-stats/stat-image', () => ({ StatImage: () => null }));
// A host-level Pressable keeps onPress on the element, so a test can fire two taps inside ONE act
// (two overlapping acts break every later render in the file).
jest.mock('@/components/ui/pressable', () => {
    const { View } = jest.requireActual('react-native');
    return { Pressable: (props: Record<string, unknown>) => <View {...props} /> };
});
// RN's Modal pulls an untransformed native spec in jest.
jest.mock('react-native/Libraries/Modal/Modal', () => {
    const { View } = jest.requireActual('react-native');
    const MockModal = ({ visible, children }: { visible: boolean; children: React.ReactNode }) => (visible ? <View>{children}</View> : null);
    return { __esModule: true, default: MockModal };
});

const GROUPS = [['a'], ['b']] as unknown as StatsCardId[][];
const BOX = { top: 100, bottom: 80, meraBottom: 20 };

beforeAll(initI18nEn);
beforeEach(() => {
    mockCaptureAndShare.mockReset().mockResolvedValue({ status: 'shared' });
});

const press = () =>
    act(async () => {
        (screen.getByTestId('stats-share-send').props.onPress as () => void)();
    });

const flush = async () => {
    for (let i = 0; i < 20; i += 1) await act(async () => {
        await new Promise((resolve) => setTimeout(resolve, 0));
    });
};

it('two presses in the same frame start ONE share run: one capture per image', async () => {
    const onClose = jest.fn();
    await render(<StatsShareModal open onClose={onClose} groups={GROUPS} stats={{} as ReadingStats} box={BOX} />);
    const tap = screen.getByTestId('stats-share-send').props.onPress as () => void;

    // Both taps land before React commits the first one's state.
    await act(async () => {
        tap();
        tap();
    });
    await flush();

    expect(mockCaptureAndShare).toHaveBeenCalledTimes(GROUPS.length);
    expect(onClose).toHaveBeenCalledTimes(1);
});

it('each image is written to its own file, so one cleanup cannot delete another image', async () => {
    await render(<StatsShareModal open onClose={jest.fn()} groups={GROUPS} stats={{} as ReadingStats} box={BOX} />);

    await press();
    await flush();

    const names = mockCaptureAndShare.mock.calls.map(([opts]) => (opts as { fileName: string }).fileName);
    expect(names).toEqual(['mera-reading-stats-1.png', 'mera-reading-stats-2.png']);
});

it('a run that failed can be started again', async () => {
    mockCaptureAndShare.mockResolvedValueOnce({ status: 'failed', error: new Error('x') });
    await render(<StatsShareModal open onClose={jest.fn()} groups={GROUPS} stats={{} as ReadingStats} box={BOX} />);

    await press();
    await flush();
    await press();
    await flush();

    expect(mockCaptureAndShare).toHaveBeenCalledTimes(1 + GROUPS.length);
});
