import { MaterialIcons } from '@expo/vector-icons';
import React, { useEffect } from 'react';
import { useTranslation } from 'react-i18next';
import { View } from 'react-native';

import { Button, ButtonText } from '@/components/ui/button';
import { Text } from '@/components/ui/text';
import { releaseSplash } from '@/lib/splash-hold';
import { useColors } from '@/lib/theme/tokens';

interface ErrorFallbackProps {
  error: Error;
  resetError: () => void;
}

export const FullScreenErrorFallback: React.FC<ErrorFallbackProps> = ({
  error,
  resetError,
}) => {
  const { t } = useTranslation();
  const c = useColors();
  // A crash on a start screen: no route or step will end the dark start.
  useEffect(() => releaseSplash('crash'), []);
  return (
    // No fill of its own: this renders INSIDE the route that failed, on the
    // page colour its stack paints.
    <View className="flex-1 items-center justify-center px-6">
      <MaterialIcons name="error-outline" size={64} color={c.negative} />
      <Text className="text-ink text-xl font-semibold mt-6 text-center">
        {t('errors.somethingWentWrong')}
      </Text>
      <Text className="text-ink-2 text-base mt-2 text-center">
        {t('errors.unexpectedError')}
      </Text>
      {__DEV__ && (
        <Text className="text-red-400 text-xs mt-4 text-center px-4">
          {error.message}
        </Text>
      )}
      <Button
        onPress={resetError}
        className="mt-8 bg-ink rounded-full px-6"
        size="lg"
      >
        <MaterialIcons name="refresh" size={18} color={c.base} />
        <ButtonText className="text-page ml-2">{t('common.retry')}</ButtonText>
      </Button>
    </View>
  );
};
