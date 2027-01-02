// The question card sits at one place over a screen and in a sheet, and a sheet's card keeps the words it
// opened with.
import { act, fireEvent, render, screen } from '@testing-library/react-native';
import i18next from 'i18next';
import React from 'react';
import { AccessibilityInfo, Dimensions, ScrollView, StyleSheet } from 'react-native';

let mockAdded = 0;
jest.mock('@/components/custom/setup/use-setup-added', () => ({ useSetupAdded: () => mockAdded }));

import { SHEET_MAX_SCALE } from '@/components/custom/onboarding/parts/BlankSentence';
import SetupCard from '@/components/custom/setup/SetupCard';
import { beginSetup, endSetup, noteSetupBefore, setSetupAsked, setSetupHandlers, setSetupStep } from '@/lib/setup/setup-store';
import { useAppLanguageStore } from '@/lib/stores/app-language-store';
import { COLORS } from '@/lib/theme/tokens';
import { initI18nEn, useFakeClock } from '@/test/helpers';

const style = () => StyleSheet.flatten(screen.getByTestId('setup-card').props.style);
const line = () => screen.getByTestId('setup-card-line').props.children as string;

beforeAll(async () => {
    await initI18nEn();
});

beforeEach(() => {
    mockAdded = 0;
    beginSetup('user-1');
    setSetupStep('follow');
});

afterEach(() => endSetup());

it('keeps one place from the window bottom, over a screen and in a sheet', async () => {
    const view = await render(<SetupCard />);
    const floating = style();
    await view.unmount();
    await render(<SetupCard inSheet />);
    expect(floating.position).toBe('absolute');
    expect(style()).toEqual(floating);
});

it('in a sheet, keeps the count of its opening', async () => {
    const view = await render(<SetupCard inSheet />);
    const asked = line();
    mockAdded = 1;
    await view.rerender(<SetupCard inSheet />);
    expect(line()).toBe(asked);
});

it('on a second run asks until the count goes past what the reader had, or past what they left of it', async () => {
    endSetup();
    beginSetup('user-1', true);
    setSetupStep('follow');
    mockAdded = 3;
    const view = await render(<SetupCard />);
    const asked = line();
    expect(asked).toBe(i18next.t('onboarding.v2.card.stories'));
    for (const [had, words] of [[3, asked], [2, i18next.t('onboarding.v2.card.storiesFollowed', { count: 1 })]] as const) {
        await act(async () => noteSetupBefore('follow', had));
        expect(line()).toBe(words);
    }
    // A later, higher count changes nothing.
    await act(async () => noteSetupBefore('follow', 3));
    expect(line()).not.toBe(asked);
    await view.unmount();
});

it('over a screen, follows the count', async () => {
    const view = await render(<SetupCard />);
    const asked = line();
    mockAdded = 1;
    await view.rerender(<SetupCard />);
    expect(line()).not.toBe(asked);
});

it('points at the open tab once something is added, never from a sheet', async () => {
    mockAdded = 1;
    const view = await render(<SetupCard />);
    const arrow = StyleSheet.flatten(screen.getByTestId('setup-card-arrow', { includeHiddenElements: true }).props.style);
    // Stories is the second of the five tabs.
    expect(arrow.left).toBeGreaterThan(0);
    expect(arrow.left).toBeLessThan(Dimensions.get('window').width / 2);
    await view.unmount();
    await render(<SetupCard inSheet />);
    expect(screen.queryByTestId('setup-card-arrow', { includeHiddenElements: true })).toBeNull();
});

it('draws no arrow before anything is added', async () => {
    await render(<SetupCard />);
    expect(screen.queryByTestId('setup-card-arrow', { includeHiddenElements: true })).toBeNull();
});

it('sets the words 30 apart, and 33 apart in a script that needs the room', async () => {
    const view = await render(<SetupCard />);
    const apart = () => StyleSheet.flatten(screen.getByTestId('setup-card-line').props.style).lineHeight;
    expect(apart()).toBe(30);
    await view.unmount();
    i18next.addResource('en', 'translation', 'onboarding.v2.card.stories', 'कहानी');
    await render(<SetupCard />);
    expect(apart()).toBe(33);
});

