/**
 * A content type (docs/specs/015-studio/content-sets.md#content-types): one kind of content a game
 * serves, declared in the game's core. It binds the shared lifecycle to the game's own thresholds,
 * provenance words, supply level and private assets; the content itself is the game's payload.
 */

import type { GameId } from '../../fabric/gameCatalog/GameId'
import { isOneOf } from '../../fabric/patterns/isOneOf'
import { isWholeNumber } from '../../fabric/patterns/wholeNumber'
import { BASE_SOURCES, type ProvenancePolicy } from './ContentProvenance'
import type { PrivateAssetPolicy } from './PrivateAssetPolicy'
import type { ContentSetStatus } from './types'
import { MAX_QUALITY } from './Verdict'

/**
 * Where enough players' flags send a set: `flagged` (the family-friendly queue, out of rotation) or
 * `testing` (back to testing, held there for a person's review).
 */
export type FlagTarget = Extract<ContentSetStatus, 'flagged' | 'testing'>

/** The family-friendly flag's name, the one flag a policy without named flags counts. */
export const FAMILY_FRIENDLY_FLAG = 'familyFriendly'

/**
 * Where a named flag sends a set: `flagged` for `familyFriendly`, `inReview` (out of rotation, for an
 * admin to mend) for every other name (content-sets.md#named-flags).
 */
export type NamedFlagTarget = Extract<ContentSetStatus, 'flagged' | 'inReview'>

/** One named flag: `threshold` different players' flags of `name` move a set to `moveTo`. */
export type NamedFlag = {
  readonly name: string
  readonly threshold: number
  readonly moveTo: NamedFlagTarget
}

/** The one family-friendly flag, or named flags in its place (content-sets.md#named-flags). */
export type FlagPolicy =
  | { readonly threshold: number; readonly moveTo: FlagTarget }
  | { readonly named: ReadonlyArray<NamedFlag> }

/** One flag rule as the pipeline reads it: a name, its threshold and where it sends a set. */
export type FlagRule = {
  readonly name: string
  readonly threshold: number
  readonly moveTo: FlagTarget | NamedFlagTarget
}

export const FlagPolicy = {
  /**
   * Every flag rule of a policy, `familyFriendly` first (a safety review outranks a quality review);
   * a policy with one flag reads as the single name `familyFriendly`.
   */
  rules: (flags: FlagPolicy): ReadonlyArray<FlagRule> => {
    if (!('named' in flags)) {
      return [{ name: FAMILY_FRIENDLY_FLAG, threshold: flags.threshold, moveTo: flags.moveTo }]
    }
    const familyFriendly = flags.named.filter((flag) => flag.name === FAMILY_FRIENDLY_FLAG)
    const others = flags.named.filter((flag) => flag.name !== FAMILY_FRIENDLY_FLAG)
    return [...familyFriendly, ...others]
  },

  /** Whether `name` is one the policy counts. */
  declares: (flags: FlagPolicy, name: string): boolean =>
    FlagPolicy.rules(flags).some((rule) => rule.name === name),
} as const

/** A testing set with at least `minVerdicts` rated verdicts averaging at least the mean goes live. */
export type StarsPromote = { readonly minVerdicts: number; readonly minMeanQuality: number }

/** A testing set played at least `minPlays` times with no open flag goes live. */
export type PlaysPromote = { readonly minPlays: number }

/** How a content type's verdict summary moves its sets on its own. */
export type VerdictPolicy = {
  /** Stars (players rate each showing) or plays (the game reports showings, no stars). */
  readonly promote: StarsPromote | PlaysPromote
  /**
   * A testing set with at least `minVerdicts` averaging at most the mean is discarded; null never.
   * Only a stars promote discards.
   */
  readonly discard: { readonly minVerdicts: number; readonly maxMeanQuality: number } | null
  /**
   * `threshold` different players' flags move a set not verified family friendly to `moveTo`; or
   * named flags, each counted on its own (content-sets.md#named-flags).
   */
  readonly flags: FlagPolicy
}

export type ContentType<TEditModel extends string = string> = {
  /** The platform catalog id of the game, such as `findTheDifferences`. */
  readonly gameId: GameId
  /** The content type's name within its game, camelCase, such as `photoSet`. */
  readonly contentType: string
  readonly verdicts: VerdictPolicy
  readonly provenance: ProvenancePolicy<TEditModel>
  /** Fewer servable sets than `lowThreshold` is a low-supply signal. */
  readonly supply: { readonly lowThreshold: number }
  /** Which of the game's stored assets players may never fetch; null keeps them all public. */
  readonly privateAssets: PrivateAssetPolicy | null
}

