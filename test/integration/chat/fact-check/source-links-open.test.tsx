// A fact check's links with the in-app browser present: the "Fact check ready" toast is drawn over an open
// browser page too, and its button puts the article above that page. The links there must still open.
// Fakes: the native browser module and expo-router's push (the shared setup's mocks).
import { act, fireEvent, render, waitFor } from '@testing-library/react-native';
import { router } from 'expo-router';
import { isBrowserAvailable } from 'mera-news-browser';
import React from 'react';
import QuickFactCheckCard from '@/components/custom/floating-chat/QuickFactCheckCard';
import FactCheckPanel from '@/components/custom/news-detail/FactCheckPanel';
import { runNotificationAction } from '@/components/custom/notifications/notification-actions';
import { openPublisherSite, resolveBrowserRequest } from '@/lib/browser/open-site';
import { upsertFactCheck } from '@/lib/database/services/fact-check-record-service';
import { notify } from '@/lib/database/services/notification-service';
import type { FactCheckRow } from '@/lib/fact-check/fact-check-types';
import { useFloatingChatStore, type QuickFactCheckEntry } from '@/lib/stores/floating-chat-store';
import { toastManager } from '@/lib/toast-manager';
import { initI18nEn, signInFixtureAccount } from '@/test/helpers';
import { resetChatModules } from '@/test/integration/chat/_helpers';
import { checkRow } from './kit';

const LINK = `https://vertexaisearch.cloud.google.com/grounding-api-redirect/${'AUZIYQ-_x'.repeat(28)}`;
const push = router.push as jest.Mock;
const sites = () => push.mock.calls.map(([to]) => to).filter((to) => to.pathname === '/logged-in/browser');

async function renderPanel() {
  const row = checkRow({
    claims: [{ claim: 'Leaders were detained.', assessment: 'supported', sources: [0] }],
    citations: [{ title: 'nctv.nl', uri: LINK, snippet: null }],
  } as unknown as Partial<FactCheckRow>);
  await upsertFactCheck({ articleId: 'a1', factCheckId: String(row._id), articleTitle: 'T', status: row.status, payload: row });
  const panel = await render(<FactCheckPanel articleId="a1" />);
  await waitFor(() => expect(panel.getByTestId('fact-check-0-result')).toBeTruthy());
  return panel;
}

/** The press is not awaited: its handler's promise ends when the browser closes. */
const press = (el: Parameters<typeof fireEvent.press>[0]) => act(async () => void fireEvent.press(el));

beforeAll(initI18nEn);
beforeEach(async () => {
  resetChatModules();
  (isBrowserAvailable as jest.Mock).mockReturnValue(true);
  await signInFixtureAccount();
});
afterEach(() => {
  sites().forEach((to) => resolveBrowserRequest(to.params.requestId));
  (isBrowserAvailable as jest.Mock).mockReturnValue(false);
  resetChatModules();
  jest.restoreAllMocks();
});

describe('fact-check links', () => {
  it.each(['claim-0-badge', 'claim-0-source-0', 'citation-0'])('opens %s on an article put above an open browser page', async (id) => {
    void openPublisherSite({ url: 'https://pub.com/story' });
    const row = await notify({
      type: 'fact_check_done', source: 'fact-check', title: 'factCheck.notify.title', body: 'factCheck.notify.bodyFound',
      context: { articleId: 'a1' }, actions: [{ id: 'open-fact-check', labelKey: 'factCheck.notify.open' }],
    });
    await runNotificationAction(row!, { id: 'open-fact-check', labelKey: 'factCheck.notify.open' });
    expect(push).toHaveBeenLastCalledWith({ pathname: '/logged-in/article-detail', params: { articleId: 'a1' } });
    const panel = await renderPanel();
    const later = Date.now() + 5_000;
    jest.spyOn(Date, 'now').mockReturnValue(later);

    await press(panel.getByTestId(`fact-check-0-${id}`));
    expect(sites().map((to) => to.params.url)).toEqual([expect.stringContaining('https://pub.com/story'), LINK]);
  });

  it('opens one browser for a double tap', async () => {
    const panel = await renderPanel();
    await press(panel.getByTestId('fact-check-0-citation-0'));
    await press(panel.getByTestId('fact-check-0-citation-0'));
    expect(sites()).toHaveLength(1);
  });

  it('says so when the page cannot open', async () => {
    const said = jest.spyOn(toastManager, 'showError').mockImplementation(() => undefined);
    push.mockImplementationOnce(() => { throw new Error('no route'); });
    const panel = await renderPanel();
    await press(panel.getByTestId('fact-check-0-citation-0'));
    expect(said).toHaveBeenCalledWith('Something went wrong', '');
  });

  it('closes the chat, which covers the browser, before a source opens from it', async () => {
    useFloatingChatStore.setState({ isExpanded: true });
    const entry = {
      id: 'q1', mode: 'quick', label: 'A claim', claim: 'A claim', status: 'done', createdAt: 0,
      answer: { outcome: 'answered', verdict: null, summary: 'S', citations: [{ uri: LINK, title: 'nctv.nl' }] },
    } as unknown as QuickFactCheckEntry;
    const card = await render(<QuickFactCheckCard entry={entry} />);
    await press(card.getByText('1. nctv.nl'));
    expect(sites().map((to) => to.params.url)).toEqual([LINK]);
    expect(useFloatingChatStore.getState().isExpanded).toBe(false);
  });
});