it('grows its words and button no more than a sheet does', async () => {
    setSetupStep('facts');
    await render(<SetupCard />);
    for (const text of [screen.getByTestId('setup-card-line'), screen.getByText(/finds and reads/), screen.getByText('Continue')]) {
        expect(text.props.maxFontSizeMultiplier).toBe(SHEET_MAX_SCALE);
    }
});

it('shows each new message from its top', async () => {
    const { scrollTo } = ScrollView.prototype as unknown as { scrollTo: jest.Mock };
    const view = await render(<SetupCard />);
    scrollTo.mockClear();
    mockAdded = 1;
    await view.rerender(<SetupCard />);
    expect(scrollTo).toHaveBeenCalledWith({ y: 0, animated: false });
});

it('takes a new question to the screen reader, and reads new words out on iPhone', async () => {
    const focus = jest.spyOn(AccessibilityInfo, 'sendAccessibilityEvent').mockImplementation(() => {});
    const say = jest.spyOn(AccessibilityInfo, 'announceForAccessibility').mockImplementation(() => {});
    const view = await render(<SetupCard />);
    expect(focus).toHaveBeenCalledWith(expect.anything(), 'focus');
    expect(say).not.toHaveBeenCalled();
    mockAdded = 1;
    await view.rerender(<SetupCard />);
    expect(say).toHaveBeenCalledWith(line());
    expect(focus).toHaveBeenCalledTimes(1);
});

describe('its light', () => {
    const hidden = { includeHiddenElements: true } as const;
    const tones = () => ['blue', 'green', 'crimson'].filter((c) => screen.queryByTestId(`setup-card-glow-${c}`, hidden));
    const fill = () => StyleSheet.flatten(screen.getByTestId(`setup-card-fill-${tones().at(-1)}`, hidden).props.style).backgroundColor;
    const check = () => screen.queryByTestId('setup-card-check', hidden);

    it('goes blue, green, blue, crimson, green; the check is only with green', async () => {
        useFakeClock('2026-12-28T12:00:00Z');
        const view = await render(<SetupCard />);
        const show = async (added: number) => {
            mockAdded = added;
            await view.rerender(<SetupCard />);
        };
        const settle = () => act(() => jest.advanceTimersByTimeAsync(200));
        expect(tones()).toEqual(['blue']);
        expect(check()).toBeNull();

        await show(1);
        // The new colour lies over the old one until it has faded in.
        expect(tones()).toEqual(['blue', 'green']);
        await settle();
        expect(tones()).toEqual(['green']);
        expect(fill()).toBe(COLORS.dark.positive);
        expect(check()).not.toBeNull();

        await show(0);
        await settle();
        expect(tones()).toEqual(['blue']);
        expect(check()).toBeNull();

        await act(async () => setSetupAsked(true));
        await settle();
        expect(tones()).toEqual(['crimson']);
        expect(fill()).toBe(COLORS.dark.accentMark);

        await show(1);
        await settle();
        expect(tones()).toEqual(['green']);
    });

    it('stays blue in a sheet, which keeps the count it opened with', async () => {
        const view = await render(<SetupCard inSheet />);
        mockAdded = 1;
        await view.rerender(<SetupCard inSheet />);
        expect(tones()).toEqual(['blue']);
    });
});

describe('how far', () => {
    const at = () =>
        (StyleSheet.flatten(screen.getByTestId('setup-card-fill', { includeHiddenElements: true }).props.style).transform as { translateX: number }[])[0].translateX;

    afterEach(() => act(async () => useAppLanguageStore.setState({ appLanguage: 'en' })));

    it('fills one part per question, from the reading side', async () => {
        const width = Dimensions.get('window').width - 70;
        const view = await render(<SetupCard />);
        const [, page, pages] = /Step (\d) of (\d)/.exec(screen.getByLabelText(/^Step/).props.accessibilityLabel)!.map(Number);
        expect(at()).toBeCloseTo((page / pages - 1) * width);
        await act(async () => useAppLanguageStore.setState({ appLanguage: 'ar' }));
        await view.rerender(<SetupCard />);
        expect(at()).toBeCloseTo((1 - page / pages) * width);
        await act(async () => setSetupStep('notifications'));
        expect(at()).toBeCloseTo(0);
    });
});

