/**
 * The only file in `components/custom/game-ui/` that may hold an animation `require()`.
 *
 * Its twins are `components/custom/tutorials/animation-registry.ts` and
 * `components/custom/chat/animation-registry.ts`. They share one asset directory and one contract
 * and are not merged: one id family, one file.
 *
 * Metro resolves `require()` at BUNDLE time, so a `try { require(…) } catch {}` around a missing
 * file is a build error no runtime guard can catch. A piece carries an id STRING and this map is
 * the single place it becomes an asset. **An entry may exist here only once its file is on disk**;
 * `test/integration/feed/contracts/animation-assets.test.ts` enforces that both ways.
 *
 * The id family is `game-<surface>-<moment>.json`, so a file's owner is readable from its name.
 * `game-mark-earn` has no renderer on this branch: the entry keeps the orphan gate from reading
 * the file as a stray. Removing a line means removing its file in the same commit.
 *
 * `ONE_SHOT_IDS` in the asset gate derives from `GAME_REWARD_IDS`, and
 * `scripts/animations/validate.py` keeps a hand copy that `tsc` cannot reach.
 */

/**
 * Pieces short enough to be played once as a reward, i.e. inside the asset
 * contract's 0.3–2.0 s one-shot band.
 */
export type GameRewardId = 'game-mark-earn';

export const GAME_ANIMATIONS: Record<GameRewardId, unknown> = {
    'game-mark-earn': require('@/assets/animations/game-mark-earn.json'),
};

/**
 * The one-shots, as DATA.
 *
 * `animation-assets.test.ts` and `scripts/animations/validate.py` each keep a
 * one-shot list and the three must agree. This is the one the TypeScript side
 * derives from, so the type and the gate cannot drift.
 */
export const GAME_REWARD_IDS = [
    'game-mark-earn',
] as const satisfies readonly GameRewardId[];

/** The asset for an id, or `undefined` when it has none and must fall back. */
export function gameAnimationFor(id: GameRewardId | null): unknown {
    if (!id) return undefined;
    return GAME_ANIMATIONS[id];
}
