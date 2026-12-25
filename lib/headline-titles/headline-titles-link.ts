// An answer that holds headlines carries extensions.headlineTitles: the titles the server already
// has and the ids it does not. The phone asks for exactly that list, never one of its own, so the
// ask tells the server nothing it did not send a moment before.
import { ApolloLink, gql, Observable, type ApolloClient } from '@apollo/client';
import { CombinedGraphQLErrors } from '@apollo/client/errors';
import logger from '@/lib/logger';
import { currentAppLanguage, expectHeadlineTitles, headlineTitlesEpoch, headlineTitlesResets, setHeadlineTitles } from './headline-title-store';

const OPERATION = 'HeadlineTitles';
const REPEAT_AFTER_MS = 15_000;

// The call form keeps it out of check:schema: the installed client's schema has no such query yet.
const HEADLINE_TITLES = gql(`
    query HeadlineTitles($articleIds: [ID!]!) {
        headlineTitles(articleIds: $articleIds) { articleId title }
    }
`);

type Row = { articleId: string; title: string | null };
/** The server's daily cap: how long to leave it alone. */
type Refused = { pauseMs: number };
type Ask = (articleIds: string[]) => Promise<Row[] | Refused>;

function refusal(error: unknown): Refused | null {
    if (!CombinedGraphQLErrors.is(error)) return null;
    const found = error.errors.find((e) => e.extensions?.code === 'TOO_MANY_REQUESTS');
    if (!found) return null;
    const seconds = found.extensions?.retryAfterSeconds;
    return { pauseMs: typeof seconds === 'number' && seconds > 0 ? seconds * 1000 : Infinity };
}

/** Never throws: a failed ask is an empty answer. */
export async function askHeadlineTitles(client: ApolloClient, articleIds: string[]): Promise<Row[] | Refused> {
    try {
        const { data } = await client.query<{ headlineTitles: Row[] }>({
            query: HEADLINE_TITLES,
            variables: { articleIds },
            fetchPolicy: 'no-cache',
            context: {
                noSyncStatus: true,
                // The phone translates by itself, so no failure here is worth a report or a toast.
                bestEffort: true,
                expectedErrorCodes: ['GRAPHQL_VALIDATION_FAILED', 'BAD_USER_INPUT', 'TOO_MANY_REQUESTS', 'SERVICE_UNAVAILABLE'],
            },
        });
        return data?.headlineTitles ?? [];
    } catch (error) {
        logger.addBreadcrumb('ask failed', 'headline-titles', { count: articleIds.length }, 'info');
        return refusal(error) ?? [];
    }
}

const isRecord = (v: unknown): v is Record<string, unknown> => typeof v === 'object' && v !== null && !Array.isArray(v);

function read(extension: unknown): { language: string; titles: Record<string, string>; missing: string[] } | null {
    if (!isRecord(extension)) return null;
    const { language, titles, missing } = extension;
    if (typeof language !== 'string' || !isRecord(titles)) return null;
    if (!Array.isArray(missing) || !missing.every((id) => typeof id === 'string')) return null;
    return { language, titles: titles as Record<string, string>, missing };
}

export function createHeadlineTitlesLink({ ask }: { ask: Ask }): ApolloLink {
    // Set by a refusal; a reset (another reader) lifts it.
    let pause = { until: 0, resets: 0 };
    const paused = (): boolean => pause.resets === headlineTitlesResets() && Date.now() < pause.until;

    // `epoch` moves on a language change or a reset: what was asked before it is then dropped.
    const run = async (ids: string[], language: string, epoch: number, again: boolean): Promise<void> => {
        const rows = await ask(ids);
        if (epoch !== headlineTitlesEpoch()) return;
        if (!Array.isArray(rows)) {
            pause = { until: Date.now() + rows.pauseMs, resets: headlineTitlesResets() };
            expectHeadlineTitles(ids, false);
            return;
        }
        const got: Record<string, string> = {};
        const answered = new Set<string>();
        for (const row of rows) {
            answered.add(row.articleId);
            if (row.title) got[row.articleId] = row.title;
        }
        setHeadlineTitles(language, got);
        const open = ids.filter((id) => !answered.has(id));
        // No longer on the way: the answered ones, and after the repeat all of them.
        expectHeadlineTitles(again ? ids.filter((id) => answered.has(id)) : ids, false);
        if (!again || open.length === 0) return;
        setTimeout(() => {
            if (epoch !== headlineTitlesEpoch()) return;
            if (paused()) expectHeadlineTitles(open, false);
            else start(open, language, epoch, false);
        }, REPEAT_AFTER_MS);
    };

    const start = (ids: string[], language: string, epoch: number, again: boolean): void => {
        run(ids, language, epoch, again).catch((error: unknown) => {
            expectHeadlineTitles(ids, false);
            report(error);
        });
    };

    const report = (error: unknown): void => {
        logger.warn('[HeadlineTitles] not applied', { error: error instanceof Error ? error.name : typeof error });
    };

    const apply = (extension: unknown): void => {
        const found = read(extension);
        if (!found) return;
        setHeadlineTitles(found.language, found.titles);
        if (paused() || found.missing.length === 0 || found.language !== currentAppLanguage()) return;
        expectHeadlineTitles(found.missing, true);
        start(found.missing, found.language, headlineTitlesEpoch(), true);
    };

    return new ApolloLink((operation, forward) => {
        if (operation.operationName === OPERATION) return forward(operation);
        return new Observable((observer) => {
            const sent = headlineTitlesResets();
            const subscription = forward(operation).subscribe({
                next: (result) => {
                    observer.next(result);
                    try {
                        if (sent === headlineTitlesResets()) apply(result.extensions?.headlineTitles);
                    } catch (error) {
                        report(error);
                    }
                },
                error: (err) => observer.error(err),
                complete: () => observer.complete(),
            });
            return () => subscription.unsubscribe();
        });
    });
}
