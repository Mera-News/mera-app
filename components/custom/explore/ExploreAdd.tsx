// Explore's way to add a tab: a field that takes the switch's place in the header, and its matches under the tabs.
// Setup's search and rows (use-place-matches, use-publication-matches, MatchLists). A tap makes the tab, opens it
// and leaves the field ready for the next one. Tabs only: a star is never touched here. What is typed is never
// stored or logged.
import { getLocales } from 'expo-localization';
import React, { useEffect, useRef } from 'react';
import { useTranslation } from 'react-i18next';
import { BackHandler, Keyboard, Platform, StyleSheet, Text, TextInput, useWindowDimensions, View } from 'react-native';
import { create } from 'zustand';

import { CHIP_ROW_INSET } from '@/components/custom/nav/chip-row';
import { consumePendingPage, peekPendingPage, setPendingPage } from '@/components/custom/nav/navigate-to-page';
import { HEADER_SIDE_PAD } from '@/components/custom/nav/PageStrip';
import { countryPageId, publicationPageId, type PageId } from '@/components/custom/nav/page-registry';
import { usePlaceMatches } from '@/components/custom/onboarding/flow/use-place-matches';
import { usePublicationMatches } from '@/components/custom/onboarding/flow/use-publication-matches';
import { useKeyboardHeight } from '@/components/custom/onboarding/flow/use-keyboard-up';
import type { Outlet } from '@/components/custom/onboarding/flow/use-outlets';
import { PlaceMatchList, PublicationMatchList } from '@/components/custom/onboarding/parts/MatchLists';
import { Appear } from '@/components/ui/appear';
import { Pressable } from '@/components/ui/pressable';
import { HEADER_TRACK_HEIGHT } from '@/components/ui/segmented-control';
import { MAX_FONT_SCALE } from '@/lib/algorithms/policy';
import { normalizePrefName } from '@/lib/algorithms/publication-pref-level';
import { useRestartHold } from '@/lib/app-restart';
import { PLACE_TABS_ENABLED } from '@/lib/config/feature-gates';
import { explorePlaceId, type ExplorePlace } from '@/lib/explore/browse-places';
import { addPlacePage, regionTab } from '@/lib/explore/place-pages';
import { addPublicationTab } from '@/lib/explore/publication-tabs';
import { addWorldCountry } from '@/lib/explore/world-pages';
import { placeTab, type ExploreSide } from '@/lib/navigation/page-order';
import { useListEndClearance } from '@/lib/navigation/tab-bar';
import { tint, useColors, useThemeMode } from '@/lib/theme/tokens';
import { toastManager } from '@/lib/toast-manager';

const LIST_PAD = 8;

/** The words, and a Return waiting for its answer. Its own store: the field and the list are far apart in the tree,
 *  and a keystroke must not draw Explore's pages again. */
const EMPTY = {
    typed: '',
    held: false,
    /** Just added: Publications' own list stays away until the reader types or taps the field, so the new tab shows. */
    quiet: false,
    /** For `REST_MS` after an add. */
    resting: false,
};
/** A double tap's second tap: it must not reach what came under the finger. */
const REST_MS = 500;
const useWords = create<typeof EMPTY>()(() => EMPTY);

