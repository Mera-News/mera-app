// The v6 feedback sheet's hub (useFeedbackHub) on the in-memory DB with the bundled v6 tree:
// answers apply at the tap, the verdict is written on the first answer, every answer lands on
// the dislike row (treePath = the first answer's path), and one toast sums up the session.
// Rows are driven through the drawn level's props; persona's fact writes are spied at the module.
import { act, render, renderHook, screen, waitFor } from '@testing-library/react-native';
import type React from 'react';
import { buildContextJson, type FeedbackSubject } from '@/components/custom/cards/feedback-subject';
import type { HubRow } from '@/components/custom/feedback-tree/FeedbackHubLevel';
import { useFeedbackHub, type FeedbackHubDeps, type HubLevel } from '@/components/custom/feedback-tree/use-feedback-hub';
import { BUNDLED_FEEDBACK_TREE } from '@/lib/algorithms/feedback-tree-snapshot';
import database from '@/lib/database';
import type ArticleFeedbackModel from '@/lib/database/models/ArticleFeedback';
import * as feedbackService from '@/lib/database/services/article-feedback-service';
import * as factService from '@/lib/database/services/fact-service';
import * as locationService from '@/lib/database/services/location-service';
import { getPreferenceKind } from '@/lib/database/services/publication-preference-service';
import { useFloatingChatStore } from '@/lib/stores/floating-chat-store';
import { toastManager } from '@/lib/toast-manager';
import { resetToastQueue, toastApi, useToastQueue } from '@/lib/toast/toast-queue';
import i18n from 'i18next';
import { initI18nEn } from '@/test/helpers';

jest.mock('@/components/custom/MeraLogo', () => () => null);

const ARTICLE = 'hub-article';
const PUB = 'Realitatea';
const FACT = { id: 'fact-1', statement: 'Pensioner in India', topicTexts: ['pensions India'] };
const SUBJECT: FeedbackSubject = {
    origin: 'suggestion',
    surface: 'for_you',
    articleId: ARTICLE,
    title: 'Pension indexation in 2027',
    publicationName: PUB,
    countryCode: 'RO',
    languageCode: 'ro',
};

const toastTitles = () =>
    useToastQueue.getState().entries.map((e) => {
        const props = (e.render({ id: e.id }) as { props: Record<string, any> }).props;
        return String(props.undone ? props.undoneTitle : props.title);
    });
const undoOfFirstToast = () => {
    const e = useToastQueue.getState().entries[0];
    return (e.render({ id: e.id }) as { props: { onUndo: () => Promise<unknown> } }).props.onUndo;
};
const row = async () =>
    (await database.get<ArticleFeedbackModel>('article_feedback').query().fetch()).find((r) => r.articleId === ARTICLE);
const ctxOf = async () => JSON.parse((await row())?.contextJson ?? '{}') as Record<string, any>;

async function mount(over: Partial<FeedbackHubDeps> = {}) {
    let recorded = 0;
    const deps: FeedbackHubDeps = {
        t: i18n.t.bind(i18n) as FeedbackHubDeps['t'],
        subject: SUBJECT,
        context: { publicationName: PUB, countryCode: 'RO', matchedTopics: [], fact: FACT },
        tree: BUNDLED_FEEDBACK_TREE,
        ensureVerdict: jest.fn(async () => {
            if (recorded++ > 0) return;
            await feedbackService.recordVerdictFeedback({
                articleId: ARTICLE,
                sentiment: 'dislike',
                title: SUBJECT.title,
                contextJson: buildContextJson(SUBJECT),
            });
        }),
        push: jest.fn(),
        backToRoot: jest.fn(),
        closeThen: jest.fn((after?: () => void) => after?.()),
        ...over,
    };
    const hook = await renderHook(() => useFeedbackHub(deps));
    const level = (l: HubLevel) =>
        (hook.result.current.renderLevel(l) as React.ReactElement<{ heading: string; subtitle?: string; rows: HubRow[] }>).props;
    const tap = async (l: HubLevel, testID: string) => {
        const r = level(l).rows.find((x) => x.testID === testID);
        if (!r) throw new Error(`no row ${testID}`);
        await act(async () => {
            r.onPress();
        });
    };
    return { deps, hook, level, tap };
}

