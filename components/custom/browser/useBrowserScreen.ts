// State and actions of the in-app browser screen. The view is native; this hook decides the
// container and cookie level, turns the view's events into the one status line, and runs
// the close-time keep rule.

import { useStarredPublicationsStore } from '@/components/custom/cards/starred-publications';
import { normPublicationName } from '@/lib/algorithms/geo-language-priority';
import { getLocalizedLanguageName } from '@/lib/algorithms/language-names';
import { chooseContainer, clearResume, loadSiteModes, saveResume, saveSiteMode, settleOnClose } from '@/lib/browser/browser-state';
import { useBrowserSettingsStore } from '@/lib/stores/browser-settings-store';
import { resolveBrowserRequest } from '@/lib/browser/open-site';
import type { CookieMode, KeepKind } from '@/lib/browser/site-keep';
import { createPageTranslator, endPageTranslation, type TranslatorNote } from '@/lib/browser/translator';
import { bumpPageEpoch, preparePageLanguage } from '@/lib/translation-service';
import { holdRestartAcrossPurchase } from '@/lib/subscriptions/subscribe-flow';
import { useAppLanguage } from '@/lib/stores/app-language-store';
import { appendReferrer } from '@/lib/web-browser-utils';
import { toastManager } from '@/lib/toast-manager';
import { useUserGeoLanguageContext } from '@/lib/user-context/user-geo-language-context';
import { router } from 'expo-router';
import { capabilities, siteKeyOf, wipeSite, type BrowserViewHandle, type Container } from 'mera-news-browser';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { AppState, BackHandler, Linking, Share } from 'react-native';

export interface BrowserParams {
  url: string;
  publicationName?: string;
  sourceLanguage?: string;
  translate?: string;
  purpose?: string;
  requestId?: string;
}

export type StatusAction = 'reload' | 'get';
export interface Status { text: string; action?: StatusAction; label?: string }

const STATUS_MS = 3000;
const MENU_FALLBACK_MS = 1200;