const CAMEL_CASE = /^[a-z][a-zA-Z0-9]*$/

const isStars = (value: number): boolean => value >= 1 && value <= MAX_QUALITY

/** The verdict thresholds: a plays promote stands alone; a stars promote may pair a discard. */
const verdictProblems = (verdicts: VerdictPolicy): string[] => {
  const problems: string[] = []
  const { promote, discard } = verdicts
  if ('minPlays' in promote) {
    if (!isWholeNumber(promote.minPlays, 1)) problems.push('promote.minPlays < 1')
    if (discard !== null) problems.push('discard needs a stars promote')
  } else {
    if (!isWholeNumber(promote.minVerdicts, 1)) problems.push('promote.minVerdicts < 1')
    if (!isStars(promote.minMeanQuality)) problems.push('promote.minMeanQuality not 1-5')
    if (discard !== null) {
      if (!isWholeNumber(discard.minVerdicts, 1)) problems.push('discard.minVerdicts < 1')
      if (!isStars(discard.maxMeanQuality)) problems.push('discard.maxMeanQuality not 1-5')
      if (discard.maxMeanQuality >= promote.minMeanQuality) {
        problems.push('discard.maxMeanQuality must be below promote.minMeanQuality')
      }
    }
  }
  return [...problems, ...flagProblems(verdicts.flags)]
}

/** The flags: whole thresholds; named flags camelCase, each once, each to its name's target. */
const flagProblems = (flags: FlagPolicy): string[] => {
  if (!('named' in flags)) {
    return isWholeNumber(flags.threshold, 1) ? [] : ['flags.threshold < 1']
  }
  const problems: string[] = []
  if (flags.named.length === 0) problems.push('flags.named is empty')
  const names = flags.named.map((flag) => flag.name)
  if (new Set(names).size !== names.length) problems.push('flags.named repeats a name')
  for (const flag of flags.named) {
    if (!CAMEL_CASE.test(flag.name)) problems.push(`flag "${flag.name}" is not camelCase`)
    if (!isWholeNumber(flag.threshold, 1)) problems.push(`flag "${flag.name}" threshold < 1`)
    const target = flag.name === FAMILY_FRIENDLY_FLAG ? 'flagged' : 'inReview'
    if (flag.moveTo !== target) problems.push(`flag "${flag.name}" must move to ${target}`)
  }
  return problems
}

const provenanceProblems = <TEditModel extends string>(
  provenance: ProvenancePolicy<TEditModel>,
): string[] => {
  const problems: string[] = []
  const editModels = Object.keys(provenance.editModels).length
  if (!isWholeNumber(provenance.minEditModels) || provenance.minEditModels > editModels) {
    problems.push(`provenance.minEditModels not 0-${editModels}`)
  }
  const { baseSources } = provenance
  if (baseSources.length === 0) problems.push('provenance.baseSources is empty')
  for (const source of baseSources) {
    if (!isOneOf(BASE_SOURCES, source)) {
      problems.push(`provenance.baseSources names "${String(source)}"`)
    }
  }
  if (new Set(baseSources).size !== baseSources.length) {
    problems.push('provenance.baseSources repeats')
  }
  return problems
}

/** Every way a declaration is broken, in words; empty for a sound one. */
const problemsOf = (declaration: ContentType): string[] => {
  const { gameId, contentType, verdicts, provenance, supply } = declaration
  return [
    ...(CAMEL_CASE.test(gameId) ? [] : [`gameId "${gameId}" is not camelCase`]),
    ...(CAMEL_CASE.test(contentType) ? [] : [`contentType "${contentType}" is not camelCase`]),
    ...verdictProblems(verdicts),
    ...(isWholeNumber(supply.lowThreshold, 1) ? [] : ['supply.lowThreshold < 1']),
    ...provenanceProblems(provenance),
  ]
}

export const ContentType = {
  /**
   * Declare a content type. A broken declaration throws at module load: a programming error its
   * own test catches.
   */
  define: <const TDeclaration extends ContentType>(declaration: TDeclaration): TDeclaration => {
    const problems = problemsOf(declaration)
    if (problems.length > 0) {
      throw new Error(
        `Content type ${declaration.gameId}/${declaration.contentType}: ${problems.join('; ')}`,
      )
    }
    return Object.freeze(declaration)
  },

  /** The key a content type is stored and logged under: `<gameId>/<contentType>`. */
  key: (type: Pick<ContentType, 'gameId' | 'contentType'>): string =>
    `${type.gameId}/${type.contentType}`,
} as const
