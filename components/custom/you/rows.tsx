// The flat list look shared by the You pages and Settings: a group of rows
// with no line between them (title, optional sub-line, trailing value, badge or
// chevron), a small intro line under a page title, and a section label.
import BetaBadge from '@/components/custom/BetaBadge';
import TranslatableDynamic from '@/components/custom/TranslatableDynamic';
import { Pressable } from '@/components/ui/pressable';
import { Text } from '@/components/ui/text';
import { useColors } from '@/lib/theme/tokens';
import { MaterialIcons } from '@expo/vector-icons';
import React from 'react';
import { useTranslation } from 'react-i18next';
import { I18nManager, StyleSheet, View, type StyleProp, type ViewStyle } from 'react-native';

/** A forward chevron that points the reading direction (mirrored in RTL). */
export const ForwardChevron: React.FC<{ readonly color?: string; readonly size?: number }> = ({ color, size = 18 }) => {
    const colors = useColors();
    return (
        <MaterialIcons
            name="chevron-right"
            size={size}
            color={color ?? colors.ink3}
            style={I18nManager.isRTL ? { transform: [{ scaleX: -1 }] } : undefined}
        />
    );
};

/** Rows on the page ground. No lines between them (owner): spacing alone separates rows and groups. */
export const Group: React.FC<{
    readonly children: React.ReactNode;
    readonly testID?: string;
    readonly style?: StyleProp<ViewStyle>;
    /** Profile's look (owner): the rows on a rounded surface card, still with no lines. */
    readonly card?: boolean;
}> = ({ children, testID, style, card = false }) => {
    const colors = useColors();
    const rows = React.Children.toArray(children).filter(Boolean);
    return (
        <View
            testID={testID}
            style={card ? [{ borderRadius: 16, backgroundColor: colors.surface, overflow: 'hidden' }, style] : style}
        >
            {rows.map((row, i) => (
                <View key={i}>{row}</View>
            ))}
        </View>
    );
};

export interface RowProps {
    readonly title: string;
    /** User data (a fact, a place name): translated on the fly, never `t()`. */
    readonly translatable?: boolean;
    readonly bold?: boolean;
    readonly titleColor?: string;
    readonly subtitle?: string;
    /** A red Beta line under the title: the row is about something that runs on this phone (D30). */
    readonly beta?: boolean;
    /** Grey text on the trailing side ("5 topics", "Off"). */
    readonly value?: string;
    /** Anything else on the trailing side (a badge, a switch). */
    readonly trailing?: React.ReactNode;
    readonly leadingIcon?: keyof typeof MaterialIcons.glyphMap;
    /** Makes the row a button (with a chevron unless `hideChevron`). */
    readonly onPress?: () => void;
    readonly hideChevron?: boolean;
    readonly titleLines?: number;
    readonly testID?: string;
    /** Ignores presses (and tells screen readers) while a long action runs. */
    readonly disabled?: boolean;
    /** What a press does, when the title and subtitle do not say. */
    readonly accessibilityHint?: string;
}

