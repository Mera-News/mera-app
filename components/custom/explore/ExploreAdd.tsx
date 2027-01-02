// Explore's way to add a tab: a field that takes the switch's place in the header, and its matches under the tabs.
// Setup's search and rows (use-place-matches, use-publication-matches, MatchLists). A tap makes the tab, opens it
// and closes the field. It writes the tab only, except while setup is on (setup-answers, and a publication's star).
// What is typed is never stored or logged.
import { MaterialIcons } from '@expo/vector-icons';
import { getLocales } from 'expo-localization';
import React, { useEffect, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { BackHandler, Keyboard, Platform, StyleSheet, TextInput, useWindowDimensions, View } from 'react-native';
import { create } from 'zustand';

import { CHIP_ROW_INSET } from '@/components/custom/nav/chip-row';
import { consumePendingPage, peekPendingPage, setPendingPage } from '@/components/custom/nav/navigate-to-page';
import { HEADER_SIDE_PAD } from '@/components/custom/nav/PageStrip';
import { countryPageId, publicationPageId, type PageId } from '@/components/custom/nav/page-registry';
import { saveSetupPlace } from '@/components/custom/onboarding/flow/setup-answers';
import { usePlaceMatches } from '@/components/custom/onboarding/flow/use-place-matches';
import { usePublicationMatches } from '@/components/custom/onboarding/flow/use-publication-matches';
import { useKeyboardHeight } from '@/components/custom/onboarding/flow/use-keyboard-up';
import type { Outlet } from '@/components/custom/onboarding/flow/use-outlets';
import { PlaceMatchList, PublicationMatchList } from '@/components/custom/onboarding/parts/MatchLists';
import { followWithTab } from '@/components/custom/publication-preferences/follow-publication';
import SetupSpot, { useSetupSpot } from '@/components/custom/setup/SetupSpot';
import { DECORATIVE_ICON_A11Y } from '@/components/custom/decorative-icon';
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
import { useListEndClearance, useTabBarClearance, useTabBarTop } from '@/lib/navigation/tab-bar';
import { isSetupAgain, isSetupOn, useSetupCardRoom, useSetupOn } from '@/lib/setup/setup-store';
import { tint, useColors, useThemeMode } from '@/lib/theme/tokens';
import { toastManager } from '@/lib/toast-manager';

const LIST_PAD = 8;

/** The words, and a Return waiting for its answer. Its own store: the field and the list are far apart in the tree,
 *  and a keystroke must not draw Explore's pages again. */
const EMPTY = { typed: '', held: false };
const useWords = create<typeof EMPTY>()(() => EMPTY);

/** Whether anything is typed: it changes only between empty and not. */
export const useHasWords = (): boolean => useWords((s) => s.typed.trim() !== '');

let writes: Promise<unknown> = Promise.resolve();
/** One write at a time, picks and ×: the stored rows are read, changed and written back. `failed` gets no error:
 *  its text could name a place. */
export function queueWrite(write: () => Promise<unknown>, failed: () => void): void {
    writes = writes.then(write).catch(failed);
}

interface AddFieldProps {
    readonly side: ExploreSide;
    /** False when setup opens it: the keyboard stays down. */
    readonly autoFocus: boolean;
    /** This side has something added. */
    readonly added: boolean;
    /** False: the field stays. `by` names what asked, when it was not the check or Return. */
    readonly onClose: (by?: 'back' | 'keyboard') => boolean;
}

export function AddField({ side, autoFocus, added, onClose }: AddFieldProps) {
    const { t } = useTranslation();
    const colors = useColors();
    const keyboard = useThemeMode();
    const typed = useWords((s) => s.typed);
    // The check stands while the field has the keyboard.
    const [focused, setFocused] = useState(autoFocus);
    // A reload would drop the words.
    useRestartHold(true, 'explore-add', 'auto');
    useEffect(() => () => useWords.setState(EMPTY), []);
    useEffect(() => {
        const back = BackHandler.addEventListener('hardwareBackPress', () => onClose('back'));
        // Android's Back goes to the keyboard first: it closes the field with it, so it never costs a second tap.
        const hide = Platform.OS === 'android' ? Keyboard.addListener('keyboardDidHide', () => onClose('keyboard')) : null;
        return () => {
            back.remove();
            hide?.remove();
        };
    }, [onClose]);
    const label = t(side === 'places' ? 'explore.setup.field' : 'explore.findPublication');
    const inSetup = useSetupOn();
    // The rows come next once there are some: Publications lists a few before a word is typed.
    const spot = useSetupSpot({ name: 'field', level: inSetup && (side === 'places' && !typed.trim() ? 'next' : 'marked') });
    const filled = added || !!typed.trim();
    const enter = () => (typed.trim() ? useWords.setState({ held: true }) : void onClose());
    return (
        <Appear style={styles.row}>
            <View {...spot} style={[styles.box, { borderColor: focused ? colors.ink : colors.ink3 }]}>
                <MaterialIcons name={side === 'places' ? 'place' : 'newspaper'} size={20} color={colors.ink3} {...DECORATIVE_ICON_A11Y} />
                <TextInput
                    autoFocus={autoFocus}
                    value={typed}
                    onChangeText={(text) => useWords.setState({ typed: text, held: false })}
                    onFocus={() => setFocused(true)}
                    onBlur={() => setFocused(false)}
                    onSubmitEditing={enter}
                    submitBehavior="submit"
                    returnKeyType="done"
                    autoCapitalize="words"
                    autoCorrect={false}
                    spellCheck={false}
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
                {typed ? (
                    <Pressable
                        onPress={() => useWords.setState(EMPTY)}
                        accessibilityRole="button"
                        accessibilityLabel={t('trackedStories.filter.clear')}
                        style={styles.clear}
                        testID="explore-add-clear"
                    >
                        <MaterialIcons name="cancel" size={18} color={colors.ink3} {...DECORATIVE_ICON_A11Y} />
                    </Pressable>
                ) : null}
            </View>
            {focused ? (
                <Pressable onPress={enter} accessibilityRole="button" accessibilityLabel={t('common.done')} style={styles.done} testID="explore-add-done">
                    <SetupSpot
                        name="check"
                        level={inSetup && 'marked'}
                        pad={2}
                        style={[styles.check, filled ? { backgroundColor: colors.accent, borderColor: colors.accent } : { borderColor: colors.ink3 }]}
                    >
                        <MaterialIcons name="check" size={22} color={filled ? colors.onAccent : colors.ink3} {...DECORATIVE_ICON_A11Y} />
                    </SetupSpot>
                </Pressable>
            ) : null}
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
    /** A row was taken: the field closes. */
    readonly onPicked: () => void;
    /** A Return with no row to take. */
    readonly onNothing: () => void;
}

export function AddList({ side, ...props }: AddListProps) {
    return side === 'places' ? <AddPlaces {...props} /> : <AddPublications {...props} />;
}

/** Round the rows, at their own corner. */
function Matches({ children }: { children: React.ReactNode }) {
    return (
        <SetupSpot name="list" level={useSetupOn() && 'next'} r={12}>
            {children}
        </SetupSpot>
    );
}

type SideProps = Omit<AddListProps, 'side'>;

/** Makes the tabs `added` in the order given and opens the last; one already there only opens. */
function useAdd({ ids, saveOrder, onPicked }: SideProps) {
    const { t } = useTranslation();
    return (added: readonly PageId[], write: () => Promise<unknown>) => {
        const last = added[added.length - 1];
        // Taken by the pages once the tab is there.
        setPendingPage(last);
        onPicked();
        if (ids.includes(last)) return;
        saveOrder(added.reduce<string[]>(placeTab, [...ids]));
        queueWrite(write, () => {
            if (peekPendingPage('world') === last) consumePendingPage('world');
            toastManager.showInfo(t('you.sources.saveError'));
        });
    };
}

/** A Return: `pick` says whether it took a match; without one it waits while the search is out. With no
 *  row to take, the field closes. */
function useReturn(waiting: boolean, rows: number, close: () => void, pick: () => boolean) {
    const held = useWords((s) => s.held);
    useEffect(() => {
        if (!held || pick() || waiting) return;
        useWords.setState(rows ? { held: false } : EMPTY);
        if (!rows) close();
    });
}

/** The height free between the tabs and the keyboard or the tab bar. */
function useRoom(headerHeight: number): number {
    const { height } = useWindowDimensions();
    const keyboard = useKeyboardHeight();
    const bar = useListEndClearance();
    // Setup's card stands on the tab bar, over the Mera button's place: a list's usual end space is not held here.
    const cardRoom = useSetupCardRoom();
    const clearance = useTabBarClearance();
    // The measured bar too: Android's content ends at the bar, its clearance is 0, and the window height holds it.
    const barTop = Math.max(clearance, useTabBarTop() ?? 0);
    return height - headerHeight - (keyboard || (cardRoom ? barTop + cardRoom : bar)) - LIST_PAD;
}

function AddPlaces(props: SideProps) {
    const { ids, headerHeight } = props;
    const typed = useWords((s) => s.typed);
    const { query, countries, towns, searching, failed, noMatch, retry, named } = usePlaceMatches(typed, PLACE_TABS_ENABLED);
    const add = useAdd(props);
    const room = useRoom(headerHeight);
    const addCountry = (alpha2: string) =>
        add([countryPageId(alpha2)], async () => {
            await addWorldCountry(alpha2);
            if (isSetupOn()) await saveSetupPlace(alpha2);
        });
    const addTown = (town: ExplorePlace) => {
        const country = countryPageId(town.countryCode);
        const region = regionTab(town);
        const places = region ? [region, town] : [town];
        add([country, ...places.map((p) => explorePlaceId(p) as PageId)], async () => {
            if (!ids.includes(country)) await addWorldCountry(town.countryCode);
            for (const place of places) await addPlacePage(place);
            if (isSetupOn()) await saveSetupPlace(town.countryCode, town);
        });
    };
    useReturn(searching, countries.length + towns.length, props.onNothing, () => {
        const hit = named();
        if (!hit) return false;
        if ('alpha2' in hit) addCountry(hit.alpha2);
        else addTown(hit);
        return true;
    });
    if (!query) return null;
    if (!countries.length && !towns.length && !searching && !failed && !noMatch) return null;
    return (
        <Matches>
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
        </Matches>
    );
}

function AddPublications(props: SideProps) {
    const { ids, countries, muted, headerHeight } = props;
    const { t } = useTranslation();
    const typed = useWords((s) => s.typed);
    const has = (o: Outlet) => ids.includes(publicationPageId(o.id));
    const isMuted = (o: Outlet) => muted.has(o.id) || muted.has(normalizePrefName(o.name));
    const { rows, query, waiting, failed, none, retry, shownName, isNamed } = usePublicationMatches(
        typed,
        countries[0] ?? getLocales()[0]?.regionCode ?? '',
        (o) => has(o) || isMuted(o),
    );
    const add = useAdd(props);
    const room = useRoom(headerHeight);
    const pick = (o: Outlet) =>
        add([publicationPageId(o.id)], () => {
            const pub = { publisherId: o.id, rawName: o.name, countryCode: o.countryCode };
            // A returning reader's Not preferred stays: here the tab is all that is asked for.
            return isSetupOn() && !(isSetupAgain() && isMuted(o)) ? followWithTab(pub) : addPublicationTab(pub);
        });
    // Only one named in full, once every match is in: never a row the reader has not seen.
    useReturn(waiting, rows.length, props.onNothing, () => {
        const named = waiting ? [] : rows.filter(isNamed);
        if (named.length !== 1) return false;
        pick(named[0]);
        return true;
    });
    if (!rows.length && !waiting && !failed && !none) return null;
    return (
        <Matches>
            <PublicationMatchList
                room={room}
                query={query}
                rows={rows}
                has={has}
                labelOf={(o) => (has(o) ? shownName(o) : t('nav.arrange.addA11y', { name: shownName(o) }))}
                onPick={pick}
                searching={waiting}
                failed={failed}
                onRetry={retry}
                noMatch={none}
                testID="explore-add"
            />
        </Matches>
    );
}

/** iOS sets a field's text at the bottom of its line, about 2 pt under the middle. */
const FIELD_LIFT = Platform.OS === 'ios' ? 4 : 0;

const styles = StyleSheet.create({
    // The switch's row, so nothing under it moves; the box lines up with the tabs.
    row: { flexDirection: 'row', alignItems: 'center', height: HEADER_TRACK_HEIGHT, marginHorizontal: CHIP_ROW_INSET - HEADER_SIDE_PAD },
    box: { flex: 1, height: 46, borderRadius: 23, borderWidth: 1, flexDirection: 'row', alignItems: 'center', gap: 8, paddingStart: 13, paddingEnd: 4 },
    // Always a lineHeight: iOS reuses text fields, and one that sets none draws its placeholder at the last
    // field's (setup's 45).
    input: { flex: 1, fontSize: 16, lineHeight: 23, fontWeight: '400', paddingTop: 0, paddingBottom: FIELD_LIFT, paddingHorizontal: 0 },
    clear: { width: 36, height: 44, alignItems: 'center', justifyContent: 'center' },
    done: { width: 44, height: 44, alignItems: 'flex-end', justifyContent: 'center', marginStart: 14 },
    check: { width: 40, height: 40, borderRadius: 20, borderWidth: 1.5, alignItems: 'center', justifyContent: 'center' },
});