const ROOT: HubLevel = { kind: 'tree', pathIds: [] };
const SITE: HubLevel = { kind: 'tree', pathIds: ['publication_issue'] };
const NEVER_SHOW_PATH = ['publication_issue', 'not_factual', 'never_show'];

/** Never show {{site}}, through its confirm level: the tree's one leaf that writes a preference. */
async function answerNeverShow(mounted: Awaited<ReturnType<typeof mount>>) {
    const node = BUNDLED_FEEDBACK_TREE.root
        .find((n) => n.id === 'publication_issue')
        ?.children?.find((n) => n.id === 'not_factual')
        ?.children?.find((n) => n.id === 'never_show');
    if (!node) throw new Error('no never_show leaf');
    await mounted.tap({ kind: 'tree-confirm', node, pathIds: NEVER_SHOW_PATH }, 'tree-confirm-destructive');
}

beforeAll(async () => {
    await initI18nEn();
    /* eslint-disable @typescript-eslint/no-require-imports */
    require('@/lib/database/services/persona-action-executor');
    require('@/lib/database/services/persona-change-log-service');
    require('@/lib/toast-manager');
    require('@/components/custom/toast/UndoToast');
    require('@/components/ui/toast');
    /* eslint-enable @typescript-eslint/no-require-imports */
}, 60_000);

beforeEach(() => {
    resetToastQueue();
    toastManager.setToastInstance(toastApi);
    useFloatingChatStore.getState().reset();
});
afterEach(() => jest.restoreAllMocks());

describe('the hub root', () => {
    it('asks the question, quotes the fact, and ends with Tell Mera', async () => {
        const { level } = await mount();
        const root = level(ROOT);
        expect(root.heading).toBe("What's wrong with this story?");
        expect(root.subtitle).toBe('Mera showed this because of: Pensioner in India');
        expect(root.rows.map((r) => r.testID)).toEqual([
            'tree-row-profile_change',
            'tree-row-not_about_fact',
            'tree-row-wrong_place',
            'tree-row-publication_issue',
            'feedback-tell-mera',
        ]);
        expect(root.rows[1].label).toBe('This story isn\'t about "Pensioner in India"');
    });

    it('with no matched fact shows only the site row and no fact line', async () => {
        const { level } = await mount({ context: { publicationName: PUB, fact: null } });
        expect(level(ROOT).subtitle).toBeUndefined();
        expect(level(ROOT).rows.map((r) => r.key)).toEqual(['publication_issue', 'tell-mera']);
    });
});

