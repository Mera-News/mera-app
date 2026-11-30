// TranslationUnavailablePrompt: a breaker block (retryable) shows NO notice, because each
// failed text carries its own glyph and tooltip; a permanent block (no translator for the
// language on this iOS, or none on the device) still shows its notice, the only explanation
// those texts get. The toast host is faked at its edge.
import React from 'react';
import { act, render, screen, waitFor } from '@testing-library/react-native';
import TranslationUnavailablePrompt from '@/components/custom/TranslationUnavailablePrompt';
import { initI18nEn } from '@/test/helpers';

type Block = { permanent: boolean; deviceUnsupported: boolean } | null;
let mockBlock: Block = null;
let mockVerified = true;
const mockNoteLaunchVerifyFailed = jest.fn(async (_code: string) => {});
jest.mock('@/lib/translation-service', () => ({
    ...jest.requireActual('@/lib/translation-service'),
    useTranslationBlocked: () => mockBlock,
    isTranslationVerified: () => mockVerified,
    noteLaunchVerifyFailed: (code: string) => mockNoteLaunchVerifyFailed(code),
}));
jest.mock('@/lib/stores/app-language-store', () => ({ useAppLanguage: () => 'de' }));
let mockProbeOutcome = 'success';
jest.mock('@/lib/hooks/use-language-switch', () => ({ probeLanguage: jest.fn(async () => mockProbeOutcome) }));
let mockPath = '/logged-in';
jest.mock('expo-router', () => ({ usePathname: () => mockPath }));

const mockShow = jest.fn();
jest.mock('@/components/ui/toast', () => ({
    useToast: () => ({ show: mockShow, close: jest.fn(), isActive: () => false }),
    useIsToastFront: () => true,
}));

const shown = async () => {
    const opts = mockShow.mock.calls.at(-1)?.[0] as { render: () => React.ReactElement };
    await render(opts.render());
};

beforeAll(initI18nEn);
beforeEach(() => {
    mockShow.mockClear();
    mockBlock = null;
    mockVerified = true;
    mockProbeOutcome = 'success';
    mockNoteLaunchVerifyFailed.mockClear();
    mockPath = '/logged-in';
});
afterEach(initI18nEn);

it('hands a failed or timed-out launch re-verify to the service, and nothing else', async () => {
    mockVerified = false;
    mockProbeOutcome = 'timeout';
    await render(<TranslationUnavailablePrompt />);
    await waitFor(() => expect(mockNoteLaunchVerifyFailed).toHaveBeenCalledWith('de'));
});

it('a successful launch re-verify does not touch the breaker', async () => {
    mockVerified = false;
    mockProbeOutcome = 'success';
    const { probeLanguage } = jest.requireMock('@/lib/hooks/use-language-switch') as { probeLanguage: jest.Mock };
    probeLanguage.mockClear();
    await render(<TranslationUnavailablePrompt />);
    await waitFor(() => expect(probeLanguage).toHaveBeenCalled());
    await new Promise((r) => setImmediate(r));
    expect(mockNoteLaunchVerifyFailed).not.toHaveBeenCalled();
});

it('a breaker block (the pack may still be downloading) shows no notice', async () => {
    mockBlock = { permanent: false, deviceUnsupported: false };
    await render(<TranslationUnavailablePrompt />);
    expect(mockShow).not.toHaveBeenCalled();
});

it('a language this iOS cannot translate still shows its notice, with no action', async () => {
    mockBlock = { permanent: true, deviceUnsupported: false };
    await render(<TranslationUnavailablePrompt />);
    expect(mockShow).toHaveBeenCalledTimes(1);
    await shown();
    expect(screen.getByText('Translation unavailable')).toBeTruthy();
    expect(screen.queryByRole('button')).toBeNull();
});

it('a device with no translator still shows its notice', async () => {
    mockBlock = { permanent: true, deviceUnsupported: true };
    await render(<TranslationUnavailablePrompt />);
    expect(mockShow).toHaveBeenCalledTimes(1);
});

it('a notice shown before the app language applies re-words itself once it does', async () => {
    // At launch the notice can fire while i18n is still English; the card must
    // not stay frozen in the language it was first built in.
    const i18n = require('@/lib/i18n').default;
    i18n.addResourceBundle('de', 'translation', { language: { translationUnavailableTitle: 'Übersetzung nicht verfügbar' } }, true, false);
    mockBlock = { permanent: true, deviceUnsupported: true };
    await render(<TranslationUnavailablePrompt />);
    await shown();
    expect(screen.getByText('Translation unavailable')).toBeTruthy();
    await act(async () => {
        await i18n.changeLanguage('de');
    });
    expect(screen.getByText('Übersetzung nicht verfügbar')).toBeTruthy();
});

it('shows no notice while onboarding is open: it has no translated content to warn about', async () => {
    mockBlock = { permanent: true, deviceUnsupported: true };
    mockPath = '/logged-in/onboarding';
    await render(<TranslationUnavailablePrompt />);
    expect(mockShow).not.toHaveBeenCalled();
});
