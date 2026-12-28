// State and actions of the in-app browser screen. The view is native; this hook decides the
// container and cookie level, turns the view's events into the one status line, and runs
// the close-time keep rule.

import { useDisplayPublication } from '@/lib/stores/publication-display-store';
import { useStarredPublicationsStore } from '@/components/custom/cards/starred-publications';
import { normPublicationName } from '@/lib/algorithms/geo-language-priority';
import { getLocalizedLanguageName } from '@/lib/algorithms/language-names';
import { pageLanguageOptions, type LanguageOption } from '@/lib/browser/language-options';
import { chooseContainer, clearResume, dropVisit, loadKeptSites, loadSiteModes, saveResume, saveSiteMode, settleOnClose, type SiteKind } from '@/lib/browser/browser-state';
import { useBrowserSettingsStore } from '@/lib/stores/browser-settings-store';
import { askTarget, neverOpens, type AskTarget } from '@/lib/browser/external-target';
import { resolveBrowserRequest } from '@/lib/browser/open-site';
import type { CookieMode } from '@/lib/browser/site-keep';
import { PAGE_CRASHED } from '@/lib/browser/browser-faults';
import { useEffectiveTranslationMode } from '@/lib/browser/effective-mode';
import { reportBrowserFault } from '@/lib/browser/report-fault';
import { createPageTranslator, endPageTranslation, type CloudFailReason, type TranslatorNote } from '@/lib/browser/translator';
import { getModels, mlkitAvailable, mlkitCodeOf, modelsOnPhone, useLanguageModels, usesMlKit } from '@/lib/translation/language-models';
import { bumpPageEpoch, canTranslateIntoLanguage, deviceCanTranslate, getNativeLanguageName, preparePageLanguage } from '@/lib/translation-service';
import { holdRestartAcrossPurchase } from '@/lib/subscriptions/subscribe-flow';
import { useAppLanguage } from '@/lib/stores/app-language-store';
import { appendReferrer } from '@/lib/web-browser-utils';
import { toastManager } from '@/lib/toast-manager';
import { useUserGeoLanguageContext } from '@/lib/user-context/user-geo-language-context';
import { router } from 'expo-router';
import { capabilities, siteKeyOf, wipeSite, type BrowserViewHandle, type Container, type TranslationOptions } from 'mera-news-browser';
import type { ScanDirection } from '@/components/custom/browser/PageScan';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { AccessibilityInfo, AppState, BackHandler, Linking, Platform, Share } from 'react-native';

export interface BrowserParams {
  url: string;
  publicationName?: string;
  sourceLanguage?: string;
  purpose?: string;
  requestId?: string;
}

export type StatusAction = 'reload' | 'get';
export type Panel = 'menu' | 'lang' | 'ask' | 'info' | null;
export interface ExternalRequest { url: string; reason: 'scheme' | 'handoff' | 'download'; userGesture?: boolean }
export type MenuLevel = 'main' | 'cookies' | 'delete';
export interface Status { text: string; action?: StatusAction; label?: string }
interface About { page: string; settled: boolean }

const STATUS_MS = 3000;
// The view paints black until the page's first layout. WebKit holds load progress at 0.5 or less until then.
const FIRST_LAYOUT_PROGRESS = 0.5;
// The cover never outlives this, so a load that reports no progress cannot hide a drawn page.
const COVER_MAX_MS = 8000;

const CLOUD_FAIL_KEYS = {
  failed: 'browser.state.cloudFailed',
  offline: 'browser.state.cloudOffline',
  busy: 'browser.state.cloudBusy',
} as const satisfies Record<CloudFailReason, string>;

