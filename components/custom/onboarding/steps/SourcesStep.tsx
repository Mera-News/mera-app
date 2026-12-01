// Step 4, sources: "I read ___". Each pick shows as its group in the news area, not as a chip (owner). Under the
// blank the outlets read so far are masthead rows to star; once the reader types, today's publication search replaces them;
// each row's star picks or unpicks it as a preferred source. The faint "Can't find a publication you
// read?" line sits under it. Picks go through the shared row writers (fetchPublicationPrefNames, one
// observer for the list), so a refused write shows its error and the row stays unset. Continue is on once a source
// is picked; Skip is the flow's.
import React, { useEffect, useState } from 'react';
import { Keyboard, StyleSheet, Text, View } from 'react-native';
import { useTranslation } from 'react-i18next';

import { alpha3ToAlpha2, flagForAlpha2 } from '@/components/custom/locations/location-display';
import PublicationControlRow, {
  InheritedStarHelp,
} from '@/components/custom/publication-preferences/PublicationControlRow';
import { usePublicationRowPrefs } from '@/components/custom/publication-preferences/use-publication-row-prefs';
import type { PublisherSearchHit } from '@/lib/generated/graphql-types';
import { useDebouncedValue } from '@/lib/hooks/use-debounced-value';
import logger from '@/lib/logger';
import SourceService from '@/lib/source-service';
import { useColors } from '@/lib/theme/tokens';

import { useCloseOnBack } from '../flow/back';
import { useContinue } from '../flow/continue';
import { useOnboardingDirection } from '../flow/direction';
import type { StepProps } from '../flow/step-props';
import { useOutlets } from '../flow/use-outlets';
import BlankSentence from '../parts/BlankSentence';
import Mastheads from '../parts/Mastheads';
import Shimmer from '../parts/Shimmer';

/** The server rejects a shorter query. */
const MIN_QUERY_LENGTH = 2;

export default function SourcesStep({ counts, news, onDone }: StepProps) {
  const { t } = useTranslation();
  const colors = useColors();
  const dir = useOnboardingDirection();
  useContinue({ enabled: counts.sources > 0, onPress: onDone });
  const prefs = usePublicationRowPrefs();
  const { outlets, loading: outletsLoading } = useOutlets(counts.country ?? '', news);
  const [typed, setTyped] = useState('');
  const [dismissed, setDismissed] = useState(false);
  const query = useDebouncedValue(typed, 300).trim();
  const [results, setResults] = useState<PublisherSearchHit[]>([]);
  const [failed, setFailed] = useState(false);
  const [searching, setSearching] = useState(false);

  useEffect(() => {
    if (query.length < MIN_QUERY_LENGTH) return undefined;
    let cancelled = false;
    setSearching(true);
    // The previous rows stay until these land, or a row unmounts under a finger.
    SourceService.searchPublishers({ query, first: 20 })
      .then((res) => {
        if (cancelled) return;
        setFailed(false);
        setResults(res.publishers ?? []);
      })
      .catch((error) => {
        if (cancelled) return;
        setFailed(true);
        logger.warn('[onboarding] publication search failed', { error: String(error) });
      })
      .finally(() => {
        if (!cancelled) setSearching(false);
      });
    return () => {
      cancelled = true;
    };
  }, [query]);

  const open = typed.trim().length >= MIN_QUERY_LENGTH && !dismissed;
  useCloseOnBack(open, () => {
    Keyboard.dismiss();
    setDismissed(true);
  });

  return (
    <View style={styles.root} testID="onboarding-sources">
      <BlankSentence
        template={t('onboarding.v2.sources.sentence')}
        value={typed}
        onChangeText={(text) => {
          setDismissed(false);
          setTyped(text);
        }}
        onFocus={() => setDismissed(false)}
        fieldLabel={t('onboarding.v2.sources.field')}
        hint={t('onboarding.v2.sources.placeholder')}
        autoCapitalize="none"
        returnKeyType="done"
        testID="onboarding-sources-field"
      />
      {open ? (
        <View style={styles.dropdown} testID="onboarding-sources-dropdown">
          {searching && results.length === 0 ? (
            <Shimmer
              label={t('onboarding.v2.news.reading')}
              bars={['80%', '60%', '70%']}
              barHeight={20}
              testID="onboarding-sources-searching"
            />
          ) : null}
          {failed && results.length === 0 ? (
            <Text style={[styles.faint, { color: colors.ink3 }, dir.text]}>
              {t('onboarding.sourcesLoadError')}
            </Text>
          ) : null}
          {results.map((hit) => (
            <PublicationControlRow
              key={hit._id}
              {...prefs.publisherRow({
                publisherId: hit._id,
                rawName: hit.name,
                countryCode: hit.country_code,
              })}
              onNotPreferred={undefined}
              rawName={hit.name}
              flag={flagForAlpha2(alpha3ToAlpha2(hit.country_code)) || null}
              subtitle={hit.country_name ?? null}
              testID={`sources-hit-${hit._id}`}
            />
          ))}
        </View>
      ) : outletsLoading && outlets.length === 0 ? (
        <Shimmer
          label={t('onboarding.v2.news.reading')}
          bars={['60%', '45%', '55%', '40%']}
          barHeight={28}
          testID="onboarding-mastheads-loading"
        />
      ) : (
        <Mastheads
          outlets={outlets}
          rowFor={(o) =>
            prefs.publisherRow({ publisherId: o.id, rawName: o.name, countryCode: o.countryCode })
          }
        />
      )}
      <Text style={[styles.faint, { color: colors.ink3 }, dir.text]}>
        {t('onboarding.v2.sources.cantFind')}
      </Text>
      <InheritedStarHelp country={prefs.helpCountry} onClose={prefs.closeHelp} />
    </View>
  );
}

const styles = StyleSheet.create({
  root: { gap: 18 },
  faint: { fontSize: 14, lineHeight: 21 },
  // Cancels the rows' own mx-4 (1 rem, about 14 pt) so they line up with the field's edges.
  dropdown: { marginHorizontal: -14 },
});