export function AddField({ side, onClose }: { readonly side: ExploreSide; readonly onClose: () => void }) {
    const { t } = useTranslation();
    const colors = useColors();
    const keyboard = useThemeMode();
    const typed = useWords((s) => s.typed);
    // A reload would drop the words.
    useRestartHold(true, 'explore-add', 'auto');
    useEffect(() => () => useWords.setState(EMPTY), []);
    useEffect(() => {
        const back = BackHandler.addEventListener('hardwareBackPress', () => {
            onClose();
            return true;
        });
        // Android's Back goes to the keyboard first: it closes the field with it, so it never costs a second tap.
        const hide = Platform.OS === 'android' ? Keyboard.addListener('keyboardDidHide', onClose) : null;
        return () => {
            back.remove();
            hide?.remove();
        };
    }, [onClose]);
    const label = t(side === 'places' ? 'explore.setup.field' : 'explore.findPublication');
    return (
        <Appear style={styles.row}>
            <View style={[styles.blank, { borderBottomColor: colors.ink }]}>
                <TextInput
                    autoFocus
                    value={typed}
                    onChangeText={(text) => useWords.setState({ ...EMPTY, typed: text })}
                    onPressIn={() => useWords.setState({ quiet: false })}
                    onSubmitEditing={() => (typed.trim() ? useWords.setState({ held: true }) : onClose())}
                    submitBehavior="submit"
                    returnKeyType="done"
                    autoCapitalize="words"
                    autoCorrect={false}
                    keyboardAppearance={keyboard}
                    placeholder={label}
                    placeholderTextColor={colors.ink3}
                    selectionColor={Platform.OS === 'android' ? tint(colors.ink, 0.3) : colors.ink}
                    cursorColor={colors.ink}
                    maxFontSizeMultiplier={MAX_FONT_SCALE.chrome}
                    accessibilityLabel={label}
                    style={[styles.input, { color: colors.ink }]}
                    testID="explore-add-field"
                />
            </View>
            <Pressable onPress={onClose} accessibilityRole="button" accessibilityLabel={t('common.done')} style={styles.done} testID="explore-add-done">
                <Text maxFontSizeMultiplier={MAX_FONT_SCALE.chrome} style={[styles.doneText, { color: colors.ink }]}>
                    {t('common.done')}
                </Text>
            </Pressable>
        </Appear>
    );
}

interface AddListProps {
    readonly side: ExploreSide;
    /** The open side's tabs, in order. */
    readonly ids: readonly PageId[];
    /** The reader's place countries, alpha-3, home first. */
    readonly countries: readonly string[];
    /** Muted publisher ids and normalized names: not listed before typing. */
    readonly muted: ReadonlySet<string>;
    readonly saveOrder: (ids: readonly string[]) => void;
    readonly headerHeight: number;
}

export function AddList({ side, ...props }: AddListProps) {
    const resting = useWords((s) => s.resting);
    useEffect(() => {
        if (!resting) return undefined;
        const timer = setTimeout(() => useWords.setState({ resting: false }), REST_MS);
        return () => clearTimeout(timer);
    }, [resting]);
    return (
        <>
            {side === 'places' ? <AddPlaces {...props} /> : <AddPublications {...props} />}
            {resting ? <View style={StyleSheet.absoluteFill} onStartShouldSetResponder={() => true} testID="explore-add-rest" /> : null}
        </>
    );
}

type SideProps = Omit<AddListProps, 'side'>;

/** Makes the tabs `added` in the order given and opens the last; one already there only opens. */
function useAdd({ ids, saveOrder }: SideProps) {
    const { t } = useTranslation();
    // One write at a time: the stored rows are read, changed and written back.
    const tail = useRef<Promise<unknown>>(Promise.resolve());
    return (added: readonly PageId[], write: () => Promise<unknown>) => {
        const last = added[added.length - 1];
        useWords.setState({ ...EMPTY, quiet: true, resting: true });
        // Taken by the pages once the tab is there.
        setPendingPage(last);
        if (ids.includes(last)) return;
        saveOrder(added.reduce<string[]>(placeTab, [...ids]));
        tail.current = tail.current.then(write).catch(() => {
            // No error text: it could name a place.
            if (peekPendingPage('world') === last) consumePendingPage('world');
            toastManager.showInfo(t('you.sources.saveError'));
        });
    };
}

/** A Return: `pick` says whether it took a match; without one it waits while the search is out. */
function useReturn(waiting: boolean, pick: () => boolean) {
    const held = useWords((s) => s.held);
    useEffect(() => {
        if (held && !pick() && !waiting) useWords.setState({ held: false });
    });
}

/** The height free between the tabs and the keyboard or the tab bar. */
function useRoom(headerHeight: number): number {
    const { height } = useWindowDimensions();
    const keyboard = useKeyboardHeight();
    const bar = useListEndClearance();
    return height - headerHeight - (keyboard || bar) - LIST_PAD;
}

