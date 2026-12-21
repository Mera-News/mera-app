// Per-claim sources on the article fact-check card: the verdict badge opens the claim's first
// source, numbered discs open each one (numbered as the shared text numbers them), sources no
// claim points at stay in the bottom list, and rows stored before claims carried sources keep the
// whole list, its rows numbered the same way. Rendered over a row stored through the app's own service.
// Fakes: the system browser sheet (expo-web-browser; the native browser module reports missing).
import { fireEvent, render, waitFor, within } from '@testing-library/react-native';
import * as WebBrowser from 'expo-web-browser';
import { isBrowserAvailable } from 'mera-news-browser';
import React from 'react';
import FactCheckPanel from '@/components/custom/news-detail/FactCheckPanel';
import { useAppLanguageStore } from '@/lib/stores/app-language-store';
import { upsertFactCheck } from '@/lib/database/services/fact-check-record-service';
import type { FactCheckRow } from '@/lib/fact-check/fact-check-types';
import { initI18nEn, signInFixtureAccount } from '@/test/helpers';
import { resetChatModules } from '@/test/integration/chat/_helpers';
import { checkRow } from './kit';

jest.mock('expo-web-browser', () => ({
  openBrowserAsync: jest.fn(() => Promise.resolve({ type: 'opened' })),
  getCustomTabsSupportingBrowsersAsync: jest.fn(),
  WebBrowserPresentationStyle: { PAGE_SHEET: 'pageSheet' },
}));

const REDIRECT = 'https://vertexaisearch.cloud.google.com/grounding-api-redirect/';
const citation = (n: number, over: Record<string, unknown> = {}) => ({
  uri: `${REDIRECT}r${n}`,
  title: `site${n}.com`,
  snippet: null,
  ...over,
});

const sourced = (claims: { claim: string; assessment: string; sources?: number[] | null }[], citations = [citation(0), citation(1), citation(2)]) =>
  checkRow({ claims, citations, recheckAvailableAt: new Date(Date.now() - 1000).toISOString() } as unknown as Partial<FactCheckRow>);

const seed = (row: FactCheckRow) =>
  upsertFactCheck({ articleId: 'a1', factCheckId: String(row._id), articleTitle: 'Server title', status: row.status, payload: row });

const opened = () => (WebBrowser.openBrowserAsync as jest.Mock).mock.calls.map((c) => c[0]);

async function renderPanel() {
  const panel = await render(<FactCheckPanel articleId="a1" />);
  await waitFor(() => expect(panel.getByTestId('fact-check-0-result')).toBeTruthy());
  return panel;
}

beforeAll(initI18nEn);
beforeEach(async () => {
  resetChatModules();
  (isBrowserAvailable as jest.Mock).mockReturnValue(false);
  await signInFixtureAccount();
});
afterEach(() => {
  resetChatModules();
  jest.restoreAllMocks();
});

