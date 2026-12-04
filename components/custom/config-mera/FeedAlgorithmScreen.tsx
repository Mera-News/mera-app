import DrillDownHeader from '@/components/custom/config-panel/DrillDownHeader';
import { setFeedAlgo, useFeedAlgo } from '@/components/custom/feed/feed-view-prefs';
import { Group, Help, Row } from '@/components/custom/you/rows';
import { ScrollView } from '@/components/ui/scroll-view';
import { Switch } from '@/components/ui/switch';
import { useListEndClearance } from '@/lib/navigation/tab-bar';
import { useColors } from '@/lib/theme/tokens';
import React from 'react';
import { useTranslation } from 'react-i18next';
import { View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

/**
 * Settings > Feed algorithm: automatic insert, one settings row (`feed_algo`).
 * The Feed starts a new session at the top on any change.
 */
const FeedAlgorithmScreen: React.FC<{ onBack: () => void }> = ({ onBack }) => {
  const { t } = useTranslation();
  const colors = useColors();
  const insets = useSafeAreaInsets();
  const endClearance = useListEndClearance();
  const algo = useFeedAlgo();

  return (
    <View style={{ flex: 1, backgroundColor: colors.base }}>
      <View style={{ flex: 1, paddingTop: insets.top }}>
        <DrillDownHeader title={t('feedAlgorithm.screenTitle')} onBack={onBack} backTestID="feed-algorithm-back" />
        <View style={{ flex: 1 }}>
          <ScrollView
            className="flex-1"
            showsVerticalScrollIndicator={false}
            contentContainerStyle={{ paddingHorizontal: 14, paddingBottom: endClearance }}
          >
            <View style={{ marginTop: 12, marginBottom: 12 }}>
              <Help>{t('feedAlgorithm.intro')}</Help>
            </View>
            <Group>
              <Row
                title={t('feedAlgorithm.autoTitle')}
                subtitle={t('feedAlgorithm.autoHint')}
                trailing={
                  <Switch
                    testID="feed-algorithm-auto"
                    value={algo.autoInsert}
                    onToggle={(on: boolean) => setFeedAlgo({ autoInsert: on })}
                    size="md"
                  />
                }
              />
            </Group>
          </ScrollView>
        </View>
      </View>
    </View>
  );
};

export default FeedAlgorithmScreen;
