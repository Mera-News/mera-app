/**
 * A language switch closes the toasts and dialogs that were opened in the language being left,
 * except entries pinned to a language on purpose (the switch's own messages). Driven through the
 * real queue and dialog store; the language changes through the app language store.
 */
jest.mock('@/lib/logger', () => {
  const fns: Record<string, jest.Mock> = {};
  return {
    __esModule: true,
    default: new Proxy({}, { get: (_t, key: string) => (fns[key] ??= jest.fn()) }),
  };
});

import { toastManager, keepToastAcrossLanguageSwitch } from '@/lib/toast-manager';
import { resetToastQueue, show, toastApi, useToastQueue } from '@/lib/toast/toast-queue';
import { showDialog, useDialogQueue } from '@/lib/dialog';
import { useAppLanguageStore } from '@/lib/stores/app-language-store';
import { initI18nEn, useStrictClock } from '@/test/helpers';

const ids = () => useToastQueue.getState().entries.map((e) => e.id);
const switchTo = (lang: string) => useAppLanguageStore.setState({ appLanguage: lang });

beforeAll(initI18nEn);
beforeEach(() => {
  useStrictClock('2026-01-01T00:00:00Z');
  resetToastQueue();
  useDialogQueue.setState({ queue: [] });
  useAppLanguageStore.setState({ appLanguage: 'en' });
  toastManager.setToastInstance(toastApi);
  toastManager.resetDebounce();
});

describe('toasts across a language switch', () => {
  it('closes an open manager toast and keeps a pinned one', () => {
    toastManager.showInfo('Saved', 'in English');
    const pinned = show({ id: 'switch-toast', duration: null, render: () => null });
    keepToastAcrossLanguageSwitch(pinned);
    expect(ids()).toHaveLength(2);

    switchTo('de');

    expect(ids()).toEqual(['switch-toast']);
  });

  it('closes a toast shown straight on the queue', () => {
    show({ id: 'direct', duration: null, render: () => null });
    switchTo('pt');
    expect(ids()).toEqual([]);
  });

  it('does nothing when the language did not change', () => {
    show({ id: 'direct', duration: null, render: () => null });
    useAppLanguageStore.setState({ cacheVersion: 1 });
    expect(ids()).toEqual(['direct']);
  });
});

describe('dialogs across a language switch', () => {
  it('settles an open dialog as cancelled and keeps a pinned one', async () => {
    const plain = showDialog({ title: 'Delete?', confirmLabel: 'Yes', cancelLabel: 'No' });
    void showDialog({ title: 'Restart', confirmLabel: 'OK', keepOnLanguageSwitch: true });
    expect(useDialogQueue.getState().queue).toHaveLength(2);

    switchTo('de');

    await expect(plain).resolves.toBe(false);
    expect(useDialogQueue.getState().queue.map((r) => r.title)).toEqual(['Restart']);
  });
});
