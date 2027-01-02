// Free (Mera AI off): every way into the chat is refused at the store and routed by the app host,
// never opened. Eligible for the trial -> the For You tab (the locked screen); trial used -> the
// RevenueCat paywall. Real host, real subscription and floating-chat stores; only navigation is faked.
import { renderHook } from '@testing-library/react-native';
import { router } from 'expo-router';
import fs from 'fs';
import path from 'path';

import { useArticleActions } from '@/components/custom/cards/use-article-actions';
import { runNotificationAction, shownActions, tapNotification } from '@/components/custom/notifications/notification-actions';
import { navigateToPage } from '@/components/custom/nav/navigate-to-page';
import { ProcessingMode } from '@/lib/generated/graphql-types';
import { getSetting, setSetting } from '@/lib/database/services/setting-service';
import { chatRunsInCloud } from '@/lib/llm/chat-cloud';
import { cloudChatStream, cloudComplete } from '@/lib/llm/cloudComplete';
import { prewarmCloudChat } from '@/lib/llm/prewarm';
import { useMeraProtocolStore } from '@/lib/stores/mera-protocol-store';
import { useFloatingChatStore } from '@/lib/stores/floating-chat-store';
import { useSubscriptionStore } from '@/lib/stores/subscription-store';
import { hydrateMeraAi, resetMeraAi } from '@/lib/subscription/use-mera-ai';
import { PAYWALL_ROUTE } from '@/lib/subscription/mera-ai-navigation';
import { __resetMeraAiAccessForTests } from '@/lib/subscription/ai-access-gate';
import { server } from '@/test/helpers';
import { RELEVANCE_MODEL } from '@/lib/mera-protocol-toolkit/core/model-catalog';
import { placeDownloadedModel, resetFileSystem } from '@/test/helpers/fs';
import { installOnDeviceLlm } from '@/test/helpers/on-device-llm';
import '@/lib/app-host';

jest.mock('expo-file-system', () => require('@/test/helpers/fs').fileSystemModule);
jest.mock('@/modules/mera-on-device-llm', () => require('@/test/helpers/on-device-llm').onDeviceLlmModule);
jest.mock('@/components/custom/nav/navigate-to-page', () => ({ navigateToPage: jest.fn() }));

const ARTICLE = { kind: 'article-suggestion', articleId: 'a1', suggestionId: 's1', articleTitle: 'T' } as const;

function goFree(eligible: boolean) {
  useSubscriptionStore.getState().reset();
  resetMeraAi();
  __resetMeraAiAccessForTests();
  useSubscriptionStore.setState({
    serverTier: 'none',
    trialOffer: { eligible, days: 30, endsAt: null },
  });
  (navigateToPage as jest.Mock).mockClear();
  (router.push as jest.Mock).mockClear();
}

const chatClosed = () => {
  expect(useFloatingChatStore.getState().isExpanded).toBe(false);
};
const row = (over: Record<string, unknown>) => ({ id: 'n1', type: 'x', contextJson: '{"a":1}', actionsJson: null, body: 'b', ...over }) as never;

const entries: [string, () => void | Promise<void>][] = [
  ['card Ask Mera', async () => {
    const { result } = await renderHook(() => useArticleActions({ subject: { origin: 'article', surface: 'detail', articleId: 'a1', title: 'T' } }));
    result.current.onAskMera();
  }],
  ['article page Ask Mera (expand)', () => useFloatingChatStore.getState().expand(ARTICLE)],
  ['Tell Mera (feedback chat)', () => useFloatingChatStore.getState().openArticleFeedback({ ...ARTICLE, verdict: 'dislike' }, 'msg')],
  ['tutorial Ask Mera', () => useFloatingChatStore.getState().openArticleFeedback({ kind: 'generic', route: 'tutorials/x/y' }, 'q')],
  ['optimisation plan', () => useFloatingChatStore.getState().openOptimisationPlan()],
  ['notification action: recalibrate', () => runNotificationAction(row({}), { id: 'recalibrate' })],
  ['notification action: add-fact-back', () => runNotificationAction(row({}), { id: 'add-fact-back' })],
  ['notification action: review-plan', () => runNotificationAction(row({}), { id: 'review-plan' })],
  ['notification action: unknown id', () => runNotificationAction(row({}), { id: 'ask', label: 'Ask Mera' })],
  ['notification row tap (context, no action)', () => tapNotification(row({}))],
];

describe.each(entries)('Free: %s', (_name, run) => {
  it('trial on offer: switches to the For You tab, opens no chat', async () => {
    goFree(true);
    await run();
    expect(navigateToPage).toHaveBeenCalledWith('feed');
    expect(router.push).not.toHaveBeenCalledWith(PAYWALL_ROUTE);
    chatClosed();
  });
  it('trial used: opens the paywall, opens no chat', async () => {
    goFree(false);
    await run();
    expect(router.push).toHaveBeenCalledWith(PAYWALL_ROUTE);
    expect(navigateToPage).not.toHaveBeenCalledWith('feed');
    chatClosed();
  });
});