describe('an answer', () => {
    it('applies at the tap, writes the verdict first, and stamps the row processed', async () => {
        const mounted = await mount();
        const { deps } = mounted;
        await answerNeverShow(mounted);

        expect(deps.ensureVerdict).toHaveBeenCalled();
        await waitFor(async () => expect((await ctxOf()).answers).toHaveLength(1));
        expect(await getPreferenceKind(PUB)).toBe('mute');
        const ctx = await ctxOf();
        expect(ctx.answers[0]).toEqual({ leafId: 'never_show', path: NEVER_SHOW_PATH, cause: 'source' });
        // A row with no treePath is reaped at write: the first answer's path keeps it.
        expect(ctx.treePath).toEqual(NEVER_SHOW_PATH);
        expect(ctx.changeLogIds).toHaveLength(1);
        // Applied at the tap: the digest must not apply it a second time.
        expect(await feedbackService.getUnprocessedFeedback()).toHaveLength(0);
        // Sentry is off under jest, so no "Also let Mera Labs know" level: back at the hub.
        expect(deps.backToRoot).toHaveBeenCalled();
    });

    it('a mistake applies nothing, keeps the fact id and the story on device, and shows on its row', async () => {
        const { level, tap } = await mount();
        await tap(ROOT, 'tree-row-not_about_fact');
        await waitFor(async () => expect((await ctxOf()).answers).toHaveLength(1));

        expect((await ctxOf()).answers[0]).toMatchObject({ leafId: 'not_about_fact', cause: 'system', value: 'fact-1' });
        expect(await feedbackService.getRecentSystemMistakes()).toEqual([
            expect.objectContaining({ factId: 'fact-1', country: 'RO', language: 'ro', publication: PUB }),
        ]);
        const root = level(ROOT);
        expect(root.heading).toBe('Anything else?');
        expect(root.subtitle).toBe('Pick another reason, or tap Done.');
        expect(root.rows.find((r) => r.key === 'not_about_fact')).toMatchObject({
            answered: true,
            subtitle: "Noted as Mera's mistake",
        });
    });

    it('a mistake reaches the chat as the sentence the reader tapped, with the fact filled in', async () => {
        const fact = await factService.addFact('Pensioner in India; Lives in Bhopal', { topics: ['pensions India'] });
        const { tap } = await mount({
            context: { publicationName: PUB, fact: { id: fact.id, statement: 'Pensioner in India', topicTexts: [] } },
        });
        await tap(ROOT, 'tree-row-not_about_fact');
        await waitFor(async () => expect((await ctxOf()).answers).toHaveLength(1));
        const [m] = await feedbackService.getRecentSystemMistakes();
        // Never the leaf id: the model reads this as context.
        expect(m.reason).toBe('This story isn\'t about "Pensioner in India"');
    });

    it('an answered row reads "<row>, answered: <answer>", the answer once', async () => {
        const { hook, tap } = await mount();
        await tap(ROOT, 'tree-row-not_about_fact');
        await render(hook.result.current.renderLevel(ROOT) as React.ReactElement);
        expect(screen.getByTestId('tree-row-not_about_fact').props.accessibilityLabel).toBe(
            'This story isn\'t about "Pensioner in India", answered: Noted as Mera\'s mistake',
        );
        // A row with a hint still reads label and hint.
        expect(screen.getByTestId('feedback-tell-mera').props.accessibilityLabel).toBe('Tell Mera, Say it in your own words');
    });

    it('The site is hard to use records the answer and writes no preference', async () => {
        const { tap } = await mount();
        await tap(SITE, 'tree-row-too_slow');
        await waitFor(async () => expect((await ctxOf()).answers).toHaveLength(1));
        expect(await getPreferenceKind(PUB)).toBe('none');
    });

    it('a later unapplied answer keeps a row that applied something processed', async () => {
        const mounted = await mount();
        await answerNeverShow(mounted);
        await mounted.tap(ROOT, 'tree-row-not_about_fact');
        await waitFor(async () => expect((await ctxOf()).answers).toHaveLength(2));
        expect(await feedbackService.getUnprocessedFeedback()).toHaveLength(0);
        expect((await ctxOf()).treePath).toEqual(NEVER_SHOW_PATH);
    });

    it('"Stop news for this" goes through persona and is undoable', async () => {
        const stop = jest.spyOn(factService, 'stopNewsForFact').mockResolvedValue({ changeLogIds: ['c-stop'] });
        const { tap } = await mount();
        await tap({ kind: 'tree', pathIds: ['profile_change', 'matters_less'] }, 'tree-row-stop_news');
        expect(stop).toHaveBeenCalledWith('fact-1');
        await waitFor(async () => expect((await ctxOf()).changeLogIds).toEqual(['c-stop']));
    });
});

