// Fast or Thinking over the composer: Fast by default, kept in the chat mode store, and absent when chat
// runs on the phone.
import { act, fireEvent, render, screen } from '@testing-library/react-native';
import React from 'react';
import { ChatModeChip } from '@/components/custom/floating-chat/ChatModeChip';
import { ProcessingMode } from '@/lib/generated/graphql-types';
import { useChatModeStore } from '@/lib/stores/chat-mode-store';
import { useMeraProtocolStore } from '@/lib/stores/mera-protocol-store';
import { initI18nEn } from '@/test/helpers';

const selected = (id: string) => screen.getByTestId(id).props.accessibilityState.selected;

beforeAll(initI18nEn);
beforeEach(() => {
    useChatModeStore.setState({ thinking: false });
    useMeraProtocolStore.setState({ processingMode: ProcessingMode.Cloud, chatInCloud: false } as never);
});

describe('ChatModeChip', () => {
    it('is Fast by default and switches to Thinking', async () => {
        await render(<ChatModeChip />);
        expect(selected('chat-mode-fast')).toBe(true);
        expect(screen.getByLabelText('Mode: Thinking')).toBeTruthy();
        await fireEvent.press(screen.getByTestId('chat-mode-thinking'));
        expect(useChatModeStore.getState().thinking).toBe(true);
        expect(selected('chat-mode-thinking')).toBe(true);
        expect(selected('chat-mode-fast')).toBe(false);
    });

    it('is hidden when chat runs on the phone', async () => {
        useMeraProtocolStore.setState({ processingMode: ProcessingMode.OnDevice, chatInCloud: false } as never);
        await render(<ChatModeChip />);
        expect(screen.queryByTestId('chat-mode')).toBeNull();
        await act(async () => useMeraProtocolStore.setState({ chatInCloud: true } as never));
        expect(screen.getByTestId('chat-mode')).toBeTruthy();
    });
});
