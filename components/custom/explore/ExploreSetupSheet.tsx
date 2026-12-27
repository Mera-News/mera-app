// The + chip's sheet: one side of Explore is set up here (owner): from Places it finds places, from
// Publications it finds publications, and it neither shows nor changes the other side. Onboarding's input ("I read news
// from ___"); with nothing typed, the side's pages as onboarding's source rows (drag the grip to reorder,
// the first place is where Explore opens; a red minus removes; World has none), then "Add" suggestions. Typing
// searches (SourcesList, host 'explore'). A country's + adds its page to the
// draft and the sheet stays open. With town tabs on, a town is added the same way; the suggested towns of the
// reader's Places are sent to the place search only when their + is tapped. A publication's + (owner: one look for both) makes it a tab by committing the
// whole draft and closing, the same path as Done. Otherwise nothing saves before Done: the draft
// (explore-setup-draft.ts) is dropped on any other close. Mounted per open, so each open starts from the
// saved pages.
import { MaterialIcons } from '@expo/vector-icons';
import React, { useCallback, useMemo, useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { StyleSheet, Text, View, type AccessibilityActionEvent } from 'react-native';
import { Gesture, GestureDetector } from 'react-native-gesture-handler';
import Animated, { runOnJS, useAnimatedStyle, useSharedValue } from 'react-native-reanimated';

import { DECORATIVE_ICON_A11Y } from '@/components/custom/decorative-icon';
import BlankSentence from '@/components/custom/onboarding/parts/BlankSentence';
import { localizedCountryName } from '@/components/custom/publication-preferences/country-search';
import type { FollowablePublication } from '@/components/custom/publication-preferences/follow-publication';
import SourceRow, { PlaceRow } from '@/components/custom/publication-preferences/SourceRow';
import SourcesList, { type ExploreSourcesDraft } from '@/components/custom/publication-preferences/SourcesList';
import TallSheet, { SheetButton } from '@/components/custom/sheets/TallSheet';
import { useRestartHold } from '@/lib/app-restart';
import { countryPageId, pageTag, publicationPageId } from '@/components/custom/nav/page-registry';
import { explorePlaceId, isCountryItself } from '@/lib/explore/browse-places';
import { findTown, placeName, type OwnTown } from '@/lib/explore/place-pages';
import { alpha2ToAlpha3 } from '@/lib/explore/scopes';
import type { ExploreSide } from '@/lib/navigation/page-order';
import { hapticLight } from '@/lib/haptics';
import { useAppLanguage } from '@/lib/stores/app-language-store';
import { useColors } from '@/lib/theme/tokens';

import {
    addCountry,
    addPlace,
    addTab,
    initialDraft,
    removePage,
    reorder,
    type DraftPage,
    type ExploreDraft,
} from './explore-setup-draft';
import { suggestedCountries, townKey, useOwnTowns, useSuggestedPublications } from './explore-suggestions';

const TOWN_SUGGESTIONS = 3;

/** A drag starts after a short hold on the grip, so a scroll that starts there still scrolls. */
const DRAG_HOLD_MS = 150;
const ROW_FALLBACK = 52;

interface Props {
    readonly visible: boolean;
    /** The side it was opened from: `pages` are that side's. */
    readonly side: ExploreSide;
    readonly pages: readonly DraftPage[];
    /** The reader's place countries, alpha-3, home first (useWorldPages' `countries`). */
    readonly placeCountries: readonly string[];
    /** The publication tabs as saved. */
    readonly tabs: readonly FollowablePublication[];
    /** Muted publisher ids and normalized names: never suggested. */
    readonly muted: ReadonlySet<string>;
    readonly onDone: (draft: ExploreDraft) => void;
    readonly onClose: () => void;
    readonly onClosed: () => void;
}

export default function ExploreSetupSheet({ visible, side, pages, placeCountries, tabs, muted, onDone, onClose, onClosed }: Props) {
    const { t } = useTranslation();
    const colors = useColors();
    const appLanguage = useAppLanguage();
    const [draft, setDraft] = useState<ExploreDraft>(() => initialDraft(pages));
    const [typed, setTyped] = useState('');
    // An update reload cannot rebuild the draft.
    useRestartHold(visible, 'explore-setup', 'auto');

    const countryName = useCallback((alpha2: string) => localizedCountryName(alpha2ToAlpha3(alpha2) ?? alpha2, appLanguage), [appLanguage]);
    const pageAlpha2s = useMemo(() => new Set(draft.pages.flatMap((p) => (p.kind === 'country' ? [p.alpha2] : []))), [draft.pages]);
    const tabIds = useMemo(() => {
        const ids = new Set(tabs.map((p) => p.publisherId));
        for (const p of draft.pages) if (p.kind === 'publication') ids.add(p.pub.publisherId);
        return ids;
    }, [tabs, draft.pages]);
    const findsPlaces = side === 'places';
    const countries = findsPlaces ? suggestedCountries(placeCountries, tabs.map((p) => p.countryCode), pageAlpha2s) : [];
    const pubs = useSuggestedPublications(findsPlaces ? null : (placeCountries[0] ?? null), tabIds, muted);

    const ownTowns = useOwnTowns();
    // The page id each tapped town led to; '' when the place list has no such town.
    const [matched, setMatched] = useState<Readonly<Record<string, string>>>({});
    const [townNote, setTownNote] = useState<'none' | 'failed' | null>(null);
    const [finding, setFinding] = useState<string | null>(null);
    const tabTowns = new Set(
        draft.pages.flatMap((p) =>
            p.kind === 'place'
                ? [p.id, ...[p.place.city, p.place.normalized].flatMap((city) => [townKey({ ...p.place, city }), townKey({ ...p.place, city, region: null })])]
                : [],
        ),
    );
    const towns = (findsPlaces ? ownTowns : [])
        .filter((town) => {
            const key = townKey(town);
            if (tabTowns.has(key) || matched[key] === '' || tabTowns.has(matched[key])) return false;
            return !isCountryItself({ ...town, normalized: town.city });
        })
        .slice(0, TOWN_SUGGESTIONS);
    const pickTown = async (town: OwnTown) => {
        if (finding) return;
        setFinding(townKey(town));
        const found = await findTown(town);
        setFinding(null);
        setTownNote(typeof found === 'string' ? found : null);
        if (found === 'failed') return;
        setMatched((m) => ({ ...m, [townKey(town)]: found === 'none' ? '' : explorePlaceId(found) }));
        if (found !== 'none') setDraft((d) => addPlace(d, found, countryName(found.countryCode)));
    };

    // Done and a publication's + wait for a tapped town, or the draft goes without it.
    const commit = useCallback(
        (next: ExploreDraft) => {
            if (!finding) onDone(next);
        },
        [finding, onDone],
    );

    const sourcesDraft: ExploreSourcesDraft = useMemo(
        () => ({
            side,
            isTab: (id) => draft.pages.some((p) => p.id === publicationPageId(id)),
            remove: (id) => setDraft((d) => removePage(d, publicationPageId(id))),
            hasCountry: (alpha2) => pageAlpha2s.has(alpha2.toUpperCase()),
            addCountry: (alpha2, name) => setDraft((d) => addCountry(d, alpha2, name)),
            removeCountry: (alpha2) => setDraft((d) => removePage(d, countryPageId(alpha2))),
            hasPlace: (place) => draft.pages.some((p) => p.id === explorePlaceId(place)),
            addPlace: (place) => setDraft((d) => addPlace(d, place, countryName(place.countryCode))),
            removePlace: (place) => setDraft((d) => removePage(d, explorePlaceId(place) as DraftPage['id'])),
            add: (pub) => commit(addTab(draft, pub, pub.rawName)),
        }),
        [side, draft, pageAlpha2s, commit, countryName],
    );

    const footer = <SheetButton kind="fill" label={t('common.done')} onPress={() => commit(draft)} testID="explore-setup-done" />;

    return (
        <TallSheet visible={visible} onClose={onClose} onClosed={onClosed} footer={footer} testID="explore-setup-sheet">
            <View style={styles.root}>
                <BlankSentence
                    template={t('explore.setup.sentence')}
                    value={typed}
                    onChangeText={setTyped}
                    fieldLabel={t(findsPlaces ? 'explore.setup.field' : 'onboarding.v2.sources.field')}
                    autoCapitalize="none"
                    returnKeyType="done"
                    testID="explore-setup-field"
                />
                {typed.trim() ? (
                    <SourcesList query={typed} items={[]} host="explore" draft={sourcesDraft} />
                ) : (
                    <View>
                        <PageRows pages={draft.pages} onMove={(from, to) => setDraft((d) => reorder(d, from, to))} onRemove={(id) => setDraft((d) => removePage(d, id))} />
                        {towns.length + countries.length + pubs.length > 0 ? (
                            <Text style={[styles.heading, { color: colors.ink3 }]} accessibilityRole="header" testID="explore-setup-add-heading">
                                {t('nav.arrange.add')}
                            </Text>
                        ) : null}
                        {towns.map((town, i) => (
                            <PlaceRow
                                key={`t:${townKey(town)}`}
                                town={town}
                                listed={towns}
                                busy={finding === townKey(town)}
                                onAdd={() => void pickTown(town)}
                                testID={`explore-setup-suggest-place-${i}`}
                            />
                        ))}
                        {townNote ? (
                            <Text style={[styles.note, { color: colors.ink3 }]} testID="explore-setup-place-note">
                                {t(townNote === 'none' ? 'you.sources.saveError' : 'subscriptions.searchError')}
                            </Text>
                        ) : null}
                        {countries.map((a2) => (
                            <SourceRow
                                key={`c:${a2}`}
                                rawName={countryName(a2)}
                                flagAlpha2={a2}
                                onAdd={(name) => setDraft((d) => addCountry(d, a2, name))}
                                testID={`explore-setup-suggest-country-${a2}`}
                            />
                        ))}
                        {pubs.map((o) => (
                            <SourceRow
                                key={`p:${o.id}`}
                                rawName={o.name}
                                onAdd={() => commit(addTab(draft, { publisherId: o.id, rawName: o.name, countryCode: o.countryCode }, o.name))}
                                testID={`explore-setup-suggest-pub-${o.id}`}
                            />
                        ))}
                    </View>
                )}
            </View>
        </TallSheet>
    );
}

/** The reader's pages, in order. Each row's grip drags it; VoiceOver moves it with earlier/later. */
function PageRows({
    pages,
    onMove,
    onRemove,
}: {
    readonly pages: readonly DraftPage[];
    readonly onMove: (from: number, to: number) => void;
    readonly onRemove: (id: DraftPage['id']) => void;
}) {
    const { t } = useTranslation();
    const places = pages.flatMap((p) => (p.kind === 'place' ? [p.place] : []));
    const heights = useRef<number[]>([]);
    const rowHeight = () => {
        const known = heights.current.filter((h) => h > 0);
        return known.length ? known.reduce((a, b) => a + b, 0) / known.length : ROW_FALLBACK;
    };
    const drop = useCallback(
        (id: DraftPage['id'], dy: number) => {
            const from = pages.findIndex((p) => p.id === id);
            if (from < 0) return;
            const to = Math.max(0, Math.min(pages.length - 1, from + Math.round(dy / rowHeight())));
            if (to !== from) onMove(from, to);
        },
        [pages.length, onMove],
    );
    return (
        <View testID="explore-setup-pages">
            {pages.map((p, i) => (
                <PageRow
                    key={p.id}
                    page={p}
                    name={p.kind === 'place' ? placeName(p.place, places, t) : p.label}
                    index={i}
                    count={pages.length}
                    onLayoutHeight={(h) => (heights.current[i] = h)}
                    onDrop={drop}
                    onMove={onMove}
                    onRemove={onRemove}
                />
            ))}
        </View>
    );
}

function PageRow({
    page,
    name,
    index,
    count,
    onLayoutHeight,
    onDrop,
    onMove,
    onRemove,
}: {
    readonly page: DraftPage;
    readonly name: string;
    readonly index: number;
    readonly count: number;
    readonly onLayoutHeight: (h: number) => void;
    readonly onDrop: (id: DraftPage['id'], dy: number) => void;
    readonly onMove: (from: number, to: number) => void;
    readonly onRemove: (id: DraftPage['id']) => void;
}) {
    const { t } = useTranslation();
    const colors = useColors();
    const ty = useSharedValue(0);
    const lifted = useSharedValue(0);
    // Builder API on purpose (mera-app-feed: the hook API adds a host view).
    const pan = useMemo(
        () =>
            Gesture.Pan()
                .activateAfterLongPress(DRAG_HOLD_MS)
                .onStart(() => {
                    lifted.set(1);
                    runOnJS(hapticLight)();
                })
                .onUpdate((e) => {
                    ty.set(e.translationY);
                })
                .onEnd((e) => {
                    runOnJS(onDrop)(page.id, e.translationY);
                })
                .onFinalize(() => {
                    lifted.set(0);
                    ty.set(0);
                }),
        [page.id, onDrop, lifted, ty],
    );
    const style = useAnimatedStyle(() => ({
        zIndex: lifted.get() ? 10 : 0,
        transform: [{ translateY: ty.get() }],
        backgroundColor: lifted.get() ? colors.surfaceRaised : 'transparent',
    }));
    const actions = [
        ...(index > 0 ? [{ name: 'earlier', label: t('nav.arrange.moveEarlier') }] : []),
        ...(index < count - 1 ? [{ name: 'later', label: t('nav.arrange.moveLater') }] : []),
    ];
    const onAction = (e: AccessibilityActionEvent) => {
        if (e.nativeEvent.actionName === 'earlier') onMove(index, index - 1);
        else if (e.nativeEvent.actionName === 'later') onMove(index, index + 1);
    };
    const tag = pageTag(page.id, index + 1);
    const grip = (
        <GestureDetector gesture={pan}>
            <View style={styles.grip} testID={`explore-setup-page-${tag}-grip`} {...DECORATIVE_ICON_A11Y}>
                <MaterialIcons name="drag-indicator" size={22} color={colors.ink3} />
            </View>
        </GestureDetector>
    );
    const row = {
        leading: grip,
        onRemove: page.kind === 'world' ? undefined : () => onRemove(page.id),
        removeLook: 'minus' as const,
        accessibilityActions: actions,
        onAccessibilityAction: onAction,
        testID: `explore-setup-page-${tag}`,
    };
    return (
        <Animated.View style={style} onLayout={(e) => onLayoutHeight(e.nativeEvent.layout.height)}>
            {page.kind === 'place' ? (
                <PlaceRow town={page.place} name={name} {...row} />
            ) : (
                <SourceRow rawName={name} flagAlpha2={page.kind === 'country' ? page.alpha2 : undefined} {...row} />
            )}
        </Animated.View>
    );
}

const styles = StyleSheet.create({
    root: { gap: 18 },
    heading: { fontSize: 14, lineHeight: 20, fontWeight: '600', marginTop: 22, marginBottom: 2 },
    note: { fontSize: 14, lineHeight: 20, marginTop: 8 },
    grip: { width: 32, height: 44, alignItems: 'center', justifyContent: 'center', marginStart: -6 },
});