describe('wrong place', () => {
    const options = [
        { place: 'IN', level: 'country' as const, label: 'India' },
        { place: 'FR', level: 'country' as const, label: 'France' },
        { place: 'GLOBAL', level: 'global' as const, label: 'Anywhere' },
    ];

    it('offers the reader`s countries, their own first, then Anywhere', async () => {
        await locationService.upsertLocation({ countryCode: 'FR', provenance: 'llm' });
        await locationService.upsertLocation({ countryCode: 'IN' }); // the onboarding country
        const { deps, tap } = await mount();
        await tap(ROOT, 'tree-row-wrong_place');
        await waitFor(() => expect(deps.push).toHaveBeenCalled());
        expect(jest.mocked(deps.push).mock.calls[0][0]).toEqual({ kind: 'place', options });
    });

    it('lists the options, and a pick sets the fact place as the reader`s', async () => {
        jest.spyOn(locationService, 'getAll').mockResolvedValue([]);
        jest.spyOn(factService, 'getFacts').mockResolvedValue([]);
        const set = jest.spyOn(factService, 'setFactPlaces').mockResolvedValue({ applied: true, changeLogId: 'c-place' });
        const { deps, level, tap } = await mount();
        await tap(ROOT, 'tree-row-wrong_place');
        expect(deps.push).toHaveBeenCalledWith(expect.objectContaining({ kind: 'place' }));

        const place = level({ kind: 'place', options });
        expect(place.heading).toBe('Where should news for "Pensioner in India" come from?');
        expect(place.rows.map((r) => r.label)).toEqual(['India', 'France', 'Any country is fine', 'Tell Mera']);
        await tap({ kind: 'place', options }, 'feedback-place-IN');

        expect(set).toHaveBeenCalledWith('fact-1', ['IN'], 'user');
        await waitFor(async () => expect((await ctxOf()).answers?.[0]).toMatchObject({ leafId: 'wrong_place', value: 'IN' }));
        expect(level(ROOT).rows.find((r) => r.key === 'wrong_place')?.subtitle).toBe('India');
    });

    it('leaving the screen without a pick asks persona to check again, and says so', async () => {
        jest.spyOn(locationService, 'getAll').mockResolvedValue([]);
        jest.spyOn(factService, 'getFacts').mockResolvedValue([]);
        const wrong = jest.spyOn(factService, 'markFactPlacesWrong').mockResolvedValue(true);
        const { hook, level, tap } = await mount();
        await tap(ROOT, 'tree-row-wrong_place');
        await act(() => hook.result.current.leavePlace());
        expect(wrong).toHaveBeenCalledWith('fact-1');
        expect(level(ROOT).rows.find((r) => r.key === 'wrong_place')?.subtitle).toBe('Mera will check this again');
    });
});

describe('the session toast', () => {
    it('sums up the session once the sheet has gone, and Undo reverts it all but keeps the verdict', async () => {
        const mounted = await mount();
        const { hook, tap } = mounted;
        await answerNeverShow(mounted);
        await tap(ROOT, 'tree-row-not_about_fact');
        await waitFor(async () => expect((await ctxOf()).answers).toHaveLength(2));

        await act(() => hook.result.current.onSheetGone());
        // Only config answers count as changes; the site answer is neither.
        expect(toastTitles()).toEqual(["Mera's mistake noted"]);

        await act(async () => {
            await undoOfFirstToast()();
        });
        expect(await getPreferenceKind(PUB)).toBe('none');
        const after = await ctxOf();
        expect(after.answers).toBeUndefined();
        expect((await row())?.sentiment).toBe('dislike');
    });

    it('a change and a mistake read "1 change saved · 1 mistake noted", two of each in the plural', async () => {
        jest.spyOn(factService, 'stopNewsForFact').mockResolvedValue({ changeLogIds: [] });
        const { hook, tap } = await mount();
        await tap({ kind: 'tree', pathIds: ['profile_change', 'matters_less'] }, 'tree-row-stop_news');
        await tap(ROOT, 'tree-row-not_about_fact');
        await act(() => hook.result.current.onSheetGone());
        expect(toastTitles()).toEqual(['1 change saved · 1 mistake noted']);
        expect(i18n.t('feedbackTree.menu.toastBoth', {
            changes: i18n.t('feedbackTree.menu.toastChanges', { count: 2 }),
            mistakes: i18n.t('feedbackTree.menu.toastMistakeCount', { count: 2 }),
        })).toBe('2 changes saved · 2 mistakes noted');
    });

    it('Done with no answer shows nothing and writes nothing', async () => {
        const { hook } = await mount();
        await act(() => hook.result.current.onSheetGone());
        expect(toastTitles()).toEqual([]);
        expect(await row()).toBeUndefined();
    });
});