// Mera's own tracking tags come off before a share adds the share medium.
const stripReferrer = (url: string) => url.replace(/([?&])utm_(source|medium)=[^&#]*&?/gi, '$1').replace(/[?&](?=#|$)/, '');

const hostOf = (url: string) => {
  try {
    return new URL(url).host.replace(/^www\./, '');
  } catch {
    return '';
  }
};

export function useBrowserScreen(p: BrowserParams) {
  const { t } = useTranslation();
  const appLanguage = useAppLanguage();
  const ctx = useUserGeoLanguageContext();
  const siteKey = useMemo(() => siteKeyOf(p.url), [p.url]);
  const view = useRef<BrowserViewHandle>(null);

  const [setup, setSetup] = useState<{ container: Container; kind: KeepKind; consent: CookieMode; override: CookieMode | null } | null>(null);
  const [nav, setNav] = useState({ url: p.url, canGoBack: false, canGoForward: false });
  const [startUrl, setStartUrl] = useState(p.url);
  // Bumped to remount the view (and rebuild the translator) on the page the reader is on.
  const [viewKey, setViewKey] = useState(0);
  const missingPack = useRef<{ source: string; target: string } | null>(null);
  const [status, setStatus] = useState<Status | null>(null);
  const [statusVisible, setStatusVisible] = useState(false);
  const [translated, setTranslated] = useState(false);
  const [showingTranslation, setShowingTranslation] = useState(true);
  const [menuOpen, setMenuOpen] = useState(false);
  const [menuLevel, setMenuLevel] = useState<'main' | 'cookies'>('main');
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const wipeOnClose = useRef(false);
  const away = useRef(false);
  const awaySubscribe = useRef(false);
  const statusKind = useRef<'translating' | 'keep' | null>(null);
  const latest = useRef({ nav, setup });
  useEffect(() => {
    latest.current = { nav, setup };
  }, [nav, setup]);

  const say = useCallback((s: Status, sticky = false, kind: 'translating' | 'keep' | null = null) => {
    if (timer.current) clearTimeout(timer.current);
    statusKind.current = kind;
    setStatus(s);
    setStatusVisible(true);
    timer.current = sticky
      ? null
      : setTimeout(() => {
          statusKind.current = null;
          setStatusVisible(false);
        }, STATUS_MS);
  }, []);
  const hideTranslating = useCallback(() => {
    if (statusKind.current !== 'translating') return;
    statusKind.current = null;
    setStatusVisible(false);
  }, []);

  const language = useCallback((code: string) => getLocalizedLanguageName(code, appLanguage) ?? code, [appLanguage]);

  // Container and cookie level are decided once, before the view mounts.
  useEffect(() => {
    let alive = true;
    (async () => {
      const kind = await chooseContainer({
        siteKey,
        publicationName: p.publicationName,
        starred: useStarredPublicationsStore.getState().names,
        purpose: p.purpose === 'subscribe' ? 'subscribe' : 'read',
      });
      const override = (await loadSiteModes())[siteKey] ?? null;
      const cookieMode = useBrowserSettingsStore.getState().cookieMode;
      if (alive) setSetup({ container: kind === 'ephemeral' ? { kind: 'ephemeral' } : { kind: 'site', key: siteKey }, kind, consent: override ?? cookieMode, override });
    })().catch(() => alive && setSetup({ container: { kind: 'ephemeral' }, kind: 'ephemeral', consent: 'off', override: null }));
    return () => {
      alive = false;
    };
  }, [siteKey, p.publicationName, p.purpose]);

  const onNote = useCallback(
    (n: TranslatorNote) => {
      if (n.kind === 'packMissing') {
        // Sticky until the reader acts: Get is the one place Apple's download sheet may appear.
        missingPack.current = { source: n.source, target: n.target };
        say({ text: t('browser.state.packMissing', { source: language(n.source), target: language(n.target) }), action: 'get', label: t('browser.state.get') }, true, 'keep');
      } else say({ text: t(n.kind === 'needsIos18' ? 'browser.state.needsIos18' : 'browser.state.cannotTranslate') });
    },
    [say, t, language],
  );

  const translation = useMemo(
    () =>
      p.translate === '1' && setup
        ? createPageTranslator({ target: appLanguage, enabled: true, articleUrl: p.url, sourceHint: p.sourceLanguage, onNote })
        : undefined,
    // Built once per open: the view remounts when this changes.
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [setup?.container, setup?.consent, viewKey],
  );

  // A sign-in or purchase left the app: when the reader returns, offer a reload.
  useEffect(() => {
    const sub = AppState.addEventListener('change', (s) => {
      if (s === 'active' && away.current) {
        away.current = false;
        // "Finished subscribing?" fits only a subscribe page; a share or mail handoff gets the bare Reload.
        say({ text: awaySubscribe.current ? t('browser.resume.prompt') : '', action: 'reload', label: t('browser.resume.reload') }, true, 'keep');
      }
    });
    return () => sub.remove();
  }, [say, t]);

  const close = useCallback(() => router.back(), []);

  useEffect(() => {
    const sub = BackHandler.addEventListener('hardwareBackPress', () => {
      if (latest.current.nav.canGoBack) view.current?.goBack();
      else router.back();
      return true;
    });
    return () => sub.remove();
  }, []);

  // Runs once, when the screen goes away.
  useEffect(
    () => () => {
      if (timer.current) clearTimeout(timer.current);
      endPageTranslation();
      clearResume().catch(() => {});
      const kind = latest.current.setup?.kind;
      void (async () => {
        try {
          if (kind) await settleOnClose({ siteKey, publicationName: p.publicationName, starred: useStarredPublicationsStore.getState().names, kind });
          if (wipeOnClose.current) {
            await wipeSite(siteKey);
            toastManager.showSuccess(t('browser.menu.siteDataDeleted'), '');
          }
        } finally {
          resolveBrowserRequest(p.requestId);
        }
      })();
    },
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [],
  );

  const onExternalUrl = useCallback(
    async (e: { url: string; reason: 'scheme' | 'handoff' | 'download' }) => {
      if (e.reason === 'handoff') {
        say({ text: t('browser.state.googleHandoff') });
        try {
          const WebBrowser = require('expo-web-browser') as typeof import('expo-web-browser');
          await WebBrowser.openAuthSessionAsync(e.url);
        } catch {}
        return;
      }
      if (e.reason === 'scheme') {
        // The record and the restart hold come first: the OS may kill the app once we leave.
        await saveResume({ url: latest.current.nav.url, siteKey, publicationName: p.publicationName ?? null, at: Date.now(), ...(p.purpose === 'subscribe' ? { purpose: 'subscribe' as const } : {}) }).catch(() => {});
        holdRestartAcrossPurchase('browser-handoff');
        away.current = true;
        awaySubscribe.current = p.purpose === 'subscribe';
      }
      Linking.openURL(e.url).catch(() => {
        away.current = false;
      });
    },
    [say, t, siteKey, p.publicationName, p.purpose],
  );

  const getLanguage = useCallback(async () => {
    const pair = missingPack.current;
    if (!pair) return;
    let ok = false;
    try {
      ok = await preparePageLanguage(pair.source, pair.target);
    } catch {}
    if (!ok) return say({ text: t('browser.state.cannotTranslate') });
    missingPack.current = null;
    statusKind.current = null;
    setStatusVisible(false);
    bumpPageEpoch();
    // Remount on the current page: the translator asks for the pack again from scratch.
    setStartUrl(latest.current.nav.url);
    setViewKey((k) => k + 1);
  }, [say, t]);

  const afterMenu = useRef<(() => void) | null>(null);
  const runAfterMenu = useCallback(() => {
    const f = afterMenu.current;
    afterMenu.current = null;
    f?.();
  }, []);
  /** Run once the sheet has fully gone: iOS drops a share or browser presented over a leaving Modal. */
  const closeThen = useCallback(
    (f: () => void) => {
      afterMenu.current = f;
      setMenuOpen(false);
      setTimeout(runAfterMenu, MENU_FALLBACK_MS);
    },
    [runAfterMenu],
  );
  const openMenu = useCallback(() => {
    setMenuLevel('main');
    setMenuOpen(true);
  }, []);

  const setSiteCookieMode = useCallback(
    async (mode: CookieMode | null) => {
      await saveSiteMode(siteKey, mode);
      const def = useBrowserSettingsStore.getState().cookieMode;
      // The view remounts for the new level: restart it on the page the reader is on.
      setStartUrl(latest.current.nav.url);
      setSetup((s) => (s ? { ...s, consent: mode ?? def, override: mode } : s));
      setMenuOpen(false);
    },
    [siteKey],
  );

  const subscribed = ctx?.subscribedPublications?.has(normPublicationName(p.publicationName) ?? '') ?? false;
  const shared = !capabilities().siteContainers;
  const storageLine = shared
    ? t('browser.menu.shared')
    : setup?.kind === 'kept' && p.publicationName
      ? t(subscribed ? 'browser.menu.keptSubscribed' : 'browser.menu.keptPreferred', { publication: p.publicationName })
      : t('browser.menu.cleared');

  return {
    setup,
    startUrl,
    translation,
    view,
    nav,
    host: hostOf(nav.url),
    secure: nav.url.startsWith('https:'),
    status,
    statusVisible,
    translated,
    showingTranslation,
    menuOpen,
    menuLevel,
    setMenuLevel,
    storageLine,
    close,
    openMenu,
    closeMenu: () => setMenuOpen(false),
    runAfterMenu,
    closeThen,
    setSiteCookieMode,
    cookieOverride: setup?.override ?? null,
    onNavigation: (e: { url: string; canGoBack: boolean; canGoForward: boolean }) => setNav({ url: e.url, canGoBack: e.canGoBack, canGoForward: e.canGoForward }),
    onTranslationState: (e: { state: string }) => {
      // A later batch never replaces a sticky line (resume) or a newer one.
      if (e.state === 'translating') {
        if (statusKind.current !== 'keep') say({ text: t('browser.state.translating', { language: language(appLanguage) }) }, true, 'translating');
      } else if (e.state === 'done') {
        setTranslated(true);
        setShowingTranslation(true);
        hideTranslating();
      } else if (e.state === 'error') {
        if (statusKind.current !== 'keep') say({ text: t('browser.state.cannotTranslate') });
      } else hideTranslating();
    },
    onConsent: (e: { action: string; result: string }) => {
      if (e.result === 'done') say({ text: t(e.action === 'optIn' ? 'browser.state.cookiesAccepted' : 'browser.state.cookiesRejected') });
    },
    onPopupBlocked: () => say({ text: t('browser.state.popupBlocked') }),
    onLoadError: () => say({ text: t('browser.state.loadError'), action: 'reload', label: t('browser.state.retry') }, true, 'keep'),
    onExternalUrl,
    viewKey,
    onStatusAction: () => {
      if (status?.action === 'get') return void getLanguage();
      view.current?.reload();
      statusKind.current = null;
      setStatusVisible(false);
    },
    toggleTranslation: () => {
      view.current?.setTranslationEnabled(!showingTranslation);
      setShowingTranslation(!showingTranslation);
    },
    reload: () => view.current?.reload(),
    openExternal: () => void Linking.openURL(nav.url),
    share: () => void Share.share({ message: appendReferrer(stripReferrer(nav.url), 'share') }),
    deleteSiteData: () => {
      wipeOnClose.current = true;
      router.back();
    },
  };
}
