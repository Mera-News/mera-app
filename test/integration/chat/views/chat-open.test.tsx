// The chat opens as one piece: no spinner while the thread is prepared, the hide-keyboard button
// already in its place, a status pill as wide as its longest word, and no stray mark drawn before
// the Mera button's position is known.
import { act, render, screen } from '@testing-library/react-native';
import React from 'react';
import { Keyboard, StyleSheet, View } from 'react-native';
import { GestureHandlerRootView } from 'react-native-gesture-handler';
import ChatPopover from '@/components/custom/floating-chat/ChatPopover';
import MeraChatSession from '@/components/custom/floating-chat/MeraChatSession';
import ReadinessBadge from '@/components/custom/floating-chat/ReadinessBadge';
import { PromptInput } from '@/components/ui/chat-ai';
import * as conversations from '@/lib/database/services/conversation-service';
import { useFloatingChatStore } from '@/lib/stores/floating-chat-store';
import { initI18nEn } from '@/test/helpers';
import { resetChatModules } from '@/test/integration/chat/_helpers';

jest.mock('react-native-keyboard-controller', () => require('react-native-keyboard-controller/jest'));
// The morph never advances: the panel stays at its first frame.
jest.mock('react-native-reanimated', () => {
  const actual = jest.requireActual('react-native-reanimated/mock');
  return {
    ...actual, __esModule: true, default: actual.default ?? actual,
    useReducedMotion: () => false, useAnimatedStyle: (f: () => unknown) => f(),
    withTiming: () => 0, makeMutable: (v: unknown) => ({ value: v }),
  };
});
jest.mock('@/components/custom/MeraLogo', () => ({ __esModule: true, default: () => null }));
jest.mock('@/components/custom/floating-chat/AboutMeraModal', () => ({ __esModule: true, default: () => null }));

beforeAll(initI18nEn);
beforeEach(() => resetChatModules());

it('draws no spinner while the thread is being prepared', async () => {
  // Held at the conversation row, the state between the open and the thread.
  jest.spyOn(conversations, 'createConversation').mockReturnValue(new Promise(() => {}));
  await render(<MeraChatSession />);
  expect(screen.queryByText('Starting chat...')).toBeNull();
});

it('keeps the hide-keyboard button in place, live only while the keyboard is up', async () => {
  const listeners: Record<string, () => void> = {};
  jest.spyOn(Keyboard, 'addListener').mockImplementation(((event: string, cb: () => void) => {
    listeners[event] = cb;
    return { remove: () => {} };
  }) as never);
  await render(<PromptInput onSubmit={() => {}} />);
  const button = () => screen.getByTestId('chat-hide-keyboard');
  expect(button().props.accessibilityState).toMatchObject({ disabled: true });
  await act(async () => listeners.keyboardDidShow());
  expect(button().props.accessibilityState).toMatchObject({ disabled: false });
});

it('holds the room of the longest status word', async () => {
  await render(
    <ReadinessBadge label="Ready" tone="positive" icon="check" spinning={false} reserve={['Warming up', 'Ready', 'Error']} />,
  );
  expect(screen.getByText('Warming up', { includeHiddenElements: true })).toBeTruthy();
});

it('hides the riding mark until the Mera button has a position, and writes no loose question mark', async () => {
  useFloatingChatStore.setState({ bubbleCenter: { x: 0, y: 0 } });
  await render(
    <GestureHandlerRootView>
      <ChatPopover>
        <View />
      </ChatPopover>
    </GestureHandlerRootView>,
  );
  await act(() => useFloatingChatStore.getState().expand());
  const mark = screen.getByTestId('chat-riding-mark', { includeHiddenElements: true });
  expect(StyleSheet.flatten(mark.props.style).opacity).toBe(0);
  expect(screen.getByTestId('chat-header-ai-subtitle').props.children).toBe('An AI, not a person');
});