describe('its Back', () => {
    afterEach(() => act(async () => useAppLanguageStore.setState({ appLanguage: 'en' })));

    it.each([false, true])('stands before Continue, outside the ray, at the button’s height (in a sheet: %s)', async (inSheet) => {
        await render(<SetupCard inSheet={inSheet} />);
        const back = screen.getByRole('button', { name: 'Back' });
        expect(StyleSheet.flatten(back.props.style)).toMatchObject({ width: 46, height: 46, borderRadius: 23 });
        const ray = screen.getByTestId('setup-continue').parent!;
        expect(StyleSheet.flatten(ray.props.style).flex).toBe(1);
        expect(ray.parent!.children).toEqual([back, ray]);
    });

    it('turns round in a right-to-left language', async () => {
        const chevron = () => StyleSheet.flatten(screen.getByTestId('setup-back-chevron', { includeHiddenElements: true }).props.style).transform;
        const row = () => StyleSheet.flatten(screen.getByTestId('setup-back').parent!.props.style).flexDirection;
        const view = await render(<SetupCard />);
        expect([chevron(), row()]).toEqual([[{ scaleX: 1 }], 'row']);
        await act(async () => useAppLanguageStore.setState({ appLanguage: 'ar' }));
        await view.rerender(<SetupCard />);
        expect([chevron(), row()]).toEqual([[{ scaleX: -1 }], 'row-reverse']);
    });

    it('is not on the first question', async () => {
        setSetupStep('live');
        await render(<SetupCard />);
        expect(screen.getByTestId('setup-continue')).toBeTruthy();
        expect(screen.queryByTestId('setup-back')).toBeNull();
    });
});

describe('its x', () => {
    const x = () => screen.queryByRole('button', { name: 'Close setup' });
    const onLeave = jest.fn();

    beforeEach(() => {
        endSetup();
        beginSetup('user-1', true);
        setSetupStep('follow');
        setSetupHandlers({ onContinue: jest.fn(), onBack: jest.fn(), onLeave });
    });
    afterEach(() => act(async () => useAppLanguageStore.setState({ appLanguage: 'en' })));

    it.each([false, true])('is 44 points to tap and leaves setup (in a sheet: %s)', async (inSheet) => {
        await render(<SetupCard inSheet={inSheet} />);
        expect(StyleSheet.flatten(x()!.props.style)).toMatchObject({ width: 44, height: 44 });
        await fireEvent.press(x()!);
        expect(onLeave).toHaveBeenCalled();
    });

    it('stands after the progress bar, on the other side in a right-to-left language', async () => {
        const row = () => StyleSheet.flatten(x()!.parent!.props.style).flexDirection;
        const view = await render(<SetupCard />);
        expect(x()!.parent!.children.at(-1)).toBe(x());
        expect(row()).toBe('row');
        // The bar gives up the room the x takes, so it still fills from its own edge.
        const track = Dimensions.get('window').width - 100;
        const filled = () =>
            (StyleSheet.flatten(screen.getByTestId('setup-card-fill', { includeHiddenElements: true }).props.style).transform as { translateX: number }[])[0].translateX;
        const [, page, pages] = /Step (\d) of (\d)/.exec(screen.getByLabelText(/^Step/).props.accessibilityLabel)!.map(Number);
        expect(filled()).toBeCloseTo((page / pages - 1) * track);
        await act(async () => useAppLanguageStore.setState({ appLanguage: 'ar' }));
        await view.rerender(<SetupCard />);
        expect(row()).toBe('row-reverse');
    });

    it('is not there on a first run', async () => {
        endSetup();
        beginSetup('user-1');
        setSetupStep('follow');
        await render(<SetupCard />);
        expect(x()).toBeNull();
    });
});
