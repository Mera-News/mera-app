import { SHEET } from '@/components/custom/cards/sheet-metrics';
import { Text } from '@/components/ui/text';
import type { AskTarget } from '@/lib/browser/external-target';
import { useColors } from '@/lib/theme/tokens';
import React from 'react';
import { useTranslation } from 'react-i18next';
import { Platform, Pressable, View } from 'react-native';

const FRAME = 44;

const STATEMENT = {
  appStore: 'browser.ask.appStore',
  googlePlay: 'browser.ask.googlePlay',
  whatsapp: 'browser.ask.whatsapp',
  phone: 'browser.ask.phone',
  messages: 'browser.ask.messages',
  email: 'browser.ask.email',
  payment: 'browser.ask.payment',
  app: 'browser.ask.app',
  signIn: 'browser.ask.signIn',
  download: 'browser.ask.download',
} as const satisfies Record<AskTarget, string>;

/** The top-bar panel for a page that wants another app or a download without a tap: one statement, two buttons. */
const BrowserAskPanel: React.FC<{ target: AskTarget; onAnswer: (open: boolean) => void }> = ({ target, onAnswer }) => {
  const { t } = useTranslation();
  const colors = useColors();
  return (
    <View style={{ paddingHorizontal: SHEET.rowInset, paddingVertical: SHEET.section, gap: 12 }}>
      <Text style={[SHEET.label, { color: colors.ink }]}>{t(STATEMENT[target === 'googlePlay' && Platform.OS === 'ios' ? 'app' : target])}</Text>
      <View style={{ flexDirection: 'row', justifyContent: 'flex-end', gap: 8 }}>
        <Pressable
          testID="browser-ask-notnow"
          accessibilityRole="button"
          onPress={() => onAnswer(false)}
          style={{ minHeight: FRAME, paddingHorizontal: 16, justifyContent: 'center' }}
        >
          <Text style={{ color: colors.ink2, fontSize: 15, lineHeight: 22 }}>{t('notificationCenter.update.notNow')}</Text>
        </Pressable>
        <Pressable
          testID="browser-ask-open"
          accessibilityRole="button"
          onPress={() => onAnswer(true)}
          style={{ minHeight: FRAME, paddingHorizontal: 20, justifyContent: 'center', borderRadius: 22, backgroundColor: colors.ink }}
        >
          <Text style={{ color: colors.onAccent, fontSize: 15, lineHeight: 22, fontWeight: '600' }}>
            {t(target === 'download' ? 'browser.ask.downloadButton' : 'browser.ask.open')}
          </Text>
        </Pressable>
      </View>
    </View>
  );
};

export default React.memo(BrowserAskPanel);
