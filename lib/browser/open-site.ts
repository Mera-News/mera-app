// Opens a publisher's page in the in-app browser (per-site containers, page translation, cookie
// banners), or in the system sheet when the binary has no native browser or the gate is off.
// The promise resolves when the browser closes, so callers can react to the reader's return.

import { router } from 'expo-router';
import { canonicalizeLanguageCode, primarySubtag } from '@/lib/algorithms/language-codes';
import { isSecureUrl } from '@/lib/algorithms/secure-url';
import { useAppLanguageStore } from '@/lib/stores/app-language-store';
import { appendReferrer, openInAppBrowser, type ReferrerMedium } from '@/lib/web-browser-utils';

/** Off falls back to the system sheet everywhere. */
export const IN_APP_BROWSER_ENABLED = true;

const waiting = new Map<string, () => void>();
let nextId = 0;

/** The browser screen calls this once on close. */
export function resolveBrowserRequest(id: string | undefined): void {
  if (!id) return;
  const done = waiting.get(id);
  waiting.delete(id);
  done?.();
}

const nativeBrowserAvailable = (): boolean => {
  try {
    return (require('mera-news-browser') as typeof import('mera-news-browser')).isBrowserAvailable();
  } catch {
    return false;
  }
};

/** True when pages open in the in-app browser, whose close tells us when the reader came back. */
export const usesInAppBrowser = (): boolean => IN_APP_BROWSER_ENABLED && nativeBrowserAvailable();

export interface OpenSiteOptions {
  url: string;
  /** Raw publication name; decides whether the site's data is kept. */
  publicationName?: string | null;
  medium?: ReferrerMedium;
  /** Third-party pages (fact-check sources) carry no Mera referrer. */
  noReferrer?: boolean;
  sourceLanguage?: string | null;
  translate?: boolean;
  /** A subscribe page keeps its data provisionally until the tab closes. */
  purpose?: 'read' | 'subscribe';
}

export async function openPublisherSite(o: OpenSiteOptions): Promise<void> {
  // Defence in depth: the server already refuses insecure articles, so a plaintext URL here is a stale row.
  if (!isSecureUrl(o.url)) throw new Error('Refusing to open a non-https URL');
  const url = o.noReferrer ? o.url : appendReferrer(o.url, o.medium);
  if (!usesInAppBrowser()) {
    await openInAppBrowser(url);
    return;
  }
  if (waiting.size > 0) return; // a double tap must not stack a second browser
  const requestId = String(++nextId);
  await new Promise<void>((resolve) => {
    waiting.set(requestId, resolve);
    const params: Record<string, string> = { url, requestId };
    if (o.publicationName) params.publicationName = o.publicationName;
    if (o.sourceLanguage) params.sourceLanguage = o.sourceLanguage;
    if (o.translate) params.translate = '1';
    if (o.purpose) params.purpose = o.purpose;
    router.push({ pathname: '/logged-in/browser', params });
  });
}

/** Translate a page when its language differs from the app's; an unknown language is left to the page's own detection. */
export function pageNeedsTranslation(sourceLanguage: string | null | undefined): boolean {
  const source = sourceLanguage ? canonicalizeLanguageCode(sourceLanguage) : null;
  if (!source) return true;
  return primarySubtag(source) !== primarySubtag(canonicalizeLanguageCode(useAppLanguageStore.getState().appLanguage) ?? 'en');
}
