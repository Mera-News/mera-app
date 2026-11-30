// Step 3, facts (boards 12 to 14). Four phases:
//   place   "In the Netherlands, I live in ___": the place search answers first, then Mera's places
//           (neighbourhoods and local names, with her mark), then "All of <city>". A row picked from
//           the list saves at once.
//   pick    after the arrow on typed text: "Which one do you mean?" / "Which one fits you best?",
//           up to three clean versions and "Keep as I wrote it". One tap saves (decision 5). Skipped,
//           saving as written, when Mera is unreachable or has nothing.
//   topics  "You just created your first fact!" with the fact's topic chips, then the arrow.
//   more    "I ___" with a rotating hint; each fact clears the top back to this line, and the flow's
//           counter and Next do the rest (3 facts, the place fact counted).
// Stored statements are English, as matching runs in English (decision 6); "Keep as I wrote it"
// stores the sentence exactly as the reader sees it. Codes and map position never come from here:
// the place fact's location row comes from the geo sweep (decision 7).
import { MaterialIcons } from '@expo/vector-icons';
import React, { useEffect, useMemo, useRef, useState } from 'react';
import { Pressable, StyleSheet, Text, View } from 'react-native';
import { useTranslation } from 'react-i18next';

import MeraLogo from '@/components/custom/MeraLogo';
import { DECORATIVE_ICON_A11Y } from '@/components/custom/decorative-icon';
import { observeFacts } from '@/lib/database/services/fact-service';
import type { Place as SearchPlace } from '@/lib/generated/graphql-types';
import logger from '@/lib/logger';
import { CANONICAL_LOCATION_KEY } from '@/lib/mera-harness/core/combined-fact';
import { useMotionAllowed } from '@/lib/motion-gate';
import { searchPlaces } from '@/lib/place-service';
import { useAppLanguage } from '@/lib/stores/app-language-store';
import { useColors } from '@/lib/theme/tokens';
import { toastManager } from '@/lib/toast-manager';

import { useCloseOnBack } from '../flow/back';
import { countryEnglish, countryInSentence } from '../flow/country-name';
import {
  cleanFact,
  saveOnboardingFact,
  suggestFactHints,
  suggestPlaces,
  useOnboardingModelReach,
  useOnboardingSuggest,
  type MeraPlace,
} from '../flow/deps';
import { useOnboardingDirection } from '../flow/direction';
import type { StepProps } from '../flow/step-props';
import BlankSentence, { BLANK_TOKEN } from '../parts/BlankSentence';
import MeraLine from '../parts/MeraLine';
import PickRightOne, { type PickRow } from '../parts/PickRightOne';
import RoundButton from '../parts/RoundButton';
import TopicSuggestions from '../parts/TopicSuggestions';

const PLACE_SEARCH_DEBOUNCE_MS = 300;
const HINT_ROTATE_MS = 3500;

type Phase = 'place' | 'pick' | 'topics' | 'more';
type Saved = { statement: string; place?: true; skillId?: string; display: string };
interface PickState {
  kind: 'place' | 'fact';
  typed: string;
  loading: boolean;
  rows: (PickRow & { save: Saved })[];
}

/** The sentence with the reader's words in the blank: what "Keep as I wrote it" stores. */
export function fillBlank(template: string, typed: string): string {
  return template.includes(BLANK_TOKEN)
    ? template.replace(BLANK_TOKEN, typed.trim())
    : `${template} ${typed.trim()}`;
}

const norm = (s: string) => s.trim().toLocaleLowerCase();

/** A place-search row as an English statement: city, region, country. */
function searchPlaceSave(place: SearchPlace, countryName: string, display: string): Saved {
  const where = [place.city, place.region, countryName].filter(Boolean).join(', ');
  return { statement: `I live in ${where}`, place: true, display };
}

function meraPlaceSave(place: MeraPlace, countryName: string): Saved {
  return { statement: `I live in ${place.name}, ${countryName}`, place: true, display: place.name };
}