// Mera's own tracking tags come off before a share adds the share medium.
const stripReferrer = (url: string) => url.replace(/([?&])utm_(source|medium)=[^&#]*&?/gi, '$1').replace(/[?&](?=#|$)/, '');

const pageKey = (url: string) => {
  try {
    const u = new URL(url);
    return u.origin + u.pathname;
  } catch {
    return url;
  }
};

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
  // "On this phone" processing keeps every page on the phone, whatever the browser setting says.
  const effectiveMode = useEffectiveTranslationMode();
  const cloud = effectiveMode === 'hybrid';

  const [setup, setSetup] = useState<{ container: Container; kind: SiteKind; consent: CookieMode; override: CookieMode | null; keptBy?: string | null } | null>(null);
  const [nav, setNav] = useState({ url: p.url, canGoBack: false, canGoForward: false });
  const [startUrl, setStartUrl] = useState(p.url);
  // Load progress while the view's first page is not drawn yet; null once it is. Set again on a remount.
  const [cover, setCover] = useState<number | null>(0);
  // Bumped to remount the view (and rebuild the translator) on the page the reader is on.
  const [viewKey, setViewKey] = useState(0);
  const missingPack = useRef<{ source: string; target: string } | null>(null);
  // A download that failed: when the models land later (the toast's Try again), run what it was for.
  const afterModels = useRef<{ codes: (string | null)[]; run: () => void } | null>(null);
  const targetRef = useRef('');
  const remountRef = useRef<() => void>(() => {});
  const [status, setStatus] = useState<Status | null>(null);
  const [statusVisible, setStatusVisible] = useState(false);
  const [panel, setPanel] = useState<Panel>(null);
  // At most one pending ask per page; a new one replaces it and a navigation clears it.
  const [ask, setAsk] = useState<{ req: ExternalRequest; target: AskTarget } | null>(null);
  const [menuLevel, setMenuLevel] = useState<MenuLevel>('main');
  // The reader's pick lasts until this browser closes: nothing is stored per site or kept after.
  const [chosen, setChosen] = useState<string | null>(null);
  const [translationOn, setTranslationOn] = useState(true);
  const [pageSource, setPageSource] = useState<string | null>(null);
  const pageNo = useRef(0);
  const [engine, setEngine] = useState<'cloud' | 'device'>('device');
  // The cloud gave this page no article text: only the chip's icon turns to the phone. The info card stays with
  // `engine`, as its phone words say that nothing left the phone.
  const [phoneOnly, setPhoneOnly] = useState(false);
  const [tstate, setTstate] = useState<{ state: string; target: string } | null>(null);
  const [getting, setGetting] = useState<string | null>(null);
  const [options, setOptions] = useState<LanguageOption[]>([]);
  const offUrl = useRef<string | null>(null);
  const target = chosen ?? appLanguage;
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const wipeOnClose = useRef(false);
  const away = useRef(false);
  const awaySubscribe = useRef(false);
  const statusKind = useRef<'keep' | null>(null);
  // The page the message is about: it goes when another one opens. Null: about no page (a download, a purchase).
  // settled false: that page's own load is still reporting, so its address is not final.
  const about = useRef<About | null>(null);
  // The document the translator last looked at. Its notes are about this one, whatever the view reported by then.
  const docUrl = useRef(p.url);
  // The bar's word changes silently: say it once per run, on both platforms (a live region is Android only).
  // Each state is said once per page: late hydration can flip a page back from refining to translating.
  const announced = useRef<Set<string>>(new Set());
  // The scanner line: once per page per step. lastState is the module's previous state on this page;
  // refined is whether any refine call brought cloud text back (a null refine keeps the draft: no up sweep).
  const scanned = useRef<Set<ScanDirection>>(new Set());
  const lastState = useRef<string | null>(null);
  const refined = useRef(false);
  const [scan, setScan] = useState<{ direction: ScanDirection; id: number } | null>(null);
  const endScan = useCallback(() => setScan(null), [setScan]);
  // The current page, written synchronously by onNavigation: two events in one tick must each see the last.
  const navRef = useRef(nav);
  // The page the reader said Not now to: it may not ask again until they leave it (a page can loop requests).
  const declinedPage = useRef<string | null>(null);
  const askRef = useRef(ask);
  askRef.current = ask;
  const latest = useRef({ setup, panel: null as Panel });
  useEffect(() => {
    latest.current = { setup, panel };
  }, [setup, panel]);

  const say = useCallback((s: Status, sticky = false, kind: 'keep' | null = null, page: About | null = null) => {
    if (timer.current) clearTimeout(timer.current);
    statusKind.current = kind;
    about.current = page;
    setStatus(s);
    setStatusVisible(true);
    timer.current = sticky
      ? null
      : setTimeout(() => {
          statusKind.current = null;
          setStatusVisible(false);
        }, STATUS_MS);
  }, []);

  const closeStatus = useCallback(() => {
    if (timer.current) clearTimeout(timer.current);
    statusKind.current = null;
    about.current = null;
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
      // Opened without a publication, a site can still be kept for one already mapped to it: name that one.
      const starred = useStarredPublicationsStore.getState().names;
      const keptBy = kind === 'kept' && !p.publicationName ? ((await loadKeptSites())[siteKey] ?? []).find((n) => starred.has(n)) ?? null : null;
      if (alive) setSetup({ container: kind === 'ephemeral' ? { kind: 'ephemeral' } : { kind: 'site', key: siteKey }, kind, consent: override ?? cookieMode, override, keptBy });
    })().catch(() => alive && setSetup({ container: { kind: 'ephemeral' }, kind: 'ephemeral', consent: 'off', override: null }));
    return () => {
      alive = false;
    };
  }, [siteKey, p.publicationName, p.purpose]);

  const onNote = useCallback(
    (n: TranslatorNote) => {
      if (n.kind === 'packMissing') {
        setPageSource(n.source); // the chip shows beside the Get line: an installed language may still do
        // Sticky until the reader acts: Get is the one place Apple's download sheet may appear.
        missingPack.current = { source: n.source, target: n.target };
        say({ text: t('browser.state.packMissing', { source: language(n.source), target: language(n.target) }), action: 'get', label: t('browser.state.get') }, true, 'keep', { page: pageKey(docUrl.current), settled: true });
      } else if (n.kind === 'gettingModel') {
        // ML Kit path: no prompt, no Get and no line here; the download toast says it and the chip spins.
        setPageSource(n.source);
        setGetting(n.code);
      } else if (n.kind === 'modelReady' || n.kind === 'getFailed') {
        setGetting(null);
        // A hybrid page's models landed: its `other` text waited for them. A page that moved on is ignored.
        if (n.kind === 'modelReady' && n.page !== undefined && n.page === pageNo.current) view.current?.retryUntranslated(['other']);
        if (n.kind === 'getFailed') afterModels.current = { codes: [mlkitCodeOf(n.source), mlkitCodeOf(targetRef.current)], run: () => remountRef.current() };
      } else if (n.kind === 'engine') {
        setEngine(n.engine);
        setPhoneOnly(false);
        pageNo.current = n.page;
      } else if (n.kind === 'phoneOnly') {
        if (n.page === pageNo.current) setPhoneOnly(true);
      } else if (n.kind === 'cloudFailed') {
        // Sticky with Try again (a reload translates the page afresh); the module's own error line never covers it.
        say({ text: t(CLOUD_FAIL_KEYS[n.reason]), action: 'reload', label: t('browser.state.retry') }, true, 'keep', { page: pageKey(docUrl.current), settled: true });
      } else {
        if (n.kind === 'cannotTranslate' && n.source) setPageSource(n.source); // this pair only: the chip stays so the reader can pick another
        say({ text: t(n.kind === 'needsIos18' ? 'browser.state.needsIos18' : 'browser.state.cannotTranslate') });
      }
    },
    [say, t, language],
  );

  // The translator below is rebuilt only for a new site, level or target, so it reaches onNote through
  // this ref: a language switch mid-page then words its notes in the new language, not the one it was built in.
  const onNoteRef = useRef(onNote);
  onNoteRef.current = onNote;
  const onRef = useRef(translationOn);
  onRef.current = translationOn;
  const translator = useMemo(
    () =>
      setup
        ? watched(refined, docUrl, createPageTranslator({
            target,
            appLanguage,
            enabled: true,
            isOn: () => onRef.current,
            articleUrl: p.url,
            sourceHint: p.sourceLanguage,
            mode: effectiveMode,
            onNote: (n) => onNoteRef.current(n),
          }))
        : undefined,
    // A new target is read live by the view; a new container, level or key remounts it.
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [setup?.container, setup?.consent, viewKey, target, effectiveMode],
  );
  // On/off keeps the translator: the page is not asked about again when it comes back on, and a new one would
  // know nothing of it and leave the rest of the page original.
  const translation = useMemo(() => translator && { ...translator, enabled: translationOn }, [translator, translationOn]);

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

  // One back for the bar's button, the edge swipe and Android's back (owner): an open panel first,
  // then the page's own history, then out of the browser.
  const back = useCallback(() => {
    if (latest.current.panel) {
      if (latest.current.panel === 'ask') declinedPage.current = pageKey(navRef.current.url);
      setPanel(null);
    } else if (navRef.current.canGoBack) view.current?.goBack();
    else router.back();
  }, []);

  useEffect(() => {
    const sub = BackHandler.addEventListener('hardwareBackPress', () => {
      back();
      return true;
    });
    return () => sub.remove();
  }, [back]);

  // Runs once, when the screen goes away.
  useEffect(
    () => () => {
      if (timer.current) clearTimeout(timer.current);
      endPageTranslation();
      clearResume().catch(() => {});
      const kind = latest.current.setup?.kind;
      void (async () => {
        try {
          await settleOnClose({ siteKey, publicationName: p.publicationName, starred: useStarredPublicationsStore.getState().names, kind }).catch(() => {});
          if (wipeOnClose.current) {
            await wipeSite(siteKey);
            await dropVisit(siteKey);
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

  const proceed = useCallback(
    async (e: ExternalRequest) => {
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
        await saveResume({ url: navRef.current.url, siteKey, publicationName: p.publicationName ?? null, at: Date.now(), purpose: p.purpose === 'subscribe' ? 'subscribe' : 'read' }).catch(() => {});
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

  // A tap goes through; anything the page did on its own (an older binary reports no gesture) is asked in the top bar.
  const onExternalUrl = useCallback(
    (e: ExternalRequest) => {
      if (neverOpens(e.url)) return;
      if (e.userGesture === true || !useBrowserSettingsStore.getState().protections.askBeforeOpen) return void proceed(e);
      if (declinedPage.current === pageKey(navRef.current.url)) return;
      setAsk({ req: e, target: askTarget(e.url, e.reason) });
      setMenuLevel('main');
      setPanel('ask');
    },
    [proceed],
  );
  const answerAsk = useCallback(
    (open: boolean) => {
      const a = askRef.current;
      if (!open) declinedPage.current = pageKey(navRef.current.url);
      setPanel(null);
      setAsk(null);
      if (open && a) void proceed(a.req);
    },
    [proceed],
  );

  // Remount on the current page: the translator asks for the pack again from scratch.
  const remountPage = useCallback(() => {
    missingPack.current = null;
    statusKind.current = null;
    setStatusVisible(false);
    // Getting a language means the reader wants it: undo an earlier Original.
    offUrl.current = null;
    setTranslationOn(true);
    bumpPageEpoch();
    setCover(0);
    setStartUrl(navRef.current.url);
    setViewKey((k) => k + 1);
  }, []);

  remountRef.current = remountPage;
  targetRef.current = target;
  useEffect(
    () =>
      useLanguageModels.subscribe(() => {
        const a = afterModels.current;
        if (!a || !a.codes.every(Boolean) || !modelsOnPhone(a.codes as string[])) return;
        afterModels.current = null;
        a.run();
      }),
    [],
  );

  const getLanguage = useCallback(async () => {
    const pair = missingPack.current;
    if (!pair) return;
    let ok = false;
    try {
      ok = await preparePageLanguage(pair.source, pair.target);
    } catch {}
    if (!ok) return say({ text: t('browser.state.cannotTranslate') });
    remountPage();
  }, [say, t, remountPage]);

  const closePanel = useCallback(() => setPanel(null), []);
  /** The same button closes its own panel; the other button swaps to its panel. */
  const togglePanel = useCallback((which: Exclude<Panel, null>) => {
    setMenuLevel('main');
    setPanel((cur) => (cur === which ? null : which));
  }, []);
  const closeThen = useCallback((f: () => void) => {
    setPanel(null);
    f();
  }, []);

  // The panel's rows: only what this phone can translate this page into, read each time it opens.
  useEffect(() => {
    if (panel !== 'lang' || !pageSource) return;
    let alive = true;
    pageLanguageOptions(pageSource, appLanguage, cloud).then((o) => alive && setOptions(o), () => alive && setOptions([]));
    return () => {
      alive = false;
    };
  }, [panel, pageSource, appLanguage, cloud]);

  const native = useCallback((code: string) => getNativeLanguageName(code) ?? code, []);

  const pickLanguage = useCallback(
    async (code: string | 'original') => {
      setPanel(null);
      if (getting) return;
      afterModels.current = null; // a new pick replaces any earlier one still waiting for its models
      if (code === 'original') {
        offUrl.current = navRef.current.url;
        setTranslationOn(false);
        return;
      }
      const opt = options.find((o) => o.code === code);
      const switchTo = () => {
        // A new target replaces the pack-missing line, and its Get no longer applies.
        missingPack.current = null;
        if (statusKind.current === 'keep' && status?.action === 'get') {
          statusKind.current = null;
          setStatusVisible(false);
        }
        offUrl.current = null;
        setChosen(code);
        setTranslationOn(true);
      };
      if (cloud || opt?.installed || !pageSource) return switchTo();
      // Not on the phone. ML Kit downloads it and switches; on Apple's path this tap is the only way to its sheet.
      setGetting(code);
      const mlkit = usesMlKit(appLanguage) && mlkitAvailable();
      if (!mlkit) say({ text: t('browser.lang.getting', { language: native(code) }) }, true, 'keep');
      let ok = false;
      try {
        if (mlkit) {
          const pair = [mlkitCodeOf(pageSource), mlkitCodeOf(code)];
          ok = pair.every(Boolean) && (await getModels(pair as string[]));
        } else ok = await preparePageLanguage(pageSource, code);
      } catch {}
      setGetting(null);
      const landed = () => {
        // The target did not change (the app language was the missing pack): remount to translate.
        if (code === target) remountPage();
        else {
          statusKind.current = null;
          setStatusVisible(false);
          switchTo();
        }
      };
      if (ok) landed();
      else if (!mlkit) say({ text: t('browser.lang.getFailed', { language: native(code) }) });
      else afterModels.current = { codes: [mlkitCodeOf(pageSource), mlkitCodeOf(code)], run: landed };
    },
    [getting, options, pageSource, say, t, native, target, status, remountPage, appLanguage, cloud],
  );

  // The view reports load progress through onNavigation: a tick that changes nothing must not re-render the screen.
  const onNavigation = useCallback((e: { url: string; canGoBack: boolean; canGoForward: boolean; loading?: boolean; progress?: number }) => {
    const { progress = 0 } = e;
    const a = about.current;
    if (a && !a.settled) about.current = { page: pageKey(e.url), settled: e.loading === false && progress === 1 };
    else if (a && e.url && pageKey(e.url) !== a.page) closeStatus();
    setCover((c) => (c === null || progress > FIRST_LAYOUT_PROGRESS ? null : progress));
    const prev = navRef.current;
    if (prev.url === e.url && prev.canGoBack === e.canGoBack && prev.canGoForward === e.canGoForward) return;
    navRef.current = { url: e.url, canGoBack: e.canGoBack, canGoForward: e.canGoForward };
    if (pageKey(prev.url) !== pageKey(e.url)) {
      setPageSource(null);
      setTstate(null); // the old page's state would keep the chip lit with no language to list
      announced.current = new Set(); // each state is said once per page
      scanned.current = new Set();
      lastState.current = null;
      refined.current = false;
      setScan(null);
      afterModels.current = null; // a retry for the old page must not reload this one
    }
    setNav(navRef.current);
    if (pageKey(prev.url) !== pageKey(e.url)) {
      setAsk(null);
      declinedPage.current = null;
      setPanel((cur) => (cur === 'ask' ? null : cur));
    }
    // Original holds for the page it was picked on; the next page translates again.
    if (offUrl.current && pageKey(offUrl.current) !== pageKey(e.url)) {
      offUrl.current = null;
      setTranslationOn(true);
    }
  }, [closeStatus]);
  const covered = cover !== null && !!setup;
  useEffect(() => {
    if (!covered) return;
    const max = setTimeout(() => setCover(null), COVER_MAX_MS);
    return () => clearTimeout(max);
  }, [covered, viewKey]);
  const reload = useCallback(() => view.current?.reload(), []);
  // iOS rejects with the address in its text, so it must not go unhandled.
  const openExternal = useCallback(() => void Linking.openURL(navRef.current.url).catch(() => {}), []);
  const share = useCallback(() => void Share.share({ message: appendReferrer(stripReferrer(navRef.current.url), 'share') }), []);
  const deleteSiteData = useCallback(() => {
    wipeOnClose.current = true;
    router.back();
  }, []);
  const toggleLang = useCallback(() => togglePanel('lang'), [togglePanel]);
  const toggleMenu = useCallback(() => togglePanel('menu'), [togglePanel]);
  const toggleInfo = useCallback(() => togglePanel('info'), [togglePanel]);
  const onPick = useCallback((c: string) => void pickLanguage(c), [pickLanguage]);

  const setSiteCookieMode = useCallback(
    async (mode: CookieMode | null) => {
      await saveSiteMode(siteKey, mode);
      const def = useBrowserSettingsStore.getState().cookieMode;
      // The view remounts for the new level: restart it on the page the reader is on.
      if ((mode ?? def) !== latest.current.setup?.consent) setCover(0);
      setStartUrl(navRef.current.url);
      setSetup((s) => (s ? { ...s, consent: mode ?? def, override: mode } : s));
      setPanel(null);
    },
    [siteKey],
  );

  // shortcut: a mapped name is stored normalized, so it is shown title-cased ("Bbc News"); keep the display name in the map if that matters.
  const keptName = p.publicationName || (setup?.keptBy ?? '').replace(/(^|\s)\S/g, (c) => c.toUpperCase());
  const subscribed = ctx?.subscribedPublications?.has(normPublicationName(keptName) ?? '') ?? false;
  const shared = !capabilities().siteContainers;
  const keptShown = useDisplayPublication(keptName);
  const storageLine = shared
    ? t('browser.menu.shared')
    : setup?.kind === 'kept' && keptName
      ? t(subscribed ? 'browser.menu.keptSubscribed' : 'browser.menu.keptPreferred', { publication: keptShown })
      : t(setup?.kind === 'ephemeral' ? 'browser.menu.cleared' : 'browser.settings.keepNote');

  // The chip: only once the page's language is known, and never on a phone that cannot translate.
  const translatedTo = tstate && (tstate.state === 'done' || tstate.state === 'translating' || tstate.state === 'refining') ? tstate.target : null;
  const canTranslate = cloud || (deviceCanTranslate() && canTranslateIntoLanguage(appLanguage));
  const chipOn = !!translation && canTranslate && !!(pageSource || getting || translatedTo);
  const chipMode = (getting ? 'getting' : translatedTo ? 'translated' : 'original') as 'getting' | 'translated' | 'original';
  const chipName = native(getting ?? translatedTo ?? pageSource ?? '');
  const chipPageName = native(pageSource ?? '');
  const chip = useMemo(
    () => (chipOn ? { mode: chipMode, name: chipName, current: translatedTo, pageName: chipPageName, engine: phoneOnly ? ('device' as const) : engine } : null),
    [chipOn, chipMode, chipName, translatedTo, chipPageName, engine, phoneOnly],
  );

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
    /** What the bar says beside the chip while the page is translated or the cloud refines it. */
    working: chip && (tstate?.state === 'translating' || tstate?.state === 'refining') ? (tstate.state as 'translating' | 'refining') : null,
    panel,
    ask: ask?.target ?? null,
    answerAsk,
    menuLevel,
    setMenuLevel,
    storageLine,
    back,
    toggleLang,
    toggleMenu,
    toggleInfo,
    /** Whether this page's text was sent to the cloud, for the info card. */
    engine,
    /** The page's own language named in the app language, for the info card's title. */
    infoSource: pageSource ? language(pageSource) : '',
    onPick,
    closePanel,
    closeThen,
    options,
    pickLanguage,
    getting,
    chip,
    setSiteCookieMode,
    cookieOverride: setup?.override ?? null,
    onNavigation,
    scan,
    endScan,
    cover,
    onTranslationState: (e: { state: string; source?: string; target?: string }) => {
      if (e.source) setPageSource(e.source);
      const step = scanStep(lastState.current, e.state, refined.current, scanned.current);
      lastState.current = e.state;
      if (step) {
        scanned.current.add(step);
        setScan((cur) => ({ direction: step, id: (cur?.id ?? 0) + 1 }));
      }
      setTstate({ state: e.state, target: e.target ?? target });
      if ((e.state === 'translating' || e.state === 'refining') && !announced.current.has(e.state)) {
        announced.current.add(e.state);
        AccessibilityInfo.announceForAccessibility(e.state === 'translating' ? t('browser.state.translating', { language: language(e.target ?? target) }) : t('browser.bar.sharpening'));
      }
      // Translating is said in the top bar itself; only a failure takes the status line, never over a sticky one.
      if (e.state === 'error' && statusKind.current !== 'keep') say({ text: t('browser.state.cannotTranslate') });
    },
    onConsent: (e: { action: string; result: string }) => {
      if (e.result === 'done') say({ text: t(e.action === 'optIn' ? 'browser.state.cookiesAccepted' : 'browser.state.cookiesRejected') });
    },
    onPopupBlocked: () => say({ text: t('browser.state.popupBlocked') }),
    onLoadError: (e: { crashed: boolean }) => {
      setCover(null);
      if (e.crashed) reportBrowserFault(PAGE_CRASHED, { stage: 'page', crashes: ++crashes });
      // iOS puts the address back before it reports the error, so any other address after it is a new load. On
      // Android the failed load still reports its own address, until its finished event.
      say({ text: t('browser.state.loadError'), action: 'reload', label: t('browser.state.retry') }, true, 'keep', { page: pageKey(navRef.current.url), settled: Platform.OS === 'ios' });
    },
    onExternalUrl,
    viewKey,
    onStatusAction: () => {
      if (status?.action === 'get') return void getLanguage();
      view.current?.reload();
      closeStatus();
    },
    closeStatus,
    reload,
    openExternal,
    share,
    deleteSiteData,
  };
}

/**
 * Which scanner sweep a state change earns, if any: down when the page's first pass lands (translating
 * to refining, or straight to done with no drafts), up when refining ends with cloud text in. Each once
 * per page, so late hydration re-running a pass sweeps nothing.
 */
export function scanStep(prev: string | null, next: string, refinedAny: boolean, done: ReadonlySet<ScanDirection>): ScanDirection | null {
  if (prev === 'translating' && (next === 'refining' || next === 'done') && !done.has('down')) return 'down';
  if (prev === 'refining' && next === 'done' && refinedAny && !done.has('up')) return 'up';
  return null;
}

let crashes = 0; // pages given up on in this launch

/** The translator watched: which document it was asked about, and whether a refine brought any string back, which
 *  means the cloud's text landed on this page. */
function watched(refined: { current: boolean }, docUrl: { current: string }, t: TranslationOptions): TranslationOptions {
  const refine = t.refine;
  if (!refine) return t;
  return {
    ...t,
    resolveSource: (info) => {
      docUrl.current = info.url;
      return t.resolveSource(info);
    },
    refine: async (...args) => {
      const out = await refine(...args);
      if (out.some((x) => x != null)) refined.current = true;
      return out;
    },
  };
}
