// View original for one screen or sheet: while on, its headlines (TranslatableDynamic) and
// publication names (usePublicationName) show as published. Screen state only: it is never
// stored and it is off again once the reader leaves. The button exists only while something
// on the screen is translated, which the drawn headlines and names report themselves.

import { DECORATIVE_ICON_A11Y } from '@/components/custom/decorative-icon';
import { Pressable } from '@/components/ui/pressable';
import { Text } from '@/components/ui/text';
import { useIsFocusedSafe } from '@/lib/hooks/use-is-focused-safe';
import { useSetupOn } from '@/lib/setup/setup-store';
import {
    useDisplayPublication,
    useOriginalPublicationStore,
    usePublicationDisplayStore,
    useShownPublication,
} from '@/lib/stores/publication-display-store';
import { useColors } from '@/lib/theme/tokens';
import { MaterialIcons } from '@expo/vector-icons';
import React, { createContext, useCallback, useContext, useEffect, useMemo, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { type StyleProp, StyleSheet, View, type ViewStyle } from 'react-native';

export interface OriginalViewValue {
    readonly on: boolean;
    /** Something drawn under this view has an original that differs from what shows. */
    readonly available: boolean;
    readonly toggle: () => void;
    readonly report: () => () => void;
}

export const OriginalViewContext = createContext<OriginalViewValue | null>(null);

/** One screen's state. `active` false (a closed sheet) or a lost focus turns it off. */
export function useOriginalView(active = true): OriginalViewValue {
    const focused = useIsFocusedSafe();
    // Setup gains no buttons.
    const setupOn = useSetupOn();
    const [picked, setPicked] = useState(false);
    const [count, setCount] = useState(0);
    useEffect(() => {
        if (!focused || !active) setPicked(false);
    }, [focused, active]);
    const toggle = useCallback(() => setPicked((v) => !v), []);
    const report = useCallback(() => {
        setCount((n) => n + 1);
        return () => setCount((n) => n - 1);
    }, []);
    const on = picked && !setupOn;
    const available = count > 0 && !setupOn;
    return useMemo(() => ({ on, available, toggle, report }), [on, available, toggle, report]);
}

/** A screen that needs no state of its own beyond the view. */
export function OriginalViewScope({ children, active }: { readonly children: React.ReactNode; readonly active?: boolean }) {
    return <OriginalViewContext.Provider value={useOriginalView(active)}>{children}</OriginalViewContext.Provider>;
}

export function useReportTranslated(differs: boolean): void {
    const report = useContext(OriginalViewContext)?.report;
    useEffect(() => (differs ? report?.() : undefined), [differs, report]);
}

/**
 * A publication name as this screen shows it: the publication's own while the view (or `original`,
 * an article's own toggle) is on. Its own name is asked for with the shown one, so turning the
 * view on fetches nothing. Display only: the raw name stays the key.
 */
export function usePublicationName(name: string, original = false): string {
    const view = useContext(OriginalViewContext);
    const shown = useDisplayPublication(name);
    const own = useShownPublication(view || original ? name : '', true);
    useReportTranslated(!!own && own !== shown);
    return original || view?.on ? own || shown : shown;
}

/** `usePublicationName` for a place where a hook cannot sit (inside `.map`). Nest it in a <Text>. */
export function PublicationName({ name }: { readonly name: string }) {
    return <>{usePublicationName(name)}</>;
}

/**
 * Both names of every entry of a list, in one batch: rows not drawn yet are shared and searched
 * too. Returns how to read one, for a share text built outside the rows.
 */
export function usePublicationNames(names: readonly string[], view: OriginalViewValue): (name: string) => string {
    const { on, report } = view;
    const shown = usePublicationDisplayStore((s) => s.names);
    const own = useOriginalPublicationStore((s) => s.names);
    useEffect(() => {
        for (const n of names) {
            usePublicationDisplayStore.getState().request(n);
            useOriginalPublicationStore.getState().request(n);
        }
    }, [names]);
    const differs = names.some((n) => !!own[n] && own[n] !== (shown[n] ?? n));
    useEffect(() => (differs ? report() : undefined), [differs, report]);
    return useCallback((n: string) => (on && own[n]) || shown[n] || n, [on, own, shown]);
}

/**
 * The button, at the end of a screen's header row. `compact` is the glyph alone, filled while on,
 * for a row with no room for the words.
 */
export function OriginalToggle({ compact = false, style }: { readonly compact?: boolean; readonly style?: StyleProp<ViewStyle> }) {
    const view = useContext(OriginalViewContext);
    const { t } = useTranslation();
    const c = useColors();
    if (!view || !(view.available || view.on)) return null;
    const label = view.on ? t('clusterDetail.showTranslation') : t('clusterDetail.showOriginal');
    const ink = compact && view.on ? c.onAccent : c.ink2;
    return (
        <Pressable
            testID="original-toggle"
            onPress={view.toggle}
            accessibilityRole="button"
            accessibilityLabel={label}
            accessibilityState={{ selected: view.on }}
            style={[styles.frame, style]}
        >
            <View style={[compact ? styles.circle : styles.pill, { backgroundColor: compact && view.on ? c.accent : c.surfaceRaised }]}>
                <MaterialIcons {...DECORATIVE_ICON_A11Y} name="translate" size={compact ? 18 : 12} color={ink} />
                {compact ? null : (
                    <Text size="xs" style={{ color: ink }}>
                        {label}
                    </Text>
                )}
            </View>
        </Pressable>
    );
}

const styles = StyleSheet.create({
    frame: { minWidth: 44, minHeight: 44, alignItems: 'center', justifyContent: 'center', flexShrink: 1 },
    circle: { width: 34, height: 34, borderRadius: 17, alignItems: 'center', justifyContent: 'center' },
    pill: { flexDirection: 'row', alignItems: 'center', gap: 4, paddingHorizontal: 10, paddingVertical: 4, borderRadius: 999 },
});
