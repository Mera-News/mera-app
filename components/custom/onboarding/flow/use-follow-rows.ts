// The rows under a follow blank (the follow page and the story step): today's stories while it is empty;
// from 3 characters, about 500 ms after the last key (Return at once), the reader's own words first and
// Mera's versions shortest first. A single match follows on the keyboard's tick.
import { useCallback, useEffect, useMemo, useState } from 'react';
import { Keyboard } from 'react-native';

import { MATCH_MIN_CHARS, MATCH_PAUSE_MS, type PickRowItem } from '../parts/PickList';
import { countryEnglish } from './country-name';
import { completeFollow, useOnboardingSuggest, type FollowSuggestion, type StoredFollow } from './deps';
import { lookupFollowCache, storeFollowCache } from './follow-cache';
import type { HotTopics } from './hot-topics';
import { useKeyboardHeight } from './use-keyboard-up';

export type FollowChoice = { label: string; search: string };

const norm = (s: string) => s.trim().toLowerCase().replace(/\s+/g, ' ');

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
  // Continuing a cached query ("bad" -> "bad bunny") reuses its still-matching rows and
  // asks nothing; only a new direction reaches the model.
  const cacheHit = useMemo(() => (matching ? lookupFollowCache(text) : null), [matching, text]);
  const runWithCache = useCallback(
    async (input: Parameters<typeof completeFollow>[0], opts: Parameters<typeof completeFollow>[1]) => {
      const result = await completeFollow(input, opts);
      if (result) storeFollowCache(input.typed, result.filter((r) => !r.own));
      return result;
    },
    [],
  );
  const completions = useOnboardingSuggest(runWithCache, cacheHit ? null : completeInput, {
    minChars: MATCH_MIN_CHARS,
    debounceMs: now === text ? 0 : MATCH_PAUSE_MS,
  });

  // Once Mera has answered (or failed): the reader's own words first, then Mera's rows shortest first; a Mera
  // row with the same words takes the own row's place on top. Nothing tappable before the answer is in.
  const same = (r: FollowSuggestion) => norm(r.label) === norm(text);
  const meraRows: FollowSuggestion[] = (cacheHit ?? (completions.data ?? []).filter((r) => !r.own))
    .slice()
    .sort((a, b) => Number(same(b)) - Number(same(a)) || a.label.length - b.label.length);
  const loading = cacheHit ? false : completions.loading;
  const ownTaken = meraRows.some(same);
  const rows: PickRowItem[] = [
    ...(ownTaken || loading
      ? []
      : [{ key: 'own', label: text, onPress: () => onPick({ label: text, search: text }), testID: 'onboarding-follow-pick-own' }]),
    ...meraRows.map((r, i) => ({
      key: `mera-${i}`,
      label: r.label,
      fromMera: true,
      onPress: () => onPick({ label: r.label, search: r.search }),
      testID: `onboarding-follow-pick-${i}`,
    })),
  ];

  // The keyboard itself, not focus: Android's system Back closes it and leaves the field focused.
  const keyboardUp = useKeyboardHeight() > 0;
  // One match is only the reader's own words: the keyboard's tick follows it, once Mera has answered.
  // Not a short one: its row is shown to be tapped.
  const single = matching && !asShort && !loading && rows.length === 1;
  useEffect(() => {
    if (now === null || now !== text || loading) return;
    setNow(null);
    if (single) rows[0].onPress();
  });

  // The empty blank: today's hottest stories, minus what the reader already follows. The search too: a
  // story's name in the reader's language is not the same words twice.
  const followed = new Set(stored.flatMap((s) => [norm(s.label), norm(s.search ?? '')]));
  const hotRows: PickRowItem[] = (hotTopics?.rows ?? [])
    .filter((r) => !followed.has(norm(r.label)) && !followed.has(norm(r.search)))
    .map((r, i) => ({
      key: `hot-${i}`,
      label: r.label,
      fromMera: !!hotTopics?.fromMera,
      onPress: () => onPick({ label: r.label, search: r.search }),
      testID: `onboarding-follow-hot-${i}`,
    }));

  return {
    hotRows,
    rows,
    loading,
    matching,
    /** Return or the check would do something. */
    ready: handable,
    /** The typed list is on screen: a lone match stays hidden while the keyboard is up. */
    showMatches: matching && !(single && keyboardUp),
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
