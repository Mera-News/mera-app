import DrillDownHeader, { SUBPAGE_TOP_GAP } from '@/components/custom/config-panel/DrillDownHeader';
import ForYouEmptyState from '@/components/custom/for-you/ForYouEmptyState';
import { alpha3ToAlpha2 } from '@/components/custom/locations/location-display';
import { openTutorial } from '@/components/custom/tutorials/open-tutorial';
import { Appear } from '@/components/ui/appear';
import { Box } from '@/components/ui/box';
import { Input, InputField, InputSlot } from '@/components/ui/input';
import { Spinner } from '@/components/ui/spinner';
import { Text } from '@/components/ui/text';
import { useRestartHold } from '@/lib/app-restart';
import { useListEndClearance } from '@/lib/navigation/tab-bar';
import { useColors, useThemeMode } from '@/lib/theme/tokens';
import { MaterialIcons } from '@expo/vector-icons';
import React, { useMemo, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { ScrollView, StyleSheet, View } from 'react-native';
import SourcesList, { type SourceItem } from './SourcesList';
import { useAdjustedSources } from './use-adjusted-sources';

interface PublicationPreferencesScreenProps {
    readonly onBack: () => void;
}

/**
 * You > Settings > Sources: "Find a publication or country", then the shared
 * source list over every publication the reader has tagged (Subscribed,
 * Preferred, Not preferred) and any stored country row. A row's star and hide
 * set it in place; its body opens the publication page. A country scope converts
 * its stored alpha-3 to alpha-2 exactly once, here, and can never be muted.
 */
const PublicationPreferencesScreen: React.FC<PublicationPreferencesScreenProps> = ({ onBack }) => {
    const { t } = useTranslation();
    const colors = useColors();
    const themeMode = useThemeMode();
    const { publications, scopes, isLoading } = useAdjustedSources();
    const endClearance = useListEndClearance();
    const [query, setQuery] = useState('');
    const typed = query.trim().length > 0;
    useRestartHold(typed, 'draft:source-search', 'hard');

    const items = useMemo<SourceItem[]>(() => {
        const out: SourceItem[] = publications.map((pub) => ({
            kind: 'publisher',
            key: pub.key,
            publisherId: pub.publisherId,
            rawName: pub.displayName,
            countryCode: pub.countryCode,
            sourceNames: pub.names,
            testID: `sources-tagged-${pub.key}`,
        }));
        for (const { pref, group } of scopes) {
            const alpha2 = alpha3ToAlpha2(pref.scopeValue);
            // An unmappable stored code cannot be written; the row is not drawn.
            if (!alpha2 || !pref.scopeValue) continue;
            out.push({ kind: 'country', key: group.key, alpha2, alpha3: pref.scopeValue, label: pref.publicationName, testID: `sources-scope-${group.key}` });
        }
        return out;
    }, [publications, scopes]);

    const findLabel = t('you.sources.find');
    return (
        // No opaque fill: the route mounts the page backdrop.
        <Box className="flex-1">
            <DrillDownHeader title={t('you.sources.title')} onBack={onBack} />
            {isLoading ? (
                <Box className="flex-1 items-center justify-center">
                    <Spinner size="large" />
                </Box>
            ) : (
                <Appear style={styles.flex}>
                    <ScrollView
                        keyboardShouldPersistTaps="handled"
                        contentContainerStyle={{ paddingTop: SUBPAGE_TOP_GAP, paddingBottom: endClearance }}
                        showsVerticalScrollIndicator={false}
                    >
                        <View style={styles.pad}>
                            <Input className="rounded-full border-line bg-surface" style={styles.input}>
                                <InputSlot className="pl-3.5">
                                    <MaterialIcons name="search" size={18} color={colors.ink2} />
                                </InputSlot>
                                <InputField
                                    keyboardAppearance={themeMode}
                                    testID="sources-search"
                                    value={query}
                                    onChangeText={setQuery}
                                    placeholder={findLabel}
                                    accessibilityLabel={findLabel}
                                    autoCapitalize="none"
                                    autoCorrect={false}
                                />
                            </Input>
                        </View>
                        {items.length === 0 && !typed ? (
                            // The tutorial hero over the empty message (FinalMotion, Lottie moments).
                            <ForYouEmptyState
                                testID="sources-empty"
                                compact
                                animationId="sources-where-it-lives"
                                body={t('you.sources.empty')}
                                action={{ label: t('nav.learnMore'), onPress: () => openTutorial('sources'), testID: 'sources-empty-learn' }}
                            />
                        ) : (
                            <View style={styles.pad}>
                                <SourcesList query={query} items={items} host="settings" />
                            </View>
                        )}
                        {items.length > 0 && !typed ? (
                            <Text size="xs" className="text-ink-2 px-4 pt-3">
                                {t('you.sources.footnote')}
                            </Text>
                        ) : null}
                    </ScrollView>
                </Appear>
            )}
        </Box>
    );
};

const styles = StyleSheet.create({
    flex: { flex: 1 },
    pad: { paddingHorizontal: 16 },
    input: { height: 42, marginBottom: 12 },
});

export default PublicationPreferencesScreen;
