/**
 * Player verdicts on content sets (docs/specs/015-studio/content-sets.md#verdicts). On every showing
 * of a servable set a player may give stars, then optionally a difficulty and a "not family
 * friendly" flag. Every showing takes its own verdict; the studio keeps every verdict and sums a
 * set's current testing run. The content type's verdict policy turns the sum into moves: flags
 * first, then a testing set's stars discard or promote it (`automaticStatus`).
 */

import { mean } from '../../fabric/patterns/averages'
import { clamp } from '../../fabric/patterns/clamp'
import { roundToPlaces } from '../../fabric/patterns/roundToPlaces'
import { isWholeNumber } from '../../fabric/patterns/wholeNumber'
import type { PlayerUid } from '../../fabric/player/PlayerUid'
import {
  FAMILY_FRIENDLY_FLAG,
  FlagPolicy,
  type FlagRule,
  type FlagTarget,
  type NamedFlagTarget,
  type VerdictPolicy,
} from './ContentType'
import type {
  ContentSet,
  ContentSetStatus,
  DifficultyBand,
  Verdict as StoredVerdict,
  VerdictChoice,
  VerdictDifficulty,
  VerdictQuality,
  VerdictSummary,
} from './types'

/** One stored verdict (`types.ts`), its outcome typed by the content type. */
export type Verdict<TOutcome = unknown> = StoredVerdict<TOutcome>

/** Highest quality, in stars. */
export const MAX_QUALITY = 5

/** Highest difficulty. */
export const MAX_DIFFICULTY = 7

/** Why a player's choice is refused. */
export type VerdictChoiceRejection = 'invalidQuality' | 'invalidDifficulty' | 'invalidFlag'

export type VerdictChoiceValidation =
  | { readonly ok: true; readonly value: VerdictChoice }
  | { readonly ok: false; readonly reason: VerdictChoiceRejection }

/** A move the verdict pipeline makes on its own. */
export type AutomaticMove =
  | Extract<ContentSetStatus, 'flagged' | 'discarded' | 'live'>
  | FlagTarget
  | NamedFlagTarget

/** Why the pipeline moved a set: a sentence for people, and the rule and numbers for the audit. */
export type MoveExplanation = {
  readonly reason: string
  readonly detail: Readonly<Record<string, string | number>>
}

const isQuality = (value: unknown): value is VerdictQuality => isWholeNumber(value, 1, MAX_QUALITY)

const isDifficulty = (value: unknown): value is VerdictDifficulty =>
  isWholeNumber(value, 1, MAX_DIFFICULTY)

const emptyDistribution = (): Record<VerdictQuality, number> => ({ 1: 0, 2: 0, 3: 0, 4: 0, 5: 0 })

const twoPlaces = (value: number): string => roundToPlaces(value, 2).toString()

type Verdictable = Pick<ContentSet, 'status' | 'familyFriendlyVerified'>

/** The players behind one flag rule's name in a summary. */
const flagCount = (summary: VerdictSummary, name: string): number =>
  name === FAMILY_FRIENDLY_FLAG ? summary.notFamilyFriendlyCount : (summary.flagsByName[name] ?? 0)

/** Whether a rule's players reach its threshold on a set it may still move. */
const crosses = (set: Verdictable, summary: VerdictSummary, rule: FlagRule): boolean =>
  !(rule.name === FAMILY_FRIENDLY_FLAG && set.familyFriendlyVerified) &&
  flagCount(summary, rule.name) >= rule.threshold

/** Whether any player's flag of any name is open in the run. */
const hasOpenFlag = (summary: VerdictSummary): boolean =>
  summary.notFamilyFriendlyCount > 0 ||
  Object.values(summary.flagsByName).some((count) => count > 0)

/** Words for a flag's name in a status note: `wrongAnswer` reads "wrong answer". */
const nameInWords = (name: string): string =>
  name.replaceAll(/[A-Z]/g, (letter) => ` ${letter.toLowerCase()}`)