describe('Mera AI switched off by the reader', () => {
  it('goes to For You, where the switch is, even with no free days left', () => {
    goFree(false);
    useSubscriptionStore.setState({ aiOff: true, serverTier: 'individual' });
    useFloatingChatStore.getState().expand(ARTICLE);
    expect(navigateToPage).toHaveBeenCalledWith('feed');
    expect(router.push).not.toHaveBeenCalled();
    chatClosed();
  });
});

describe('Free with On this phone', () => {
  afterEach(() => useMeraProtocolStore.setState({ processingMode: ProcessingMode.Cloud, chatInCloud: false }));

  it('opens the chat and sends nothing to the cloud, a stored cloud chat included', async () => {
    resetFileSystem();
    installOnDeviceLlm();
    placeDownloadedModel(RELEVANCE_MODEL.modelId);
    goFree(true);
    await setSetting('mera_processing_mode', ProcessingMode.OnDevice);
    await setSetting('mera_chat_in_cloud', 'true');
    await hydrateMeraAi();
    const sent: string[] = [];
    const record = ({ request }: { request: Request }) => sent.push(request.url);
    server.events.on('request:start', record);

    useFloatingChatStore.getState().expand(ARTICLE);
    expect(useFloatingChatStore.getState().isExpanded).toBe(true);
    expect(navigateToPage).not.toHaveBeenCalled();
    expect(chatRunsInCloud()).toBe(false);
    prewarmCloudChat({ ping: true, routing: true });
    const messages = [{ role: 'user' as const, content: 'hi' }];
    await expect(cloudComplete({ model: 'm', messages, purpose: 'chat' } as never)).rejects.toMatchObject({ name: 'OnDeviceModeError' });
    await expect(
      (async () => { for await (const _ of cloudChatStream({ model: 'm', messages } as never) as AsyncIterable<unknown>) void _; })(),
    ).rejects.toMatchObject({ name: 'OnDeviceModeError' });
    await new Promise((r) => setTimeout(r, 50));
    server.events.removeListener('request:start', record);
    expect(sent).toEqual([]);
    expect(await getSetting('mera_chat_in_cloud')).toBe('true'); // the saved choice is left alone
    useFloatingChatStore.getState().collapse(); // the store is shared with the cases below
  });
});

describe('Free: notification actions', () => {
  const actions = [{ id: 'review-hygiene' }, { id: 'recalibrate' }, { id: 'add-fact-back' }, { id: 'review-plan' }, { id: 'ask' }];
  const n = row({ actionsJson: JSON.stringify(actions) });

  it('drops every action that opens the chat, keeps the rest', () => {
    goFree(true);
    expect(shownActions(n).map((a) => a.id)).toEqual(['review-hygiene']);
  });
  it('keeps them all while Mera AI is on', () => {
    goFree(true);
    useSubscriptionStore.setState({ serverTier: 'individual' });
    expect(shownActions(n)).toHaveLength(5);
  });
  it('a row whose only action was Ask Mera opens nothing on tap', async () => {
    goFree(true);
    await tapNotification(row({ actionsJson: '[{"id":"recalibrate"}]' }));
    expect(navigateToPage).not.toHaveBeenCalled();
    expect(router.push).not.toHaveBeenCalled();
    chatClosed();
  });
});

describe('Free: no entry bypasses the gated store methods', () => {
  // `toggle`, `setState` and `isExpanded` writes skip the gate, so no app file may use them.
  const roots = ['app', 'components', 'lib'];
  const files: string[] = [];
  const walk = (dir: string) => {
    for (const e of fs.readdirSync(dir, { withFileTypes: true })) {
      const p = path.join(dir, e.name);
      if (e.isDirectory()) walk(p);
      else if (/\.tsx?$/.test(e.name) && !p.includes('/generated/')) files.push(p);
    }
  };
  roots.forEach((r) => walk(path.join(__dirname, '../../../..', r)));

  it('never opens the floating chat except through expand / openArticleFeedback / openOptimisationPlan', () => {
    const offenders = files.filter((f) => {
      const src = fs.readFileSync(f, 'utf8');
      return (
        /useFloatingChatStore\.setState\(/.test(src) ||
        /useFloatingChatStore\.getState\(\)\.toggle\(/.test(src) ||
        /useFloatingChatStore\([^)]*\)\.toggle/.test(src)
      );
    });
    expect(offenders).toEqual([]);
  });
});