function AddPlaces(props: SideProps) {
    const { ids, headerHeight } = props;
    const typed = useWords((s) => s.typed);
    const { query, countries, towns, searching, failed, noMatch, retry, named } = usePlaceMatches(typed, PLACE_TABS_ENABLED);
    const add = useAdd(props);
    const room = useRoom(headerHeight);
    const addCountry = (alpha2: string) => add([countryPageId(alpha2)], () => addWorldCountry(alpha2));
    const addTown = (town: ExplorePlace) => {
        const country = countryPageId(town.countryCode);
        const region = regionTab(town);
        const places = region ? [region, town] : [town];
        add([country, ...places.map((p) => explorePlaceId(p) as PageId)], async () => {
            if (!ids.includes(country)) await addWorldCountry(town.countryCode);
            for (const place of places) await addPlacePage(place);
        });
    };
    useReturn(searching, () => {
        const hit = named();
        if (!hit) return false;
        if ('alpha2' in hit) addCountry(hit.alpha2);
        else addTown(hit);
        return true;
    });
    if (!query) return null;
    if (!countries.length && !towns.length && !searching && !failed && !noMatch) return null;
    return (
        <PlaceMatchList
            room={room}
            countries={countries}
            towns={towns}
            has={(id) => ids.includes(id as PageId)}
            onCountry={(hit) => addCountry(hit.alpha2)}
            onTown={addTown}
            searching={searching}
            failed={failed}
            onRetry={retry}
            noMatch={noMatch}
            testID="explore-add"
        />
    );
}

function AddPublications(props: SideProps) {
    const { ids, countries, muted, headerHeight } = props;
    const { t } = useTranslation();
    const typed = useWords((s) => s.typed);
    const quiet = useWords((s) => s.quiet);
    const has = (o: Outlet) => ids.includes(publicationPageId(o.id));
    const isMuted = (o: Outlet) => muted.has(o.id) || muted.has(normalizePrefName(o.name));
    const { query, rows, waiting, failed, none, retry } = usePublicationMatches(
        typed,
        countries[0] ?? getLocales()[0]?.regionCode ?? '',
        (o) => has(o) || isMuted(o),
    );
    const add = useAdd(props);
    const room = useRoom(headerHeight);
    const pick = (o: Outlet) =>
        add([publicationPageId(o.id)], () => addPublicationTab({ publisherId: o.id, rawName: o.name, countryCode: o.countryCode }));
    // Only one named in full, once every match is in: never a row the reader has not seen.
    useReturn(waiting, () => {
        const named = waiting ? [] : rows.filter((o) => normalizePrefName(o.name) === normalizePrefName(query));
        if (named.length !== 1) return false;
        pick(named[0]);
        return true;
    });
    if (quiet) return null;
    if (!rows.length && !waiting && !failed && !none) return null;
    return (
        <PublicationMatchList
            room={room}
            query={query}
            rows={rows}
            has={has}
            labelOf={(o) => (has(o) ? o.name : t('nav.arrange.addA11y', { name: o.name }))}
            onPick={pick}
            searching={waiting}
            failed={failed}
            onRetry={retry}
            noMatch={none}
            testID="explore-add"
        />
    );
}

const styles = StyleSheet.create({
    // The switch's row, so nothing under it moves; the words start where the tabs do.
    row: { flexDirection: 'row', alignItems: 'center', height: HEADER_TRACK_HEIGHT, marginStart: CHIP_ROW_INSET - HEADER_SIDE_PAD },
    blank: { flex: 1, height: 40, borderBottomWidth: 2, justifyContent: 'center' },
    // Always a lineHeight: iOS reuses text fields, and one that sets none draws its placeholder at the last
    // field's (setup's 45), so it sat on the underline.
    input: { flex: 1, fontSize: 17, lineHeight: 24, fontWeight: '600', paddingVertical: 0, paddingHorizontal: 0 },
    done: { minWidth: 44, height: 44, alignItems: 'center', justifyContent: 'center', paddingHorizontal: CHIP_ROW_INSET - HEADER_SIDE_PAD, marginStart: 4 },
    doneText: { fontSize: 17, lineHeight: 24, fontWeight: '600' },
});
