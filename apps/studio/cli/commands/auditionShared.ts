/**
 * What the `yarn studio audition` commands share (docs/specs/010-audition/castings.md, The API and the command): which
 * game, which moments and which take is meant, the studio's answers, and the lines an agent reads.
 */
import { z } from 'zod'
import {
  gameLine,
  type GameLine,
  openGame,
  type OpenGame,
} from '../../src/shared/audition/auditionApi'
import {
  type CastingLine,
  castingLines,
  type WholeCasting,
  wholeCasting,
} from '../../src/shared/casting/castingApi'
import type { Decoder } from '../../src/shared/kernel'
import { JUDGE_SUBJECTS, type JudgeSubject } from '../../src/shared/types/audioJudge'
import { StudioError } from '../client/index'
import { shortId, table } from '../output'
import { type CommandContext, textFlag, usage } from '../registry'

export const AUDITION = '/api/v1/audition/games'
const gameLines = z.object({ items: z.array(gameLine) })

/** An answer as its schema reads it. */
export const by =
  <Answer>(schema: z.ZodType<Answer>): Decoder<Answer> =>
  (value) => {
    const read = schema.safeParse(value)
    if (read.success) return { ok: true, value: read.data }
    const [issue] = read.error.issues
    return {
      ok: false,
      violation: {
        message: `${issue?.path.join('.') ?? ''}: ${issue?.message ?? 'does not read'}`,
      },
    }
  }

/** The one of `all` that `asked` names: by its id, by how its id begins, or by its name. */
const named = <One extends { readonly id: string }>(
  all: readonly One[],
  asked: string,
  nameOf: (one: One) => string,
): readonly One[] => {
  const whole = all.filter(
    (one) => one.id === asked || nameOf(one).toLowerCase() === asked.toLowerCase(),
  )
  return whole.length > 0 ? whole : all.filter((one) => one.id.startsWith(asked))
}

const only = <One>(found: readonly One[], what: string, fix: string): One => {
  const [first, ...others] = found
  if (first === undefined) throw new StudioError('notFound', `No ${what}`, { fix })
  if (others.length > 0) throw usage(`${found.length} have ${what}: name one by its id`, fix)
  return first
}

export const gamesOf = async (context: CommandContext): Promise<readonly GameLine[]> =>
  (await context.client().getJson(AUDITION, by(gameLines))).items

export const gameOf = async (context: CommandContext, asked: string): Promise<GameLine> =>
  only(
    named(await gamesOf(context), asked, (one) => one.name),
    `game ${asked}`,
    'yarn studio audition games',
  )

export const openedGame = (context: CommandContext, game: GameLine): Promise<OpenGame> =>
  context.client().getJson(`${AUDITION}/${game.id}`, by(openGame))

/** `--for sound|music`, or null when it is left out. */
export const subjectOf = (context: CommandContext, fix: string): JudgeSubject | null => {
  const asked = context.args.flags.for
  if (asked === undefined) return null
  const subject = JUDGE_SUBJECTS.find((one) => one === asked)
  if (subject === undefined) throw usage('--for is sound or music', fix)
  return subject
}

/** The newest casting of every moment, or all of one, of sounds and of songs. */
export const castingsOf = async (
  context: CommandContext,
  game: GameLine,
  { moment, subject }: { readonly moment: string | null; readonly subject: JudgeSubject | null },
): Promise<readonly CastingLine[]> => {
  const at = moment === null ? '' : `&moment=${encodeURIComponent(moment)}`
  const lists = await Promise.all(
    (subject === null ? JUDGE_SUBJECTS : [subject]).map((one) =>
      context
        .client()
        .getJson(`${AUDITION}/${game.id}/castings?subject=${one}${at}`, by(castingLines)),
    ),
  )
  return lists.flatMap(({ items }) => items)
}

/** A casting by its id, by how that begins, or by its moment: then the newest there. */
export const castingOf = async (
  context: CommandContext,
  game: GameLine,
  asked: string,
): Promise<CastingLine> => {
  const all = await castingsOf(context, game, { moment: null, subject: null })
  const found = all.filter((one) => one.moment === asked || one.id.startsWith(asked))
  if (found.length > 0) return only(found, `casting ${asked}`, FIX_CASTINGS)
  // One that a newer one has replaced: only its whole id finds it.
  return readCasting(context, game, asked)
}

const FIX_CASTINGS = 'yarn studio audition castings <game>'

export const readCasting = (
  context: CommandContext,
  game: GameLine,
  id: string,
): Promise<WholeCasting> =>
  context
    .client()
    .getJson(`${AUDITION}/${game.id}/castings/${encodeURIComponent(id)}`, by(wholeCasting))

type Made = {
  readonly subject: JudgeSubject
  readonly file: string
  readonly name: string
  readonly prompt: string
}

/** Everything the page of the game shows at a moment: its sounds and its songs. */
const madeAt = ({ takes, songs }: OpenGame, moment: string): readonly Made[] => [
  ...(takes[moment] ?? []).map((one) => ({ subject: 'sound' as const, ...one })),
  ...(songs[moment] ?? []).map((one) => ({ subject: 'music' as const, ...one, name: one.title })),
]

/** A sound or a song at a moment, by its name or by how its file begins. */
export const takeAt = (
  game: OpenGame,
  moment: string,
  { asked, fix }: { readonly asked: string; readonly fix: string },
): Made =>
  only(
    named(
      madeAt(game, moment).map((one) => ({ ...one, id: one.file })),
      asked,
      (one) => one.name,
    ),
    `sound or song ${asked} at ${moment}`,
    fix,
  )

