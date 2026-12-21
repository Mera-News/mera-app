import { Pressable } from '@/components/ui/pressable';
import { Text } from '@/components/ui/text';
import { useChatCanThink } from '@/lib/llm/chat-cloud';
import { useChatModeStore } from '@/lib/stores/chat-mode-store';
import { useColors } from '@/lib/theme/tokens';
import React from 'react';
import { useTranslation } from 'react-i18next';
import { View } from 'react-native';

/** Fast or Thinking, over the composer. Only where the chat model in use can think: a phone model never does,
 *  and the transports never ask a harness with `thinking` off (Qwen3.6), so there the switch would do nothing. */
export function ChatModeChip() {
    const { t } = useTranslation();
    const colors = useColors();
    const canThink = useChatCanThink();
    const thinking = useChatModeStore((s) => s.thinking);
    if (!canThink) return null;
    // A segmented pair, not a menu chip: no Modal for two choices.
    const option = (on: boolean, label: string, testID: string) => {
        const picked = on === thinking;
        return (
            <Pressable
                testID={testID}
                accessibilityRole="radio"
                accessibilityState={{ selected: picked }}
                accessibilityLabel={`${t('floatingChat.modeTitle')}: ${label}`}
                onPress={() => useChatModeStore.getState().setThinking(on)}
                style={{ minHeight: 32, paddingHorizontal: 12, justifyContent: 'center', borderRadius: 999, backgroundColor: picked ? colors.surfaceRaised : 'transparent' }}
            >
                <Text style={{ color: picked ? colors.ink : colors.ink2, fontSize: 13, fontWeight: picked ? '600' : '400' }}>{label}</Text>
            </Pressable>
        );
    };
    return (
        <View
            testID="chat-mode"
            accessibilityRole="radiogroup"
            accessibilityLabel={t('floatingChat.modeTitle')}
            style={{ flexDirection: 'row', alignSelf: 'flex-start', marginHorizontal: 16, marginBottom: 6, padding: 2, gap: 2, borderRadius: 999, borderWidth: 1, borderColor: colors.line }}
        >
            {option(false, t('floatingChat.modeFast'), 'chat-mode-fast')}
            {option(true, t('floatingChat.modeThinking'), 'chat-mode-thinking')}
        </View>
    );
}
