// An answer that holds headlines carries extensions.headlineTitles: the titles the server already
// has and the ids it does not. The phone asks for exactly that list, never one of its own, so the
// ask tells the server nothing it did not send a moment before.
import { ApolloLink, gql, Observable, type ApolloClient } from '@apollo/client';
import logger from '@/lib/logger';
import { currentAppLanguage, headlineTitlesEpoch, setHeadlineTitles } from './headline-title-store';

const OPERATION = 'HeadlineTitles';
const REPEAT_AFTER_MS = 15_000;

// The call form keeps it out of check:schema: the installed client's schema has no such query yet.
const HEADLINE_TITLES = gql(`
    query HeadlineTitles($articleIds: [ID!]!) {
        headlineTitles(articleIds: $articleIds) { articleId title }
    }
`);

type Row = { articleId: string; title: string | null };
type Ask = (articleIds: string[]) => Promise<Row[]>;

/** Never throws: a failed ask is an empty answer. */
export async function askHeadlineTitles(client: ApolloClient, articleIds: string[]): Promise<Row[]> {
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
    } catch {
        logger.addBreadcrumb('ask failed', 'headline-titles', { count: articleIds.length }, 'info');
        return [];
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
    // `epoch` moves on a language change or a reset: what was asked before it is then dropped.
    const run = async (ids: string[], language: string, epoch: number, again: boolean): Promise<void> => {
        const rows = await ask(ids);
        if (epoch !== headlineTitlesEpoch()) return;
        const got: Record<string, string> = {};
        const answered = new Set<string>();
        for (const row of rows) {
            answered.add(row.articleId);
            if (row.title) got[row.articleId] = row.title;
        }
        setHeadlineTitles(language, got);
        const open = ids.filter((id) => !answered.has(id));
        if (!again || open.length === 0) return;
        setTimeout(() => {
            if (epoch === headlineTitlesEpoch()) void run(open, language, epoch, false).catch(report);
        }, REPEAT_AFTER_MS);
    };

    const report = (error: unknown): void => {
        logger.warn('[HeadlineTitles] not applied', { error: error instanceof Error ? error.name : typeof error });
    };

    const apply = (extension: unknown): void => {
        const found = read(extension);
        if (!found) return;
        setHeadlineTitles(found.language, found.titles);
        if (found.missing.length === 0 || found.language !== currentAppLanguage()) return;
        void run(found.missing, found.language, headlineTitlesEpoch(), true).catch(report);
    };

    return new ApolloLink((operation, forward) => {
        if (operation.operationName === OPERATION) return forward(operation);
        return new Observable((observer) => {
            const subscription = forward(operation).subscribe({
                next: (result) => {
                    observer.next(result);
                    try {
                        apply(result.extensions?.headlineTitles);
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