const WAIT_SECONDS = 40 * 60
const LOOK_MS = 10_000

/** `--wait` in seconds, null without it. */
export const waitOf = (context: CommandContext, fix: string): number | null => {
  const asked = context.args.flags.wait
  if (asked === undefined) return null
  const seconds = asked === true ? WAIT_SECONDS : Number(asked)
  if (!Number.isInteger(seconds) || seconds < 1)
    throw usage('--wait takes whole seconds, and stands last when it has none', fix)
  return seconds
}

const passing = (milliseconds: number): Promise<void> =>
  new Promise((resolve) => {
    setTimeout(resolve, milliseconds)
  })

const isOver = ({ endedAt }: CastingLine): boolean => endedAt !== null

/**
 * Looks until every casting of `ids` has ended or the time is up, says what changed meanwhile, and answers them as they
 * stand then.
 */
export const untilOver = async (
  context: CommandContext,
  game: GameLine,
  { ids, seconds }: { readonly ids: ReadonlySet<string>; readonly seconds: number },
): Promise<readonly CastingLine[]> => {
  let left = seconds * 1000
  const said = new Map<string, string>()
  for (;;) {
    const all = await castingsOf(context, game, { moment: null, subject: null })
    const own = all.filter(({ id }) => ids.has(id))
    for (const one of own) {
      const words = wordsOf(one).replace(/: \d+ of \d+ made/u, '')
      if (said.get(one.id) !== words) context.say(`  ${one.moment}  ${words}`)
      said.set(one.id, words)
    }
    if (own.every(isOver) || left <= 0) return own
    const nap = Math.min(LOOK_MS, left)
    await (context.pause ?? passing)(nap)
    left -= nap
  }
}

const minutes = (seconds: number): string =>
  seconds < 90 ? `${seconds} s` : `${Math.round(seconds / 60)} min`

/** What a casting does, what it waits for, and why it ended as it did. */
export const wordsOf = ({ says, waits, why, state }: CastingLine): string =>
  // Of one that failed or was stopped, what it says is the reason.
  [says, waits, state === 'done' ? why : null].filter((words) => words !== null).join('. ')

/** Castings, a line each. */
export const castingRows = (castings: readonly CastingLine[]): readonly string[] =>
  castings.length === 0
    ? ['No castings']
    : table([
        ['casting', 'moment', 'for', 'state', 'good', 'left', 'what it does'],
        ...castings.map((one) => [
          shortId(one.id),
          one.moment,
          one.subject,
          one.state,
          one.good === null ? '-' : String(one.good),
          one.secondsLeft === null ? '-' : minutes(one.secondsLeft),
          wordsOf(one),
        ]),
      ])

const question = (one: { readonly ask: string; readonly wants: string } | null | undefined) =>
  !one ? '-' : one.wants === 'yes' ? one.ask : `${one.ask} (no)`

const rowsOfShortlist = ({ shortlist, inFront }: CastingLine): readonly string[] => [
  `The ${shortlist.length} it shows${shortlist.length > inFront ? `, ${inFront} of them in front` : ''}:`,
  ...table([
    ['place', 'take', 'file', 'name', 'fit', 'meets best', 'meets worst'],
    ...shortlist.map((one) => [
      one.rank === null ? '-' : String(one.rank),
      one.take,
      shortId(one.file),
      one.name,
      one.fit === null ? '-' : `${Math.round(one.fit * 100)}%`,
      one.best.map(question).join(' '),
      question(one.worst),
    ]),
  ]),
  ...shortlist.flatMap(({ take, heard, change }) =>
    heard === null && change === null
      ? []
      : [`  ${take}: ${[heard, change].filter((words) => words !== null).join(' ')}`],
  ),
]

/** All of a casting: what it was for, what it asked, its ideas, what it shows, and why the others are left out. */
export const wholeRows = (casting: WholeCasting): readonly string[] => [
  `${casting.moment}, ${casting.subject}: ${wordsOf(casting)}`,
  `casting ${casting.id}, judge ${casting.judge ?? 'none'}`,
  '',
  casting.brief,
  '',
  ...casting.questions.map((one) => `  ${one.id}: ${question(one)}`),
  ...casting.passes.flatMap(({ ideas, ready, gated, lost }, index) => [
    '',
    `Pass ${index + 1}: ${ready} heard, ${gated} turned away by the gate, ${lost} lost`,
    ...ideas.map(
      (idea) =>
        `  ${idea.id} ${idea.name}${idea.from === null ? '' : ` (was ${idea.from})`}: ${idea.prompt}`,
    ),
  ]),
  '',
  ...(casting.shortlist.length === 0 ? ['It shows nothing yet'] : rowsOfShortlist(casting)),
  ...leftRows(casting),
  ...(casting.suggests.length === 0
    ? []
    : ['', 'What the judge would ask for next:', ...casting.suggests.map((one) => `  ${one}`)]),
]

/** Those left out by their reason, the most frequent first. */
const leftRows = ({ takes }: WholeCasting): readonly string[] => {
  const left = Map.groupBy(
    takes.filter((one) => !one.isListed),
    (one) => one.left ?? 'not weighed yet',
  )
  if (left.size === 0) return []
  return [
    '',
    'Left out:',
    ...[...left]
      .toSorted(([, one], [, other]) => other.length - one.length)
      .map(([why, those]) => `  ${why}: ${those.map((one) => one.id).join(' ')}`),
  ]
}

/** The text of a flag that has to be there. */
export const neededFlag = (context: CommandContext, name: string, fix: string): string => {
  const value = textFlag(context, name)
  if (value === null) throw usage(`Missing --${name}`, fix)
  return value
}
