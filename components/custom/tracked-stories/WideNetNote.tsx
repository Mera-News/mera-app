import { DECORATIVE_ICON_A11Y } from '@/components/custom/decorative-icon';
import { Text } from '@/components/ui/text';
import { themedStyles, useColors } from '@/lib/theme/tokens';
import { MaterialIcons } from '@expo/vector-icons';
import React from 'react';
import { useTranslation } from 'react-i18next';
import { StyleSheet, View } from 'react-native';

/**
 * The panel the story header's i opens: a few articles may be only loosely related, by design
 * (Mera would rather show one extra than miss one), and how to remove one.
 */
const WideNetNote: React.FC = () => {
  const { t } = useTranslation();
  const styles = useStyles();
  const colors = useColors();

  return (
    <View style={styles.panel} testID="story-wide-net-open">
      <View style={styles.titleRow}>
        <MaterialIcons {...DECORATIVE_ICON_A11Y} name="info-outline" size={18} color={colors.ink2} />
        <Text size="sm" bold style={styles.title} accessibilityRole="header">
          {t('trackedStories.wideNetTitle')}
        </Text>
      </View>
      <Text size="sm" style={styles.body}>
        {t('trackedStories.wideNetBody')}
      </Text>
      <Text size="sm" style={styles.body}>
        {t('trackedStories.wideNetRemove', { action: t('trackedStories.removeMemberAction') })}
      </Text>
    </View>
  );
};

const useStyles = themedStyles((c, mode) =>
  StyleSheet.create({
    panel: {
      marginHorizontal: 16,
      paddingHorizontal: 14,
      paddingVertical: 12,
      gap: 6,
      borderRadius: 12,
      borderWidth: StyleSheet.hairlineWidth,
      borderColor: c.panelBorder,
      backgroundColor: mode === 'light' ? c.panel : c.surface,
    },
    titleRow: { flexDirection: 'row', alignItems: 'center', gap: 8 },
    title: { flex: 1, color: c.ink },
    body: { color: c.ink2 },
  }),
);

export default WideNetNote;
