// The one toast for every ML Kit model download: pages, the feed, a language pick, Page languages Get
// and Download all. Mounted once at the root, renders nothing itself. It reads the language-model store
// and keeps ONE card under one id: a single download names its language on the sweeping bar, Download
// all shows the count on a filling bar, and the end is a ready or a failed card. Swiping the card away
// only hides it: the download goes on and the next change may show it again.
import MeraToast from '@/components/custom/toast/MeraToast';
import { notifyAllLanguagesReady } from '@/lib/translation/notify-all-ready';
import { getAllModels, getModel, useLanguageModels, type ModelOutcome } from '@/lib/translation/language-models';
import { getLocalizedLanguageName } from '@/lib/algorithms/language-names';
import { resolveUiLocale } from '@/lib/translation-service';
import { close, isActive, show } from '@/lib/toast/toast-queue';
import { keepToastAcrossLanguageSwitch } from '@/lib/toast-manager';
import React, { useEffect, useRef } from 'react';
import { useTranslation } from 'react-i18next';
import { AppState } from 'react-native';

// Pinned: its text carries `lng: switchTo` on purpose, so a switch must not close it.
export const LANGUAGE_DOWNLOAD_TOAST_ID = keepToastAcrossLanguageSwitch('language-downloads');
const READY_MS = 2000;

/** The language a single download names: the one running, and English only when it is alone ('en' pivots every pair). */
export function shownCode(run: string[], current: string | null): string {
  const named = run.filter((c) => c !== 'en');
  return current && named.includes(current) ? current : (named[0] ?? 'en');
}

// Named in the language the toast is written in, never the endonym: a reader can't read a script they don't know.
const nameOf = (code: string, locale: string) => getLocalizedLanguageName(code, locale) ?? code;

// A language just picked is read in itself; every other download keeps the app language.
const useToastLng = (lng: string | null) => (lng ? (resolveUiLocale(lng) ?? undefined) : undefined);

function ProgressBody({ all }: { all: boolean }) {
  const { t, i18n } = useTranslation();
  const lng = useToastLng(useLanguageModels((s) => s.switchTo));
  const code = useLanguageModels((s) => shownCode(s.run, s.current));
  const done = useLanguageModels((s) => s.bulkCodes.filter((c) => s.states[c] === 'onPhone').length);
  const total = useLanguageModels((s) => s.bulkCodes.length);
  return all ? (
    <MeraToast tone="info" title={t('languageDownloads.gettingAll', { done, total, lng })} progress={total > 0 ? done / total : 0} progressTestID="language-downloads-progress" />
  ) : (
    <MeraToast tone="info" title={t('languageDownloads.getting', { language: nameOf(code, lng ?? i18n.language), lng })} progress progressTestID="language-downloads-progress" />
  );
}

function EndBody({ kind, code, codes, lng }: { kind: ModelOutcome['kind']; code: string | null; codes: string[]; lng: string | null }) {
  const { t, i18n } = useTranslation();
  // A failed run of a picked language is stamped before the switch is undone, so only a success speaks the target.
  const ui = useToastLng(kind === 'ready' || kind === 'allReady' ? lng : null);
  const language = nameOf(code ?? 'en', ui ?? i18n.language);
  if (kind === 'allReady') return <MeraToast tone="success" title={t('languageDownloads.allReady', { lng: ui })} />;
  if (kind === 'ready') return <MeraToast tone="success" title={t('languageDownloads.ready', { language, lng: ui })} />;
  const retry = () => (kind === 'allFailed' ? getAllModels() : codes.forEach((c) => void getModel(c, { urgent: true })));
  return (
    <MeraToast
      tone="error"
      title={t('languageDownloads.failed', { language, lng: ui })}
      actions={[{ label: t('browser.state.retry', { lng: ui }), onPress: retry, testID: 'language-downloads-retry' }]}
    />
  );
}

const showEnd = (kind: ModelOutcome['kind'], code: string | null, codes: string[] = [], lng: string | null = null) =>
  show({
    id: LANGUAGE_DOWNLOAD_TOAST_ID,
    duration: kind === 'ready' || kind === 'allReady' ? READY_MS : null,
    render: () => <EndBody kind={kind} code={code} codes={codes} lng={lng} />,
  });

export default function LanguageDownloadToast() {
  const bulk = useLanguageModels((s) => s.bulkCodes.length > 0);
  // From the run, which finishRun clears in the same block that emits the outcome: the close and the end card land in one flush.
  const getting = useLanguageModels((s) => s.run.length > 0);
  // Also re-evaluated as the count or the named language moves, so a swiped-away card may come back.
  const progressTick = useLanguageModels((s) => `${s.bulkCodes.filter((c) => s.states[c] === 'onPhone').length}:${shownCode(s.run, s.current)}`);
  const outcome = useLanguageModels((s) => s.outcome);
  const quiet = useLanguageModels((s) => s.quiet);
  const showing = useRef<'one' | 'all' | 'end' | null>(null);
  const lastSeq = useRef(outcome?.seq ?? 0);
  // Download all ended while the app was away and no notification went out: the toast waits for the return.
  const owed = useRef(false);

  useEffect(() => {
    const want = quiet ? null : bulk ? 'all' : getting ? 'one' : null;
    if (want) {
      if (showing.current !== want || !isActive(LANGUAGE_DOWNLOAD_TOAST_ID)) {
        show({ id: LANGUAGE_DOWNLOAD_TOAST_ID, duration: null, render: () => <ProgressBody all={want === 'all'} /> });
      }
      showing.current = want;
    } else if (showing.current && showing.current !== 'end') {
      close(LANGUAGE_DOWNLOAD_TOAST_ID);
      showing.current = null;
    }
  }, [bulk, getting, progressTick, quiet]);

  useEffect(() => {
    if (!outcome || outcome.seq === lastSeq.current) return;
    lastSeq.current = outcome.seq;
    if (quiet) return;
    // iOS reports 'inactive' under Control Center or a system alert, with the app still on screen.
    const away = AppState.currentState === 'background';
    if (outcome.kind === 'allReady' && away) {
      // shortcut: iOS may suspend the app before a long Download all ends; no more is promised, and it resumes at the next launch.
      void notifyAllLanguagesReady().then((posted) => (owed.current = !posted));
      return;
    }
    if (outcome.kind === 'ready' && away) return;
    showEnd(outcome.kind, outcome.code, outcome.codes, outcome.lng);
    showing.current = 'end';
  }, [outcome, quiet]);

  useEffect(() => {
    const sub = AppState.addEventListener('change', (next) => {
      if (next !== 'active' || !owed.current) return;
      owed.current = false;
      showEnd('allReady', null);
      showing.current = 'end';
    });
    return () => sub.remove();
  }, []);

  return null;
}
