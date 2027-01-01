import { AUDITION_FOLDER } from '../../shared/audition/auditionApi'
import { BRAINSTORM_GAME_ID } from '../../shared/brainstorm/limits'
import { GAMES_FOLDER } from '../../shared/games/gamesApi'
/**
 * Asset keys the public download routes never serve (docs/specs/015-studio/content-sets.md#private-and-public-assets).
 * Each project declares its content types' private-asset policies; a content set's sources would
 * give its answer away (a puzzle's master shows its solution), so only the types a policy names
 * public are served. The model benchmark's job pictures are edits of private sources: private as well. Editors read private sources through their game's authenticated route.
 */
import { PrivateAssetPolicy } from '../../shared/kernel'
import { BENCH_PRIVATE_ASSETS } from '../../shared/types/bench'
import { OwnersProjects } from './ownersProjects'

/** The policies whose keys an editor reads through its game's `/source/*` route. */
const SOURCE_POLICIES: ReadonlyArray<PrivateAssetPolicy> = [BENCH_PRIVATE_ASSETS]

/**
 * Brainstorming's pictures are private to the operator who made them: served by its own route to
 * their owner only (docs/specs/015-studio/brainstorming.md, Pictures), never by a game's source route.
 */
const BRAINSTORM_PRIVATE_ASSETS: PrivateAssetPolicy = {
  keyPrefix: BRAINSTORM_GAME_ID,
  publicTypePrefixes: [],
}

/**
 * A game's pictures, films, recordings and takes are for those who may open that game: Audition's own route reads them
 * (docs/specs/010-audition/audition.md, Who may open a game).
 */
const AUDITION_PRIVATE_ASSETS: PrivateAssetPolicy = {
  keyPrefix: AUDITION_FOLDER,
  publicTypePrefixes: [],
}

/** What the games' agents show of their work: the games' own route reads it (docs/specs/011-games/games.md). */
const GAMES_PRIVATE_ASSETS: PrivateAssetPolicy = {
  keyPrefix: GAMES_FOLDER,
  publicTypePrefixes: [],
}

/** Where the benchmark of the judges lies: its own routes read it, the cases and takes to the owner alone. */
export const JUDGE_BENCHMARK_FOLDER = '_judge-benchmark'
const JUDGE_BENCHMARK_PRIVATE_ASSETS: PrivateAssetPolicy = {
  keyPrefix: JUDGE_BENCHMARK_FOLDER,
  publicTypePrefixes: [],
}

/** Where the pictures of the benchmark of picture models lie: its own route reads them, to the owner alone. */
export const PICTURE_BENCHMARK_FOLDER = '_picture-benchmark'
const PICTURE_BENCHMARK_PRIVATE_ASSETS: PrivateAssetPolicy = {
  keyPrefix: PICTURE_BENCHMARK_FOLDER,
  publicTypePrefixes: [],
}

/** Every private-asset policy the studio enforces. */
export const PRIVATE_ASSET_POLICIES: ReadonlyArray<PrivateAssetPolicy> = [
  ...SOURCE_POLICIES,
  BRAINSTORM_PRIVATE_ASSETS,
  AUDITION_PRIVATE_ASSETS,
  GAMES_PRIVATE_ASSETS,
  JUDGE_BENCHMARK_PRIVATE_ASSETS,
  PICTURE_BENCHMARK_PRIVATE_ASSETS,
]

/** Whether `project`'s jobs and files belong to their maker alone (public-api.md, Private projects). */
export const PRIVATE_PROJECTS: ReadonlyArray<string> = PRIVATE_ASSET_POLICIES.map(
  (policy) => policy.keyPrefix,
)

export const isPrivateProject = (project: string): boolean => PRIVATE_PROJECTS.includes(project)

export const isPrivateAssetKey = (key: string): boolean =>
  PrivateAssetPolicy.isPrivateIn(PRIVATE_ASSET_POLICIES, key) ||
  OwnersProjects.has(key.slice(0, key.indexOf('/')))

/**
 * The keys a game's authenticated `/source/*` route reads: every key a policy governs, private or
 * public (the editor and the bench runner, with the caller's credentials).
 */
export const isStudioSourceKey = (key: string): boolean =>
  PrivateAssetPolicy.governedByAny(SOURCE_POLICIES, key)