export const Row: React.FC<RowProps> = ({
    title,
    translatable = false,
    bold = false,
    titleColor,
    subtitle,
    beta = false,
    value,
    trailing,
    leadingIcon,
    onPress,
    hideChevron = false,
    titleLines = 2,
    testID,
    disabled = false,
    accessibilityHint,
}) => {
    const colors = useColors();
    const { t } = useTranslation();
    const titleStyle = { color: titleColor ?? colors.ink, fontSize: 16, lineHeight: 21, fontWeight: bold ? '700' : '400' } as const;
    const body = (
        <View style={styles.row}>
            {leadingIcon ? <MaterialIcons name={leadingIcon} size={20} color={colors.ink2} /> : null}
            <View style={styles.text}>
                {translatable ? (
                    <TranslatableDynamic text={title} size="md" style={titleStyle} numberOfLines={titleLines} />
                ) : (
                    <Text style={titleStyle} numberOfLines={titleLines}>
                        {title}
                    </Text>
                )}
                {beta ? <BetaBadge variant="subtext" testID={testID ? `${testID}-beta` : undefined} /> : null}
                {subtitle ? (
                    <Text style={{ color: colors.ink2, fontSize: 13, lineHeight: 18, marginTop: 2 }}>{subtitle}</Text>
                ) : null}
            </View>
            {value ? (
                <Text style={{ color: colors.ink3, fontSize: 15 }} numberOfLines={1}>
                    {value}
                </Text>
            ) : null}
            {trailing}
            {onPress && !hideChevron ? <ForwardChevron /> : null}
        </View>
    );
    if (!onPress) return <View testID={testID}>{body}</View>;
    return (
        <Pressable
            testID={testID}
            onPress={onPress}
            disabled={disabled}
            accessibilityState={{ disabled }}
            accessibilityHint={accessibilityHint}
            accessibilityRole="button"
            accessibilityLabel={[title, beta ? t('common.beta') : null, subtitle, value].filter(Boolean).join(', ')}
        >
            {body}
        </Pressable>
    );
};

/** A small rounded count or label (Tidy up "1", a place's role); `positive`
 *  is the green privacy pill (Mera Protocol's value). */
export const Badge: React.FC<{
    readonly label: string;
    readonly icon?: keyof typeof MaterialIcons.glyphMap;
    readonly tone?: 'accent' | 'positive';
}> = ({ label, icon, tone = 'accent' }) => {
    const colors = useColors();
    const ink = tone === 'positive' ? colors.positive : colors.ink2;
    return (
        <View style={[styles.badge, { backgroundColor: colors.surface, borderColor: colors.line }]}>
            {icon ? <MaterialIcons name={icon} size={13} color={ink} /> : null}
            <Text scaleTier="chrome" style={{ color: ink, fontSize: 12, fontWeight: '600' }}>
                {label}
            </Text>
        </View>
    );
};

/** "View all 4 ›", centred under a group's rows. */
export const ViewAll: React.FC<{ readonly label: string; readonly onPress: () => void; readonly testID?: string }> = ({
    label,
    onPress,
    testID,
}) => {
    const colors = useColors();
    return (
        <Pressable
            testID={testID}
            onPress={onPress}
            accessibilityRole="button"
            accessibilityLabel={label}
            style={{ height: 44, flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 2 }}
        >
            <Text style={{ color: colors.accentText, fontSize: 14, fontWeight: '600' }}>{label}</Text>
            <ForwardChevron size={16} color={colors.accentText} />
        </Pressable>
    );
};

/** The grey line under a page title. */
export const Help: React.FC<{ readonly children: React.ReactNode }> = ({ children }) => {
    const colors = useColors();
    return <Text style={{ color: colors.ink2, fontSize: 13, lineHeight: 18, marginHorizontal: 4 }}>{children}</Text>;
};

/** A group's label above it ("General", "Privacy and security"). */
export const GroupLabel: React.FC<{ readonly children: string; readonly color?: string; readonly testID?: string }> = ({
    children,
    color,
    testID,
}) => {
    const colors = useColors();
    return (
        <Text
            testID={testID}
            accessibilityRole="header"
            style={{ color: color ?? colors.ink3, fontSize: 13, lineHeight: 18, fontWeight: '600', marginTop: 14, marginBottom: 6, marginHorizontal: 4 }}
        >
            {children}
        </Text>
    );
};

const styles = StyleSheet.create({
    row: { flexDirection: 'row', alignItems: 'center', gap: 12, minHeight: 48, paddingVertical: 10, paddingHorizontal: 16 },
    text: { flex: 1, minWidth: 0 },
    badge: {
        flexDirection: 'row',
        alignItems: 'center',
        gap: 4,
        height: 22,
        paddingHorizontal: 8,
        borderRadius: 999,
        borderWidth: 1,
    },
});