export const Verdict = {
  /**
   * Validate a player's choice: whole stars 1 to 5, a difficulty 1 to 7 or none (absent or null),
   * the flag a boolean (absent is false).
   */
  validateChoice: (input: {
    readonly quality?: unknown
    readonly difficulty?: unknown
    readonly notFamilyFriendly?: unknown
  }): VerdictChoiceValidation => {
    const { quality } = input
    const difficulty = input.difficulty ?? null
    const notFamilyFriendly = input.notFamilyFriendly ?? false
    if (!isQuality(quality)) return { ok: false, reason: 'invalidQuality' }
    if (difficulty !== null && !isDifficulty(difficulty)) {
      return { ok: false, reason: 'invalidDifficulty' }
    }
    if (typeof notFamilyFriendly !== 'boolean') return { ok: false, reason: 'invalidFlag' }
    return { ok: true, value: { quality, difficulty, notFamilyFriendly } }
  },

  /** The key of one showing: a round of a match, for one player. Its verdict is stored under it. */
  showingKey: (showing: {
    readonly matchId: string
    readonly roundNumber: number
    readonly uid: PlayerUid
  }): string => `${showing.matchId}:${showing.roundNumber}:${showing.uid}`,

  /**
   * The verdicts of a set's current testing run: given at or after `testingSince`. Older verdicts
   * stay as history; a set with no run yet counts every verdict.
   */
  currentRun: <T extends Pick<StoredVerdict, 'ratedAt'>>(
    verdicts: ReadonlyArray<T>,
    testingSince: string | null,
  ): T[] =>
    testingSince === null
      ? [...verdicts]
      : verdicts.filter((verdict) => Date.parse(verdict.ratedAt) >= Date.parse(testingSince)),

  /** The key of a named flag: one per player, name and set (content-sets.md#named-flags). */
  namedFlagKey: (flag: {
    readonly name: string
    readonly contentSetId: string
    readonly uid: PlayerUid
  }): string => `flag:${flag.name}:${flag.contentSetId}:${flag.uid}`,

  /**
   * A player's named flag on a set, given at `at`: a verdict without stars, difficulty or showing.
   * A `familyFriendly` flag also sets `notFamilyFriendly`.
   */
  namedFlag: (flag: {
    readonly name: string
    readonly contentSetId: string
    readonly uid: PlayerUid
    readonly at: string
  }): StoredVerdict => ({
    id: Verdict.namedFlagKey(flag),
    contentSetId: flag.contentSetId,
    uid: flag.uid,
    matchId: null,
    roundNumber: null,
    roundDurationMs: null,
    outcome: null,
    quality: null,
    difficulty: null,
    notFamilyFriendly: flag.name === FAMILY_FRIENDLY_FLAG,
    flagName: flag.name,
    ratedAt: flag.at,
  }),

  /**
   * Sum a run: every verdict counts, each axis over the verdicts carrying it, a flag once per player
   * and name.
   */
  summarise: (
    verdicts: ReadonlyArray<
      Pick<StoredVerdict, 'uid' | 'quality' | 'difficulty' | 'notFamilyFriendly' | 'flagName'>
    >,
    plays = 0,
  ): VerdictSummary => {
    const distribution = emptyDistribution()
    const qualities: VerdictQuality[] = []
    const difficulties: VerdictDifficulty[] = []
    const flaggers = new Set<string>()
    const namedFlaggers = new Map<string, Set<string>>()
    for (const verdict of verdicts) {
      if (verdict.quality !== null) {
        qualities.push(verdict.quality)
        distribution[verdict.quality] += 1
      }
      if (verdict.difficulty !== null) difficulties.push(verdict.difficulty)
      if (verdict.notFamilyFriendly) flaggers.add(verdict.uid)
      const name = verdict.flagName
      if (name !== null && name !== FAMILY_FRIENDLY_FLAG) {
        const players = namedFlaggers.get(name) ?? new Set<string>()
        players.add(verdict.uid)
        namedFlaggers.set(name, players)
      }
    }
    const difficultyAverage = mean(difficulties) ?? 0
    const level = difficulties.length === 0 ? null : Verdict.difficultyLevel(difficultyAverage)
    return {
      count: verdicts.length,
      quality: { count: qualities.length, average: mean(qualities) ?? 0, distribution },
      difficulty: {
        count: difficulties.length,
        average: difficultyAverage,
        level,
        band: level === null ? null : Verdict.difficultyBand(level),
      },
      notFamilyFriendlyCount: flaggers.size,
      flagsByName: Object.fromEntries(
        [...namedFlaggers].map(([name, players]) => [name, players.size]),
      ),
      plays,
    }
  },

  /** The difficulty level of a mean difficulty: rounded half up, within 1-7. */
  difficultyLevel: (meanDifficulty: number): VerdictDifficulty => {
    const level = clamp(Math.round(meanDifficulty), 1, MAX_DIFFICULTY)
    return isDifficulty(level) ? level : 1
  },

  /** easy 1-2, medium 3-5, hard 6-7. */
  difficultyBand: (level: VerdictDifficulty): DifficultyBand =>
    level <= 2 ? 'easy' : level <= 5 ? 'medium' : 'hard',

  /** A testing set's stars qualify it for live. */
  isPromotable: (summary: VerdictSummary, policy: VerdictPolicy): boolean => {
    const { promote } = policy
    if ('minPlays' in promote) return summary.plays >= promote.minPlays && !hasOpenFlag(summary)
    return (
      summary.quality.count >= promote.minVerdicts &&
      summary.quality.average >= promote.minMeanQuality
    )
  },

  /** A testing set's stars send it to the discard queue; never under a policy that keeps them. */
  isDiscardable: (summary: VerdictSummary, policy: VerdictPolicy): boolean =>
    policy.discard !== null &&
    summary.quality.count >= policy.discard.minVerdicts &&
    summary.quality.average <= policy.discard.maxMeanQuality,

  /**
   * The first flag rule whose players reach its threshold, `familyFriendly` first, or null. The
   * family-friendly rule never holds a set verified family friendly; any other name still may.
   */
  heldBy: (set: Verdictable, summary: VerdictSummary, policy: VerdictPolicy): FlagRule | null =>
    FlagPolicy.rules(policy.flags).find((rule) => crosses(set, summary, rule)) ?? null,

  /** Enough players flagged a set: a review is due. */
  isHeldByFlags: (set: Verdictable, summary: VerdictSummary, policy: VerdictPolicy): boolean =>
    Verdict.heldBy(set, summary, policy) !== null,

  /**
   * Where the verdict pipeline moves a set on its verdicts alone, or null to keep it. Only a servable
   * set moves. Flags come first (a safety review outranks a quality review): a set held by its flags
   * moves to the policy's flag target, and moves no further while it is there. Then a testing set's
   * stars discard or promote it; a live set never moves on its stars.
   */
  automaticStatus: (
    set: Verdictable,
    summary: VerdictSummary,
    policy: VerdictPolicy,
  ): AutomaticMove | null => {
    if (set.status !== 'testing' && set.status !== 'live') return null
    const rule = Verdict.heldBy(set, summary, policy)
    if (rule !== null) return set.status === rule.moveTo ? null : rule.moveTo
    if (set.status !== 'testing') return null
    if (Verdict.isDiscardable(summary, policy)) return 'discarded'
    if (Verdict.isPromotable(summary, policy)) return 'live'
    return null
  },

  /**
   * Why the pipeline made `to`: the rule its numbers crossed. Mirrors `automaticStatus`, whose
   * answer it explains; a discard is explained only under a policy that discards.
   */
  explainMove: (
    to: AutomaticMove,
    summary: VerdictSummary,
    policy: VerdictPolicy,
  ): MoveExplanation => {
    const numbers = {
      verdicts: summary.count,
      qualityCount: summary.quality.count,
      qualityAverage: summary.quality.average,
      notFamilyFriendlyCount: summary.notFamilyFriendlyCount,
    }
    const average = twoPlaces(summary.quality.average)
    const flag = FlagPolicy.rules(policy.flags).find(
      (rule) => rule.moveTo === to && flagCount(summary, rule.name) >= rule.threshold,
    )
    if (flag?.name === FAMILY_FRIENDLY_FLAG) {
      const { threshold } = flag
      return {
        reason: `${summary.notFamilyFriendlyCount} players flagged it not family friendly (threshold ${threshold})`,
        detail: { ...numbers, rule: 'familyFriendlyFlags', threshold },
      }
    }
    if (flag !== undefined) {
      const players = flagCount(summary, flag.name)
      return {
        reason: `${players} players flagged it ${nameInWords(flag.name)} (${flag.name}, threshold ${flag.threshold})`,
        detail: {
          ...numbers,
          rule: 'namedFlags',
          flagName: flag.name,
          threshold: flag.threshold,
          flags: players,
        },
      }
    }
    if (to === 'discarded' && policy.discard !== null) {
      const { minVerdicts, maxMeanQuality } = policy.discard
      return {
        reason: `mean stars ${average} at or below ${maxMeanQuality} over ${summary.quality.count} rated verdicts (at least ${minVerdicts})`,
        detail: { ...numbers, rule: 'meanStarsAtMost', threshold: maxMeanQuality, minVerdicts },
      }
    }
    const { promote } = policy
    if ('minPlays' in promote) {
      return {
        reason: `played ${summary.plays} times (at least ${promote.minPlays}) with no open flag`,
        detail: {
          ...numbers,
          rule: 'playsAtLeast',
          threshold: promote.minPlays,
          plays: summary.plays,
        },
      }
    }
    const { minVerdicts, minMeanQuality } = promote
    return {
      reason: `mean stars ${average} at or above ${minMeanQuality} over ${summary.quality.count} rated verdicts (at least ${minVerdicts})`,
      detail: { ...numbers, rule: 'meanStarsAtLeast', threshold: minMeanQuality, minVerdicts },
    }
  },
} as const
