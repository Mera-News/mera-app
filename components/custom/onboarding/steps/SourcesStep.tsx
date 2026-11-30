// Step 4, sources: "I read ___" with the picked publications as chips inside the blank. A dropdown
// of today's publication search appears only once the reader types (no popularity list per country);
// each row's star picks or unpicks it as a preferred source. The faint "Can't find a publication you
// read?" line sits under it. Picks go through the shared row writers (fetchPublicationPrefNames, one
// observer for the list), so a refused write shows its error and the row stays unset. Skip turning
// into Next is the flow's, off the stored pick count.
import React, { useEffect, useState } from 'react';
import { Keyboard, StyleSheet, Text, View } from 'react-native';
import { useTranslation } from 'react-i18next';

import { alpha3ToAlpha2, flagForAlpha2 } from '@/components/custom/locations/location-display';
import PublicationControlRow, { InheritedStarHelp } from '@/components/custom/publication-preferences/PublicationControlRow';
import { useAdjustedSources } from '@/components/custom/publication-preferences/use-adjusted-sources';
import { usePublicationRowPrefs } from '@/components/custom/publication-preferences/use-publication-row-prefs';
import { useRestartHold } from '@/lib/app-restart';
import type { PublisherSearchHit } from '@/lib/generated/graphql-types';
import { useDebouncedValue } from '@/lib/hooks/use-debounced-value';
import logger from '@/lib/logger';
import SourceService from '@/lib/source-service';
import { useColors } from '@/lib/theme/tokens';

import { useCloseOnBack } from '../flow/back';
import { useOnboardingDirection } from '../flow/direction';
import type { StepProps } from '../flow/step-props';
import BlankSentence from '../parts/BlankSentence';
import ChipField from '../parts/ChipField';

/** The server rejects a shorter query. */
const MIN_QUERY_LENGTH = 2;

export default function SourcesStep(_props: StepProps) {
    const { t } = useTranslation();
    const colors = useColors();
    const dir = useOnboardingDirection();
    const prefs = usePublicationRowPrefs();
    const { publications } = useAdjustedSources();
    const [typed, setTyped] = useState('');
    const [dismissed, setDismissed] = useState(false);
    const query = useDebouncedValue(typed, 300).trim();
    const [results, setResults] = useState<PublisherSearchHit[]>([]);
    const [failed, setFailed] = useState(false);
    useRestartHold(typed.trim().length > 0, 'draft:source-search', 'hard');

    useEffect(() => {
        if (query.length < MIN_QUERY_LENGTH) return undefined;
        let cancelled = false;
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

    // Chips are the preferred publications (what the flow counts), each x unsets the star.
    const picks = publications.filter((p) => p.kind === 'boost');
    const chips = picks.map((pub) => ({ key: pub.key, label: pub.displayName }));
    const unpick = (key: string) => {
        const pub = picks.find((p) => p.key === key);
        if (!pub) return;
        prefs
            .publisherRow({
                publisherId: pub.publisherId ?? pub.key,
                sourceNames: pub.publisherId ? undefined : [pub.displayName],
                rawName: pub.displayName,
                countryCode: pub.countryCode,
            })
            .onStar();
    };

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
                autoCapitalize="none"
                returnKeyType="done"
                lead={
                    <ChipField
                        items={chips}
                        onRemove={(chip) => unpick(chip.key)}
                        removeLabel={(chip) => t('onboarding.v2.sources.remove', { name: chip.label })}
                        testID="onboarding-sources-chips"
                    />
                }
                testID="onboarding-sources-field"
            />
            {open ? (
                <View testID="onboarding-sources-dropdown">
                    {failed && results.length === 0 ? <Text style={[styles.faint, { color: colors.ink3 }, dir.text]}>{t('onboarding.sourcesLoadError')}</Text> : null}
                    {results.map((hit) => (
                        <PublicationControlRow
                            key={hit._id}
                            {...prefs.publisherRow({ publisherId: hit._id, rawName: hit.name, countryCode: hit.country_code })}
                            onNotPreferred={undefined}
                            rawName={hit.name}
                            flag={flagForAlpha2(alpha3ToAlpha2(hit.country_code)) || null}
                            subtitle={hit.country_name ?? null}
                            testID={`sources-hit-${hit._id}`}
                        />
                    ))}
                </View>
            ) : null}
            <Text style={[styles.faint, { color: colors.ink3 }, dir.text]}>{t('onboarding.v2.sources.cantFind')}</Text>
            {/* Mounted only when asked: its modal has no place in a step the reader may never star from a country. */}
            {prefs.helpCountry ? <InheritedStarHelp country={prefs.helpCountry} onClose={prefs.closeHelp} /> : null}
        </View>
    );
}

const styles = StyleSheet.create({
    root: { gap: 18 },
    faint: { fontSize: 14, lineHeight: 19 },
});
