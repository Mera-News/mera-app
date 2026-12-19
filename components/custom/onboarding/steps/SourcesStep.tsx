// Step 4, sources: "I read ___". Each pick shows as its group in the news area, not as a chip (owner). Under the
// blank sits the shared source list (`SourcesList`, the same rows as You > Sources): the outlets read so far
// as masthead rows until the reader types, then the publication search (Back closes it and brings the
// outlets back, the words kept). A row tap picks or unpicks it as a
// preferred source. The faint "Can't find a publication you read?" line sits under it. Picks go through the
// shared row writers (fetchPublicationPrefNames, one observer for the list), so a refused write shows its
// error and the row stays unset. Continue is on once a source is picked; Skip is the flow's.
import React, { useState } from 'react';
import { Keyboard, StyleSheet, Text, View } from 'react-native';
import { useTranslation } from 'react-i18next';

import SourcesList, { type SourceItem } from '@/components/custom/publication-preferences/SourcesList';
import { useAppLanguage } from '@/lib/stores/app-language-store';
import { useColors } from '@/lib/theme/tokens';

import { useCloseOnBack } from '../flow/back';
import { useContinue } from '../flow/continue';
import { countryInSentence } from '../flow/country-name';
import { useOnboardingDirection } from '../flow/direction';
import type { StepProps } from '../flow/step-props';
import { useKeyboardUp } from '../flow/use-keyboard-up';
import { useOutlets } from '../flow/use-outlets';
import BlankSentence from '../parts/BlankSentence';
import Shimmer from '../parts/Shimmer';

export default function SourcesStep({ counts, onDone }: StepProps) {
  const { t } = useTranslation();
  const colors = useColors();
  const dir = useOnboardingDirection();
  const language = useAppLanguage();
  useContinue({ enabled: counts.sources > 0, onPress: onDone });
  const { outlets, loading: outletsLoading } = useOutlets(counts.country ?? '');
  const [typed, setTyped] = useState('');
  // Back closes the search and shows the outlets again, the words kept; focus or typing reopens it.
  const [dismissed, setDismissed] = useState(false);
  const searchOpen = !!typed.trim() && !dismissed;
  const keyboardUp = useKeyboardUp();
  useCloseOnBack(keyboardUp || searchOpen, () => {
    Keyboard.dismiss();
    setDismissed(true);
  });

  // The starter list is a few outlets, so say so, or it reads as every publication Mera has.
  const country = counts.country ? countryInSentence(counts.country, language) : '';

  const items: SourceItem[] = outlets.map((o) => ({
    kind: 'publisher',
    key: o.id,
    publisherId: o.id,
    rawName: o.name,
    countryCode: o.countryCode,
    testID: `onboarding-masthead-${o.id}`,
  }));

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
      {!searchOpen && outletsLoading && outlets.length === 0 ? (
        <Shimmer
          label={t('onboarding.v2.news.reading')}
          bars={['60%', '45%', '55%', '40%']}
          barHeight={28}
          testID="onboarding-mastheads-loading"
        />
      ) : (
        <SourcesList
          query={searchOpen ? typed : ''}
          items={items}
          host="onboarding"
          heading={
            !searchOpen && country && items.length > 0 ? (
              <Text style={[styles.heading, { color: colors.ink3 }, dir.text]}>
                {t('onboarding.v2.sources.fewFrom', { country })}
              </Text>
            ) : null
          }
        />
      )}
      <Text style={[styles.faint, { color: colors.ink3 }, dir.text]}>
        {t(searchOpen ? 'onboarding.v2.sources.cantFind' : 'onboarding.v2.sources.searchAll')}
      </Text>
    </View>
  );
}

const styles = StyleSheet.create({
  root: { gap: 18 },
  heading: { fontSize: 13, lineHeight: 19, fontWeight: '600', paddingBottom: 6 },
  faint: { fontSize: 14, lineHeight: 21 },
});
