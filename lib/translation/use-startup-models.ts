// While a first check of the app language waits on its ML Kit models (the launch download, no Apple
// sheet), the check screens show a loader; a download that failed hands the reader a retry instead of
// a list that stays locked for good.
import { useLanguageModels, downloadsSilently, getModels, requiredModels } from '@/lib/translation/language-models';

export function useStartupModels(appLanguage: string, checking: boolean): { pending: boolean; failed: boolean; retry: () => void } {
  const states = useLanguageModels((s) => s.states);
  const on = checking && appLanguage !== 'en' && downloadsSilently(appLanguage);
  const required = on ? requiredModels(appLanguage) : [];
  const failed = required.some((c) => states[c] === 'missing');
  const pending = !failed && required.some((c) => states[c] !== 'onPhone');
  return { pending, failed, retry: () => void getModels(requiredModels(appLanguage)).catch(() => undefined) };
}
