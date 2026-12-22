// Per-claim sources on the article fact-check card: the verdict badge opens the claim's first
// source, numbered discs open each one (numbered as the shared text numbers them), the bottom list
// holds every source in number order (Google's grounding terms want them inline and in aggregate),
// and rows stored before claims carried sources keep the whole list unnumbered. Rendered over a row stored through the app's own service.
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

  it('lists every source in number order, the count matching, cited or not', async () => {
    await seed(
      sourced(
        [
          { claim: 'Leaders were detained.', assessment: 'supported', sources: [0, 1] },
          { claim: 'The party was founded in May.', assessment: 'supported', sources: [4] },
        ],
        [citation(0), citation(1), citation(2), citation(3), citation(4)],
      ),
    );
    const panel = await renderPanel();

    const list = panel.getByTestId('fact-check-0-citations');
    expect(within(list).getByText('5 sources')).toBeTruthy();
    await fireEvent.press(panel.getByTestId('fact-check-0-sources-more'));
    const rows = [0, 1, 2, 3, 4].map((n) => panel.getByTestId(`fact-check-0-citation-${n}`));
    rows.forEach((row, n) => {
      expect(within(row).getByText(String(n + 1))).toBeTruthy();
      expect(within(row).getByText(`site${n}.com`)).toBeTruthy();
    });
    await fireEvent.press(rows[0]);
    await waitFor(() => expect(opened()).toEqual([`${REDIRECT}r0`]));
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
    await fireEvent.press(panel.getByTestId('fact-check-0-sources-more'));
    const rows = [0, 1, 2, 3].map((n) => panel.getByTestId(`fact-check-0-citation-${n}`));
    expect(within(rows[0]).getByText('1')).toBeTruthy();
    expect(rows[0].props.accessibilityLabel).toBe('Source 1, site0.com');
    // A source that cannot be shared has no number.
    expect(within(rows[1]).queryByTestId('fact-check-0-citation-1-number')).toBeNull();
    expect(within(rows[2]).getByText('2')).toBeTruthy();
    expect(within(rows[3]).getByText('3')).toBeTruthy();
  });

  it('numbers in the app language digits', async () => {
    await seed(sourced([{ claim: 'Leaders were detained.', assessment: 'supported', sources: [0] }], [citation(0), citation(1)]));
    useAppLanguageStore.setState({ appLanguage: 'fa' });
    const panel = await renderPanel();

    expect(within(panel.getByTestId('fact-check-0-citation-1')).getByText('۲')).toBeTruthy();
  });

  it('keeps the list when every source is beside a claim', async () => {
    await seed(sourced([{ claim: 'Leaders were detained.', assessment: 'supported', sources: [0, 1] }], [citation(0), citation(1)]));
    const panel = await renderPanel();

    expect(within(panel.getByTestId('fact-check-0-citations')).getByText('2 sources')).toBeTruthy();
  });

  it('never says reported elsewhere for a claim with no source', async () => {
    await seed(
      sourced([
        { claim: 'The theme song was written by Barry Gibb.', assessment: 'supported', sources: [] },
        { claim: 'Leaders were detained.', assessment: 'supported', sources: [0] },
      ]),
    );
    const panel = await renderPanel();

    const plain = panel.getByTestId('fact-check-0-claim-0');
    expect(within(plain).queryByText('Reported elsewhere')).toBeNull();
    expect(within(plain).getByText('Unclear')).toBeTruthy();
    expect(within(panel.getByTestId('fact-check-0-claim-1')).getByText('Reported elsewhere')).toBeTruthy();
  });

  it('wraps the reporting line and the recheck button instead of cutting them', async () => {
    await seed({
      ...sourced([{ claim: 'Leaders were detained.', assessment: 'supported', sources: [0] }]),
      verdict: 'supported',
      recheckAvailableAt: new Date(Date.now() + 3_600_000).toISOString(),
    } as FactCheckRow);
    const panel = await renderPanel();

    const line = within(panel.getByTestId('fact-check-0-reporting')).getByText('Confirmed by other reporting');
    expect(line.props.numberOfLines).toBeUndefined();
    const again = within(panel.getByTestId('fact-check-0-again')).getByText('Checked recently');
    expect(again.props.numberOfLines).toBeUndefined();
    const badge = within(panel.getByTestId('fact-check-0-claim-0')).getByText('Reported elsewhere');
    expect(badge.props.numberOfLines).toBeUndefined();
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
