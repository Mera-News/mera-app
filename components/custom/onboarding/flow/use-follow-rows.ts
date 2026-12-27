// The rows under a follow blank (the follow page and the story step): today's stories while it is empty;
// from 3 characters, at once, the reader's own words and the names today's headlines finish them with; about
// 500 ms after the last key (Return at once) Mera's versions join below: those with a headline on the phone
// behind them, then the ones Mera knows itself, each shortest first. A single match follows on the keyboard's tick.
import { useCallback, useEffect, useMemo, useState } from 'react';
import { Keyboard } from 'react-native';

import { useAppLanguage } from '@/lib/stores/app-language-store';

import { MATCH_MIN_CHARS, MATCH_PAUSE_MS, type PickRowItem } from '../parts/PickList';
import { countryEnglish } from './country-name';
import { completeFollow, followPool, namesFromPool, useOnboardingSuggest, type FollowSuggestion, type PoolHeadline, type StoredFollow } from './deps';
import { followTextKey as norm, lookupFollowCache, storeFollowCache } from './follow-cache';
import type { HotTopics } from './hot-topics';

export type FollowChoice = { label: string; search: string };

const NO_ROWS: { rows: FollowSuggestion[]; enough: boolean } = { rows: [], enough: false };

export function useFollowRows({
  country: code,
  value,
  open,
  stored,
  hotTopics,
  onPick,
}: {
  country: string | null;
  /** What is in the blank. */
  value: string;
  /** Whether typed words ask for matches at all (not once a pick is shown). */
  open: boolean;
  stored: readonly StoredFollow[];
  hotTopics: HotTopics | undefined;
  onPick: (choice: FollowChoice) => void;
}) {
  const country = useMemo(() => (code ? { code, name: countryEnglish(code) } : null), [code]);
  const text = value.trim();
  // Fetched as the page opens, so nothing typed here starts or shapes a request to the news server.
  const language = useAppLanguage();
  const [pool, setPool] = useState<readonly PoolHeadline[]>([]);
  useEffect(() => {
    if (!code) return undefined;
    let live = true;
    void followPool(code, language).then((headlines) => live && setPool(headlines ?? []));
    return () => {
      live = false;
    };
  }, [code, language]);
  // A story can be one or two characters ("F1"): handed in, the reader's own words are offered. No story
  // is a single Latin letter.
  const [short, setShort] = useState<string | null>(null);
  const handable = !!text && !/^\p{Script=Latin}$/u.test(text);
  const asShort = short === text && text.length < MATCH_MIN_CHARS;
  const matching = open && handable && (text.length >= MATCH_MIN_CHARS || asShort);

  // A newer ask cancels the one in flight, so only the latest answer shows.
  const [now, setNow] = useState<string | null>(null);
  const pickedKey = stored.map((p) => p.search ?? p.label).join('\n');
  const completeInput = useMemo(
    () => (country && matching ? { typed: text, country, picked: pickedKey ? pickedKey.split('\n') : [] } : null),
    [country, matching, text, pickedKey],
  );
  // By label and by search: a story's name in the reader's language is not the same words twice.
  const followedKey = stored.flatMap((s) => [norm(s.label), norm(s.search ?? '')]).join('\n');
  const followed = useMemo(() => new Set(followedKey.split('\n')), [followedKey]);
  // Continuing a cached query ("bad" -> "bad bunny") reuses its still-matching rows and
  // asks nothing; a new direction, or too few rows left, reaches the model.
  const cached = useMemo(() => (matching && code ? lookupFollowCache(`${code}|${language}`, text, followed) : NO_ROWS), [matching, code, language, text, followed]);
  const runWithCache = useCallback(
    async (input: Parameters<typeof completeFollow>[0], opts: Parameters<typeof completeFollow>[1]) => {
      const result = await completeFollow(input, opts);
      if (result) storeFollowCache(`${input.country.code}|${opts.language}`, input.typed, result.filter((r) => !r.own));
      return result;
    },
    [],
  );
  const completions = useOnboardingSuggest(runWithCache, cached.enough ? null : completeInput, {
    minChars: MATCH_MIN_CHARS,
    debounceMs: now === text ? 0 : MATCH_PAUSE_MS,
  });

  // The reader's own words first and the headlines' own names, both at once; Mera's rows join under them, so
  // nothing on screen moves. A Mera row with the same words takes the own row's place on top.
  const names = useMemo(() => (matching ? namesFromPool(text, pool) : []), [matching, text, pool]);
  const same = (r: FollowSuggestion) => norm(r.label) === norm(text);
  const known = (r: FollowSuggestion) => Number('known' in r);
  const ordered = (list: readonly FollowSuggestion[]) => [...list].sort((a, b) => known(a) - known(b) || a.label.length - b.label.length);
  const fresh = cached.enough ? [] : (completions.data ?? []).filter((r) => !r.own && !cached.rows.some((c) => norm(c.label) === norm(r.label) || norm(c.search) === norm(r.search)));
  // The cached rows are on screen while Mera is asked again: they keep their places, with or without her answer.
  const meraRows = [...ordered(cached.rows), ...ordered(fresh)].filter((r) => !names.some((n) => norm(n.label) === norm(r.label)));
  const loading = cached.enough ? false : completions.loading;
  const at = meraRows.findIndex(same);
  const [top] = at < 0 ? [null] : meraRows.splice(at, 1);
  const rows: PickRowItem[] = [
    ...(top ? [] : [{ key: 'own', label: text, onPress: () => onPick({ label: text, search: text }), testID: 'onboarding-follow-pick-own' }]),
    ...[...(top ? [top] : []), ...names, ...meraRows].map((r, i) => ({
      key: `mera-${i}`,
      label: r.label,
      fromMera: true,
      onPress: () => onPick({ label: r.label, search: r.search }),
      testID: `onboarding-follow-pick-${i}`,
    })),
  ];

  // One match is only the reader's own words: the keyboard's tick follows it, once Mera has answered.
  // Not a short one: its row is shown to be tapped.
  const single = matching && !asShort && !loading && rows.length === 1;
  useEffect(() => {
    if (now === null || now !== text || loading) return;
    setNow(null);
    if (single) rows[0].onPress();
  });

  // The empty blank: today's hottest stories, minus what the reader already follows.
  const hotRows: PickRowItem[] = (hotTopics?.rows ?? [])
    .filter((r) => !followed.has(norm(r.label)) && !followed.has(norm(r.search)))
    .map((r, i) => ({
      key: `hot-${i}`,
      label: r.label,
      fromMera: true,
      onPress: () => onPick({ label: r.label, search: r.search }),
      testID: `onboarding-follow-hot-${i}`,
    }));

  return {
    hotRows,
    rows,
    loading,
    /** The typed list is on screen. */
    matching,
    /** Return or the check would do something. */
    ready: handable,
    /** The blank changed: a Return still waiting for its answer is off. */
    edited: () => {
      setNow(null);
      setShort(null);
    },
    submit: () => {
      if (text.length < MATCH_MIN_CHARS) setShort(text);
      else setNow(text);
      Keyboard.dismiss();
    },
  };
}
