// What Mera is doing on one fact right now, and how far the fact card's bar is. Pure.

import type { GlyphKind } from '@/components/custom/state-glyph/StateGlyph';
import type { RelevanceRun } from '@/lib/algorithms/scoring-pipeline-policy';
import type { FactRow } from '@/lib/stores/fact-rows-selector';
import type { FactProgress } from './fact-progress';

export type WorkState = 'finding' | 'fetching' | 'reading' | 'writing' | 'waiting';

export const WORK_GLYPH: Record<WorkState, GlyphKind> = {
    finding: 'list',
    fetching: 'tray',
    reading: 'sheet',
    writing: 'pen',
    waiting: 'sheet',
};

export interface FactWork {
    state: WorkState | null;
    moving: boolean;
    bar: 'segment' | 'share' | 'none';
    /** Read so far, 0 to 1. With no bar, 1 says it finished: a bar on screen fills, then leaves. */
    share: number;
}

export const NO_WORK: FactWork = { state: null, moving: false, bar: 'none', share: 0 };

/** Every article id of the fact's row, the discarded ones too. */
export function factIds(row: FactRow | undefined): string[] {
    return [...(row?.groups ?? []), ...(row?.discarded ?? [])].flatMap((g) => [g.data._id, ...g.members.map((m) => m._id)]);
}

export interface FactWorkFacts {
    progress: FactProgress | null;
    ids: readonly string[];
    run: RelevanceRun | null;
    /** Articles whose reason is being written. */
    writing: ReadonlySet<string>;
    syncStartedAt: number | null;
    /** When the topics landed. */
    topicsAt: number;
    /** A scoring run is on this phone, which cannot tell reading from writing. */
    onPhone: boolean;
    /** Today's reading is used up. */
    held: boolean;
    online: boolean;
    /** The fact has a story still to be read. */
    unscored: boolean;
}

export function factWork(f: FactWorkFacts): FactWork {
    if (f.progress === 'finding') return { state: 'finding', moving: true, bar: 'none', share: 0 };
    if (f.progress === 'fetching') {
        const on = f.syncStartedAt !== null && f.syncStartedAt >= f.topicsAt;
        return { state: 'fetching', moving: on, bar: on ? 'segment' : 'none', share: 0 };
    }
    if (f.progress || f.held || !f.online) return NO_WORK;
    const { run } = f;
    const total = run ? f.ids.filter((id) => run.total.has(id)) : [];
    const known = total.filter((id) => run!.known.has(id)).length;
    const share = total.length ? known / total.length : 0;
    if (run && f.ids.some((id) => run.reading.has(id))) {
        return { state: 'reading', moving: true, bar: share > 0 ? 'share' : 'segment', share };
    }
    if (f.onPhone && f.unscored) return { state: 'reading', moving: true, bar: 'segment', share: 0 };
    const left = f.unscored ? share : 1;
    if (f.ids.some((id) => f.writing.has(id))) return { state: 'writing', moving: true, bar: 'none', share: left };
    if (total.length > known) return { state: 'waiting', moving: false, bar: share > 0 ? 'share' : 'none', share };
    return { ...NO_WORK, share: f.unscored ? 0 : 1 };
}

/** The bar never goes back within a run: new articles joining hold it until the truth passes it. */
export function neverBack(
    kept: Map<string, { run: string; share: number }>,
    factId: string,
    run: string,
    work: FactWork,
): FactWork {
    if (work.bar === 'none') {
        kept.delete(factId);
        return work;
    }
    const before = kept.get(factId);
    const share = before?.run === run ? Math.max(before.share, work.share) : work.share;
    kept.set(factId, { run, share });
    return share > 0 ? { ...work, bar: 'share', share } : work;
}
