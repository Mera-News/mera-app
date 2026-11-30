// Step 1, country (boards 07 to 09): "I live in ___". The autocomplete runs over the country names
// in the app language (and English), offline, with flags and the phone's region first. A tap closes
// the keyboard and saves the country; Mera's line fades once it is answered and the sentence reads
// "I live in the Netherlands" with the round arrow. Saves the country only, never a fact.
import { getLocales } from 'expo-localization';
import countries from 'i18n-iso-countries';
import React, { useState } from 'react';
import { Keyboard, Pressable, StyleSheet, Text, View } from 'react-native';
import { useTranslation } from 'react-i18next';

import { flagForAlpha2 } from '@/components/custom/locations/location-display';
import {
  localizedCountryName,
  searchSourceCountries,
  type SourceCountryHit,
} from '@/components/custom/publication-preferences/country-search';
import logger from '@/lib/logger';
import { toastManager } from '@/lib/toast-manager';
import { useAppLanguage } from '@/lib/stores/app-language-store';
import { useColors } from '@/lib/theme/tokens';

import { countryInSentence } from '../flow/country-name';
import { saveOnboardingCountry } from '../flow/deps';
import { useOnboardingDirection } from '../flow/direction';
import type { StepProps } from '../flow/step-props';
import BlankSentence, { BLANK_TOKEN } from '../parts/BlankSentence';
import MeraLine from '../parts/MeraLine';
import RoundButton from '../parts/RoundButton';

/** The phone's region as a suggestion; null when it reports none or an unknown one. */
function phoneCountry(language: string): SourceCountryHit | null {
  const alpha2 = (getLocales()[0]?.regionCode ?? '').trim().toUpperCase();
  const alpha3 = alpha2 ? countries.alpha2ToAlpha3(alpha2) : undefined;
  return alpha3 ? { alpha2, alpha3, name: localizedCountryName(alpha3, language) } : null;
}

export default function CountryStep({ counts, onDone }: StepProps) {
  const { t } = useTranslation();
  const colors = useColors();
  const dir = useOnboardingDirection();
  const language = useAppLanguage();
  const [typed, setTyped] = useState('');
  const [focused, setFocused] = useState(false);
  const [picked, setPicked] = useState<string | null>(null);
  const [editing, setEditing] = useState(false);

  const answered = picked ?? counts.country;
  const template = t('onboarding.v2.country.sentence');

  const phone = phoneCountry(language);
  const query = typed.trim();
  const found = searchSourceCountries(query, language);
  // The phone's region leads whenever it matches.
  const hits = phone
    ? [
        ...found.filter((h) => h.alpha2 === phone.alpha2),
        ...found.filter((h) => h.alpha2 !== phone.alpha2),
      ]
    : found;
  const suggestions = query ? hits : phone && focused ? [phone] : [];

  const pick = async (hit: SourceCountryHit) => {
    Keyboard.dismiss();
    const before = picked;
    setPicked(hit.alpha2);
    setTyped('');
    setEditing(false);
    try {
      await saveOnboardingCountry(hit.alpha2);
    } catch (error) {
      logger.warn('[onboarding] country not saved', { error: String(error) });
      setPicked(before);
      toastManager.showError(t('onboarding.v2.country.saveFailed'), '');
    }
  };

  if (answered && !editing) {
    const statement = template.replace(BLANK_TOKEN, countryInSentence(answered, language));
    return (
      <View style={styles.root} testID="onboarding-country-answered">
        <MeraLine text={t('onboarding.v2.country.mera')} show={false} />
        <View style={[styles.answered, { flexDirection: dir.row }]}>
          <Pressable
            onPress={() => setEditing(true)}
            accessibilityRole="button"
            accessibilityLabel={statement}
            style={styles.statementFrame}
            testID="onboarding-country-statement"
          >
            <Text style={[styles.statement, { color: colors.ink }, dir.text]}>{statement}</Text>
          </Pressable>
          <RoundButton
            enabled={!!counts.country}
            onPress={onDone}
            label={t('onboarding.v2.top.next')}
            testID="onboarding-country-next"
          />
        </View>
      </View>
    );
  }

  return (
    <View style={styles.root} testID="onboarding-country">
      <MeraLine text={t('onboarding.v2.country.mera')} show={!typed} />
      <BlankSentence
        template={template}
        value={typed}
        onChangeText={setTyped}
        fieldLabel={t('onboarding.v2.country.field')}
        autoCapitalize="words"
        returnKeyType="done"
        onSubmitEditing={() => hits[0] && void pick(hits[0])}
        onFocus={() => setFocused(true)}
        onBlur={() => setFocused(false)}
        testID="onboarding-country-field"
      />
      {query && hits.length === 0 ? (
        <Text
          accessibilityLiveRegion="polite"
          style={[styles.faint, { color: colors.ink3 }, dir.text]}
          testID="onboarding-country-nomatch"
        >
          {t('onboarding.v2.country.noMatch')}
        </Text>
      ) : null}
      <View style={styles.rows}>
        {suggestions.map((hit) => (
          <Pressable
            key={hit.alpha2}
            onPress={() => void pick(hit)}
            accessibilityRole="button"
            accessibilityLabel={hit.name}
            style={[styles.row, { flexDirection: dir.row, borderBottomColor: colors.line }]}
            testID={`onboarding-country-${hit.alpha2}`}
          >
            <Text
              accessibilityElementsHidden
              importantForAccessibility="no-hide-descendants"
              style={styles.flag}
            >
              {flagForAlpha2(hit.alpha2)}
            </Text>
            <Text style={[styles.name, { color: colors.ink }, dir.text]}>{hit.name}</Text>
          </Pressable>
        ))}
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  root: { gap: 18 },
  answered: { alignItems: 'flex-end', flexWrap: 'wrap', columnGap: 8, rowGap: 4 },
  statementFrame: { flexShrink: 1, minHeight: 44, justifyContent: 'center' },
  statement: { fontSize: 30, lineHeight: 38, fontWeight: '600' },
  faint: { fontSize: 14, lineHeight: 19 },
  rows: { marginTop: -6 },
  row: {
    minHeight: 52,
    alignItems: 'center',
    gap: 12,
    borderBottomWidth: StyleSheet.hairlineWidth,
    paddingVertical: 8,
  },
  flag: { fontSize: 24, width: 32, textAlign: 'center' },
  name: { flex: 1, fontSize: 17, lineHeight: 22, fontWeight: '500' },
});