describe('per-claim sources on the fact-check card', () => {
  it('opens the first source from the badge and each source from its number', async () => {
    await seed(sourced([{ claim: 'Leaders were detained.', assessment: 'supported', sources: [2, 0] }]));
    const panel = await renderPanel();

    const badge = panel.getByTestId('fact-check-0-claim-0-badge');
    expect(badge.props.accessibilityLabel).toBe('Reported elsewhere. Opens site2.com');
    await fireEvent.press(badge);
    await waitFor(() => expect(opened()).toEqual([`${REDIRECT}r2`]));

    const discs = [0, 1].map((n) => panel.getByTestId(`fact-check-0-claim-0-source-${n}`));
    // The share text's numbering: position in the whole sources list.
    expect(within(discs[0]).getByText('3')).toBeTruthy();
    expect(within(discs[1]).getByText('1')).toBeTruthy();
    expect(discs[1].props.accessibilityLabel).toBe('Source 1, site0.com');
    await fireEvent.press(discs[0]);
    await fireEvent.press(discs[1]);
    await waitFor(() => expect(opened()).toEqual([`${REDIRECT}r2`, `${REDIRECT}r2`, `${REDIRECT}r0`]));
  });

  it('shows no number for an index the row does not hold', async () => {
    await seed(sourced([{ claim: 'Leaders were detained.', assessment: 'supported', sources: [1, 7, -1] }]));
    const panel = await renderPanel();

    expect(within(panel.getByTestId('fact-check-0-claim-0-source-0')).getByText('2')).toBeTruthy();
    expect(panel.queryByTestId('fact-check-0-claim-0-source-1')).toBeNull();
  });

  it('keeps the sources no claim points at in the bottom list', async () => {
    await seed(sourced([{ claim: 'Leaders were detained.', assessment: 'supported', sources: [0] }], [citation(0), citation(1)]));
    const panel = await renderPanel();

    const list = panel.getByTestId('fact-check-0-citations');
    expect(within(list).getByText('1 source')).toBeTruthy();
    expect(within(list).getByText('site1.com')).toBeTruthy();
    expect(within(list).queryByText('site0.com')).toBeNull();
    await fireEvent.press(panel.getByTestId('fact-check-0-citation-0'));
    await waitFor(() => expect(opened()).toEqual([`${REDIRECT}r1`]));
  });

  it('numbers the bottom list rows with the positions the claim buttons use', async () => {
    await seed(
      sourced(
        [{ claim: 'Leaders were detained.', assessment: 'supported', sources: [2] }],
        [citation(0), citation(1, { uri: 'http://insecure.example/x' }), citation(2), citation(3)],
      ),
    );
    const panel = await renderPanel();

    // Shareable list skips the insecure source: site0 1, site2 2, site3 3.
    expect(within(panel.getByTestId('fact-check-0-claim-0-source-0')).getByText('2')).toBeTruthy();
    const rows = [0, 1, 2].map((n) => panel.getByTestId(`fact-check-0-citation-${n}`));
    expect(within(rows[0]).getByText('1')).toBeTruthy();
    expect(rows[0].props.accessibilityLabel).toBe('Source 1, site0.com');
    // A source that cannot be shared has no number.
    expect(within(rows[1]).queryByTestId('fact-check-0-citation-1-number')).toBeNull();
    expect(within(rows[2]).getByText('3')).toBeTruthy();
  });

  it('numbers in the app language digits', async () => {
    await seed(sourced([{ claim: 'Leaders were detained.', assessment: 'supported', sources: [0] }], [citation(0), citation(1)]));
    useAppLanguageStore.setState({ appLanguage: 'fa' });
    const panel = await renderPanel();

    expect(within(panel.getByTestId('fact-check-0-citation-0')).getByText('۲')).toBeTruthy();
  });

  it('draws no bottom list when every source is beside a claim', async () => {
    await seed(sourced([{ claim: 'Leaders were detained.', assessment: 'supported', sources: [0, 1] }], [citation(0), citation(1)]));
    const panel = await renderPanel();

    expect(panel.queryByTestId('fact-check-0-citations')).toBeNull();
  });

  it('draws a plain badge for a claim nothing grounded', async () => {
    await seed(
      sourced([
        { claim: 'The party was founded in May.', assessment: 'unverifiable', sources: [] },
        { claim: 'Leaders were detained.', assessment: 'supported', sources: [0] },
      ]),
    );
    const panel = await renderPanel();

    const plain = panel.getByTestId('fact-check-0-claim-0');
    expect(within(plain).getByText('Only on this site')).toBeTruthy();
    expect(panel.queryByTestId('fact-check-0-claim-0-badge')).toBeNull();
    expect(panel.queryByTestId('fact-check-0-claim-0-source-0')).toBeNull();
    await fireEvent.press(within(plain).getByText('Only on this site'));
    expect(opened()).toEqual([]);
  });

  it('keeps the bottom list on an older row, labelled by title, not the redirect host', async () => {
    await seed(sourced([{ claim: 'Leaders were detained.', assessment: 'supported' }]));
    const panel = await renderPanel();

    expect(panel.queryByTestId('fact-check-0-claim-0-badge')).toBeNull();
    expect(panel.getByText('3 sources')).toBeTruthy();
    expect(panel.getByText('site0.com')).toBeTruthy();
    expect(panel.queryByText('vertexaisearch.cloud.google.com')).toBeNull();
    await fireEvent.press(panel.getByTestId('fact-check-0-citation-1'));
    await waitFor(() => expect(opened()).toEqual([`${REDIRECT}r1`]));
  });
});
