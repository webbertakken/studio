/**
 * Asset keys the public download routes never serve (docs/specs/015-studio/content-sets.md#private-and-public-assets).
 * Each studio game declares its content types' private-asset policies; a content set's sources would
 * give its answer away (FTD: the master and the clean variants show every difference, FAIRNESS §2),
 * so only the types a policy names public are served. The model benchmark's job pictures are FTD
 * removals: private as well. Editors read private sources through their game's authenticated route.
 */
import { PrivateAssetPolicy } from '../kernel'
import { BRAINSTORM_GAME_ID } from '../brainstorm/limits'
import { gameRegistry } from '../games/index'
import { FTD_BENCH_PRIVATE_ASSETS } from '../types/ftdBench'

/** The policies whose keys an editor reads through its game's `/source/*` route. */
const SOURCE_POLICIES: ReadonlyArray<PrivateAssetPolicy> = [
  ...gameRegistry.flatMap((game) =>
    (game.contentTypes ?? []).flatMap((type) => (type.privateAssets ? [type.privateAssets] : [])),
  ),
  FTD_BENCH_PRIVATE_ASSETS,
]

/**
 * Brainstorming's pictures are private to the operator who made them: served by its own route to
 * their owner only (docs/specs/015-studio/brainstorming.md, Pictures), never by a game's source route.
 */
const BRAINSTORM_PRIVATE_ASSETS: PrivateAssetPolicy = {
  keyPrefix: BRAINSTORM_GAME_ID,
  publicTypePrefixes: [],
}

/** Every private-asset policy the studio enforces: its games' content types', the bench's and Brainstorming's. */
export const PRIVATE_ASSET_POLICIES: ReadonlyArray<PrivateAssetPolicy> = [
  ...SOURCE_POLICIES,
  BRAINSTORM_PRIVATE_ASSETS,
]

export const isPrivateAssetKey = (key: string): boolean =>
  PrivateAssetPolicy.isPrivateIn(PRIVATE_ASSET_POLICIES, key)

/**
 * The keys a game's authenticated `/source/*` route reads: every key a policy governs, private or
 * public (the editor and the bench runner, with the caller's credentials).
 */
export const isStudioSourceKey = (key: string): boolean =>
  PrivateAssetPolicy.governedByAny(SOURCE_POLICIES, key)
