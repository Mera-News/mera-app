// The whole-article fact-check pill is staged as an i18n key, so both the proposal row and the
// running card must resolve it at render ("The whole article"), and still show older persisted
// results that hold resolved text.
import { render } from '@testing-library/react-native';
import React from 'react';
import QuickFactCheckCard from '@/components/custom/floating-chat/QuickFactCheckCard';
import { actionToRow } from '@/components/custom/floating-chat/ProposalCard';
import type { QuickFactCheckEntry } from '@/lib/stores/floating-chat-store';
import { initI18nEn } from '@/test/helpers';
import '@/test/helpers';

const entry = (label: string): QuickFactCheckEntry => ({
  id: 'q1', mode: 'article', label, claim: '', status: 'running', createdAt: 0,
});

beforeAll(async () => { await initI18nEn(); });

describe('whole-article pill', () => {
  it('QuickFactCheckCard resolves the staged key', async () => {
    const view = await render(<QuickFactCheckCard entry={entry('factCheck.optionWholeArticle')} />);
    expect(view.getByText('The whole article')).toBeTruthy();
  });

  it('QuickFactCheckCard passes older resolved text through', async () => {
    const view = await render(<QuickFactCheckCard entry={entry('Het hele artikel.')} />);
    expect(view.getByText('Het hele artikel.')).toBeTruthy();
  });

  it('the proposal row marks its heading as a key, never as text to machine-translate', () => {
    const row = actionToRow({ type: 'fact_check_claim', label: 'factCheck.optionWholeArticle', mode: 'article' } as never);
    expect(row.headingIsKey).toBe(true);
    expect(row.translateHeading).toBeFalsy();
  });
});