describe('Also tell Mera Labs', () => {
    const LONG_FACT = 'Follows the Ranji Trophy cricket season in Madhya Pradesh';
    const URL = 'https://www.bhaskar.com/local/mp/bhopal/news/ranji-123';
    /** Every 10-character window of the fact: none may reach the report. */
    const windows = (s: string) => Array.from({ length: s.length - 9 }, (_, i) => s.slice(i, i + 10));

    it('a mistake`s prefilled report carries no fact wording, no title and no link', async () => {
        const feedback = require('@/lib/feedback') as typeof import('@/lib/feedback');
        const show = jest.spyOn(feedback, 'showFeedback').mockImplementation(() => {});
        const { tap } = await mount({
            subject: { ...SUBJECT, title: 'Ranji Trophy: Madhya Pradesh reach the final' },
            context: {
                publicationName: PUB,
                countryCode: 'RO',
                articleTitle: 'Ranji Trophy: Madhya Pradesh reach the final',
                fact: { id: 'fact-long', statement: LONG_FACT, topicTexts: [] },
            },
        });
        await tap(ROOT, 'tree-row-not_about_fact');
        // The root's "Also tell Mera Labs" and the report level's Yes share one path.
        await tap({ kind: 'report' }, 'feedback-report-yes');

        expect(show).toHaveBeenCalledTimes(1);
        const prefill = show.mock.calls[0][0]!.prefill!;
        expect(prefill).toContain(PUB);
        for (const w of windows(LONG_FACT)) expect(prefill).not.toContain(w);
        expect(prefill).not.toContain('Ranji');
        expect(prefill).not.toContain(URL);
        expect(prefill).not.toMatch(/https?:/);
        expect(prefill).toContain("The story doesn't fit the interest it was shown for");
    });

    it('a site answer`s prefilled report names the reason and the site', async () => {
        const feedback = require('@/lib/feedback') as typeof import('@/lib/feedback');
        const show = jest.spyOn(feedback, 'showFeedback').mockImplementation(() => {});
        const { tap } = await mount();
        await tap({ kind: 'tree', pathIds: ['publication_issue'] }, 'tree-row-paywall');
        await tap({ kind: 'report' }, 'feedback-report-yes');
        const prefill = show.mock.calls[0][0]!.prefill!;
        expect(prefill).toContain("I can't read it, it's paywalled");
        expect(prefill).toContain(PUB);
        for (const w of windows(FACT.statement)) expect(prefill).not.toContain(w);
    });
});

describe('Tell Mera', () => {
    it('hands the host every answer, the screen and the fact', async () => {
        const onFeedbackChat = jest.fn();
        const { level, tap } = await mount({ onFeedbackChat });
        await tap(ROOT, 'tree-row-not_about_fact');
        await tap(SITE, 'feedback-tell-mera');
        expect(onFeedbackChat).toHaveBeenCalledWith(['not_about_fact'], {
            answers: [{ cause: 'system', question: 'This story isn\'t about "Pensioner in India"', answer: "Noted as Mera's mistake" }],
            screen: level(SITE).heading,
            fact: 'Pensioner in India',
        });
    });

    it('without a host hand-off opens the feedback chat with the answers', async () => {
        const { tap } = await mount();
        await tap(ROOT, 'feedback-tell-mera');
        expect(useFloatingChatStore.getState().context).toMatchObject({
            kind: 'article-suggestion',
            articleId: ARTICLE,
            verdict: 'dislike',
            feedbackAnswers: { answers: [], screen: "What's wrong with this story?", fact: 'Pensioner in India' },
        });
    });
});