export default function FactsStep({ counts, news }: StepProps) {
  const { t } = useTranslation();
  const colors = useColors();
  const dir = useOnboardingDirection();
  const language = useAppLanguage();
  const reach = useOnboardingModelReach();
  const debounceMs = reach === 'device' ? 900 : 500;
  const country = counts.country ?? '';
  const countryName = country ? countryEnglish(country) : '';
  const modelCountry = useMemo(
    () => (country ? { code: country, name: countryName } : null),
    [country, countryName],
  );
  const placeTemplate = t('onboarding.v2.facts.placeSentence', {
    country: country ? countryInSentence(country, language) : '',
  });
  const factTemplate = t('onboarding.v2.facts.sentence');

  // ── Phase ──────────────────────────────────────────────────────────────
  const [hasPlace, setHasPlace] = useState<boolean | null>(null);
  const [phase, setPhase] = useState<Phase | null>(null);
  useEffect(() => {
    const sub = observeFacts().subscribe((facts) =>
      setHasPlace(facts.some((f) => f.questionnaireAttribute === CANONICAL_LOCATION_KEY)),
    );
    return () => sub.unsubscribe();
  }, []);
  useEffect(() => {
    if (phase === null && hasPlace !== null) setPhase(hasPlace ? 'more' : 'place');
  }, [phase, hasPlace]);

  const [typed, setTyped] = useState('');
  const [pick, setPick] = useState<PickState | null>(null);
  const [saving, setSaving] = useState(false);
  const [firstFact, setFirstFact] = useState<{ id: string; display: string } | null>(null);
  const abortRef = useRef<AbortController | null>(null);

  const closePick = () => {
    abortRef.current?.abort();
    setPick(null);
    setPhase((p) => (p === 'pick' ? (hasPlace ? 'more' : 'place') : p));
  };
  useCloseOnBack(pick !== null, closePick);
  useEffect(() => () => abortRef.current?.abort(), []);

  const save = async (s: Saved) => {
    if (saving) return;
    setSaving(true);
    try {
      const { factId } = await saveOnboardingFact(
        s.statement,
        s.place ? { place: true } : s.skillId ? { skillId: s.skillId } : {},
      );
      setTyped('');
      setPick(null);
      if (s.place) {
        setFirstFact({ id: factId, display: s.display });
        setPhase('topics');
      } else {
        setPhase('more');
      }
    } catch (error) {
      logger.warn('[onboarding] fact not saved', { error: String(error) });
      toastManager.showError(t('onboarding.v2.facts.saveFailed'), '');
    } finally {
      setSaving(false);
    }
  };

  // ── Place search and Mera's places (phase place) ──────────────────────
  // Kept through the place pick view: its rows are these same results.
  const placeQuery = phase === 'place' || pick?.kind === 'place' ? typed.trim() : '';
  const [placeHits, setPlaceHits] = useState<SearchPlace[]>([]);
  const [placeOffline, setPlaceOffline] = useState(false);
  useEffect(() => {
    if (placeQuery.length < 2) {
      setPlaceHits([]);
      return;
    }
    let stale = false;
    const id = setTimeout(async () => {
      const result = await searchPlaces(placeQuery);
      if (stale) return;
      setPlaceOffline(!result.ok);
      setPlaceHits(
        result.ok
          ? result.places.filter((p) => p.countryCode.toUpperCase() === country.toUpperCase())
          : [],
      );
    }, PLACE_SEARCH_DEBOUNCE_MS);
    return () => {
      stale = true;
      clearTimeout(id);
    };
  }, [placeQuery, country]);
  // Inputs keep their identity between renders, so the hook's debounce restarts only on new text.
  const placeInput = useMemo(
    () =>
      placeQuery.length >= 2 && modelCountry ? { typed: placeQuery, country: modelCountry } : null,
    [placeQuery, modelCountry],
  );
  const meraPlaces = useOnboardingSuggest(suggestPlaces, placeInput, { debounceMs, minChars: 2 });
  const allOf = placeHits.find((p) => norm(p.city) === norm(placeQuery));

  const placeRows: (PickRow & { save: Saved })[] = [
    ...placeHits
      .filter((p) => p !== allOf)
      .map((p) => ({
        key: `place-${p._id}`,
        title: p.city,
        detail: p.region ?? undefined,
        save: searchPlaceSave(p, countryName, p.city),
      })),
    ...(meraPlaces.data ?? []).map((p, i) => ({
      key: `mera-${i}`,
      title: p.name,
      detail: p.kind,
      fromMera: true,
      save: meraPlaceSave(p, countryName),
    })),
    ...(allOf
      ? [
          {
            key: 'all-of',
            title: t('onboarding.v2.facts.allOf', { city: allOf.city }),
            detail: allOf.region ?? undefined,
            save: searchPlaceSave(allOf, countryName, allOf.city),
          },
        ]
      : []),
  ];

  const submitPlace = () => {
    const text = typed.trim();
    if (!text) return;
    const asWritten: Saved = {
      statement: fillBlank(placeTemplate, text),
      place: true,
      display: text,
    };
    const rows = placeRows.filter((r) => r.key !== 'all-of').slice(0, 3);
    const meraPending = meraPlaces.loading && reach !== 'none';
    if (rows.length === 0 && !meraPending) {
      void save(asWritten);
      return;
    }
    setPick({ kind: 'place', typed: text, loading: meraPending && rows.length === 0, rows });
    setPhase('pick');
  };
  // Mera's places landing while the pick view waits on them.
  useEffect(() => {
    if (pick?.kind !== 'place' || !pick.loading || meraPlaces.loading) return;
    const rows = placeRows.filter((r) => r.key !== 'all-of').slice(0, 3);
    if (rows.length === 0)
      void save({
        statement: fillBlank(placeTemplate, pick.typed),
        place: true,
        display: pick.typed,
      });
    else setPick({ ...pick, loading: false, rows });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [pick, meraPlaces.loading]);

  // ── Further facts (phase more) ─────────────────────────────────────────
  const hintInput = useMemo(
    () => (phase === 'more' && modelCountry ? { country: modelCountry } : null),
    [phase, modelCountry],
  );
  const hints = useOnboardingSuggest(suggestFactHints, hintInput, { debounceMs: 0, minChars: 0 });
  const hint = useRotatingHint(hints.data, typed.length === 0);

  const submitFact = async () => {
    const text = typed.trim();
    if (!text || saving) return;
    const asWritten: Saved = { statement: fillBlank(factTemplate, text), display: text };
    if (reach === 'none') {
      void save(asWritten);
      return;
    }
    abortRef.current?.abort();
    const controller = new AbortController();
    abortRef.current = controller;
    setPick({ kind: 'fact', typed: text, loading: true, rows: [] });
    setPhase('pick');
    const versions = modelCountry
      ? await cleanFact(
          { typed: text, country: modelCountry },
          { language, signal: controller.signal },
        ).catch(() => null)
      : null;
    if (controller.signal.aborted) return;
    if (!versions?.length) {
      void save(asWritten);
      return;
    }
    setPick({
      kind: 'fact',
      typed: text,
      loading: false,
      rows: versions.slice(0, 3).map((v, i) => ({
        key: `fact-${i}`,
        title: v.display,
        fromMera: true,
        save: { statement: v.statement, skillId: v.skillId, display: v.display },
      })),
    });
  };

  if (phase === null) return null;

  if (phase === 'pick' && pick) {
    const keep: Saved =
      pick.kind === 'place'
        ? { statement: fillBlank(placeTemplate, pick.typed), place: true, display: pick.typed }
        : { statement: fillBlank(factTemplate, pick.typed), display: pick.typed };
    return (
      <PickRightOne
        question={t(
          pick.kind === 'place'
            ? 'onboarding.v2.facts.whichPlace'
            : 'onboarding.v2.facts.whichFact',
        )}
        typed={pick.typed}
        rows={pick.rows}
        loading={pick.loading}
        saving={saving}
        onPick={(row) => void save((row as PickRow & { save: Saved }).save)}
        onKeep={() => void save(keep)}
      />
    );
  }

  if (phase === 'topics') {
    return (
      <View style={styles.root} testID="onboarding-facts-topics">
        <MeraLine text={t('onboarding.v2.facts.firstFact')} working={news.anyLoading} />
        <Text style={[styles.statement, { color: colors.ink }, dir.text]}>
          {firstFact ? fillBlank(placeTemplate, firstFact.display) : ''}
        </Text>
        <TopicSuggestions factId={firstFact?.id ?? null} />
        <View style={[styles.end, { flexDirection: dir.row }]}>
          <RoundButton
            enabled
            onPress={() => setPhase('more')}
            label={t('onboarding.v2.top.next')}
            testID="onboarding-topics-done"
          />
        </View>
      </View>
    );
  }

  if (phase === 'place') {
    const showRows = placeQuery.length >= 2;
    return (
      <View style={styles.root} testID="onboarding-facts-place">
        <MeraLine
          text={t('onboarding.v2.facts.placeMera')}
          show={!typed}
          working={news.anyLoading}
        />
        <BlankSentence
          template={placeTemplate}
          value={typed}
          onChangeText={setTyped}
          fieldLabel={t('onboarding.v2.facts.placeField')}
          autoCapitalize="words"
          returnKeyType="done"
          onSubmitEditing={submitPlace}
          submit={{
            onPress: submitPlace,
            enabled: typed.trim().length > 0 && !saving,
            label: t('onboarding.v2.top.next'),
          }}
          testID="onboarding-place"
        />
        {placeOffline && showRows ? (
          <Text style={[styles.faint, { color: colors.ink3 }, dir.text]}>
            {t('onboarding.v2.facts.placeOffline')}
          </Text>
        ) : null}
        {showRows ? (
          <View style={styles.rows}>
            {placeRows.map((row) => (
              <SuggestionRow
                key={row.key}
                row={row}
                disabled={saving}
                onPress={() => void save(row.save)}
              />
            ))}
          </View>
        ) : null}
      </View>
    );
  }

  // phase === 'more'
  return (
    <View style={styles.root} testID="onboarding-facts-more">
      <MeraLine text={t('onboarding.v2.facts.moreMera')} show={!typed} working={news.anyLoading} />
      <BlankSentence
        template={factTemplate}
        value={typed}
        onChangeText={setTyped}
        fieldLabel={t('onboarding.v2.facts.field')}
        hint={hint}
        returnKeyType="done"
        onSubmitEditing={() => void submitFact()}
        submit={{
          onPress: () => void submitFact(),
          enabled: typed.trim().length > 0 && !saving,
          label: t('onboarding.v2.facts.add'),
          icon: 'arrow-upward',
        }}
        testID="onboarding-fact"
      />
    </View>
  );
}

/** One live suggestion under the place sentence: Mera's rows carry her mark. */
function SuggestionRow({
  row,
  disabled,
  onPress,
}: {
  row: PickRow;
  disabled: boolean;
  onPress: () => void;
}) {
  const { t } = useTranslation();
  const colors = useColors();
  const dir = useOnboardingDirection();
  return (
    <Pressable
      onPress={onPress}
      disabled={disabled}
      accessibilityRole="button"
      accessibilityLabel={[
        row.title,
        row.detail,
        row.fromMera ? t('onboarding.v2.facts.suggestedByMera') : null,
      ]
        .filter(Boolean)
        .join(', ')}
      style={[styles.suggestion, { flexDirection: dir.row, borderBottomColor: colors.line }]}
      testID={`onboarding-place-${row.key}`}
    >
      <View {...DECORATIVE_ICON_A11Y} style={styles.suggestionMark}>
        {row.fromMera ? (
          <MeraLogo size={16} />
        ) : (
          <MaterialIcons name="place" size={18} color={colors.ink3} />
        )}
      </View>
      <View style={styles.flex}>
        <Text style={[styles.suggestionTitle, { color: colors.ink }, dir.text]}>{row.title}</Text>
        {row.detail ? (
          <Text style={[styles.faint, { color: colors.ink3 }, dir.text]}>{row.detail}</Text>
        ) : null}
      </View>
    </Pressable>
  );
}

/** The faint hint in the empty blank, turning every few seconds; steady under Lite and Reduce Motion. */
function useRotatingHint(hints: string[] | null, active: boolean): string | undefined {
  const motion = useMotionAllowed();
  const [i, setI] = useState(0);
  const count = hints?.length ?? 0;
  useEffect(() => {
    if (!motion || !active || count < 2) return;
    const id = setInterval(() => setI((n) => n + 1), HINT_ROTATE_MS);
    return () => clearInterval(id);
  }, [motion, active, count]);
  return count ? hints![i % count] : undefined;
}

const styles = StyleSheet.create({
  root: { gap: 18 },
  flex: { flex: 1 },
  statement: { fontSize: 22, lineHeight: 28, fontWeight: '600' },
  end: { justifyContent: 'flex-end' },
  faint: { fontSize: 14, lineHeight: 19 },
  rows: { marginTop: -6 },
  suggestion: {
    minHeight: 52,
    alignItems: 'center',
    gap: 12,
    borderBottomWidth: StyleSheet.hairlineWidth,
    paddingVertical: 8,
  },
  suggestionMark: { width: 22, alignItems: 'center' },
  suggestionTitle: { fontSize: 17, lineHeight: 22, fontWeight: '500' },
});
