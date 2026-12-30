/**
 * `yarn studio audition ...` (docs/specs/010-audition/castings.md, The API and the command): an agent has the sounds and
 * songs of a game found, by its person's access. How a game goes all the way stands in
 * docs/instructions/casting-sounds-and-songs.md.
 */
import type { OpenGame } from '../../src/shared/audition/auditionApi'
import { begunCastings, castingLine } from '../../src/shared/casting/castingApi'
import {
  changedWords,
  REFUSED_FOR,
  refusals,
  refusedFor,
  wish,
  wishes,
} from '../../src/shared/casting/steering'
import { JUDGE_SUBJECTS, type JudgeSubject } from '../../src/shared/types/audioJudge'
import { StudioError } from '../client/index'
import { shortId, table, when } from '../output'
import { type Command, type CommandContext, operand, textFlag, usage } from '../registry'
import {
  AUDITION,
  by,
  castingOf,
  castingRows,
  castingsOf,
  gameOf,
  gamesOf,
  neededFlag,
  openedGame,
  readCasting,
  subjectOf,
  takeAt,
  untilOver,
  waitOf,
  wholeRows,
} from './auditionShared'

const FOR = 'sound or music'
const WAIT = 'ends when all are done, or after so many seconds (alone: 2400)'

const games: Command = {
  path: ['audition', 'games'],
  usage: '',
  summary: 'the games whose sounds and songs you may hear or choose',
  run: async (context) => {
    const items = await gamesOf(context)
    return {
      lines:
        items.length === 0
          ? ['No games: their owner gives access on the page of each']
          : table([
              ['game', 'name', 'you', 'last pushed'],
              ...items.map((one) => [shortId(one.id), one.name, one.may, when(one.pushedAt)]),
            ]),
      json: { items },
    }
  },
}

type Place = { readonly moment: string; readonly subject: JudgeSubject }

/** The moments that are still open and that the game can play already. */
const openPlaces = ({ sheet, sounds, music }: OpenGame): readonly Place[] =>
  (sheet?.moments ?? []).flatMap((one) =>
    one.waits !== undefined
      ? []
      : [
          ...(one.sound === undefined || sounds[one.id]?.settled === true
            ? []
            : [{ moment: one.id, subject: 'sound' as const }]),
          ...(one.music === undefined || music[one.id]?.settled === true
            ? []
            : [{ moment: one.id, subject: 'music' as const }]),
        ],
  )

/** The moments that were named, each for what it has. */
const namedPlaces = ({ sheet }: OpenGame, moments: readonly string[], fix: string) =>
  moments.flatMap((id): readonly Place[] => {
    const found = sheet?.moments.find((one) => one.id === id)
    if (found === undefined) throw usage(`The game has no moment ${id}`, fix)
    return JUDGE_SUBJECTS.filter((subject) => found[subject] !== undefined).map((subject) => ({
      moment: id,
      subject,
    }))
  })

const waited = async (
  context: CommandContext,
  game: Awaited<ReturnType<typeof gameOf>>,
  { ids, seconds }: { readonly ids: ReadonlySet<string>; readonly seconds: number },
) => {
  const items = await untilOver(context, game, { ids, seconds })
  const open = items.filter(({ endedAt }) => endedAt === null)
  if (open.length > 0)
    throw new StudioError(
      'unexpected',
      [
        `${open.length} of ${items.length} castings are not done after ${seconds} s`,
        ...castingRows(open),
      ].join('\n'),
      { fix: `yarn studio audition castings ${shortId(game.id)} --wait` },
    )
  return { lines: castingRows(items), json: { items } }
}

const cast: Command = {
  path: ['audition', 'cast'],
  usage: '<game> <moment>... | <game> --open',
  summary: 'has the sounds or songs of moments made, heard and sifted, until the good ones stand',
  flags: {
    open: 'every moment that is not settled, instead of naming them',
    for: `${FOR} alone; without it whatever each moment has`,
    from: 'begin at a sound or a song that is there: its name, or how its file begins; for one moment',
    filed:
      'begin with the songs that lie there: they are heard and put in order before any is made',
    anew: 'ends a casting that runs there and begins again, with every wish since',
    wait: WAIT,
  },
  run: async (context) => {
    const fix = 'yarn studio audition cast <game> <moment>'
    const game = await gameOf(context, operand(context, cast, 0, 'the game'))
    const moments = context.operands.slice(1)
    const seconds = waitOf(context, fix)
    const isFiled = context.args.flags.filed === true
    const subject = isFiled ? 'music' : subjectOf(context, fix)
    const isOpen = context.args.flags.open === true
    if (isFiled && textFlag(context, 'from') !== null)
      throw usage('--from begins at one song, --filed at all that lie there', fix)
    if (isOpen === moments.length > 0)
      throw usage('Name the moments, or say --open for all that are not settled', fix)
    const opened = await openedGame(context, game)
    const places = (isOpen ? openPlaces(opened) : namedPlaces(opened, moments, fix)).filter(
      (one) => subject === null || one.subject === subject,
    )
    if (places.length === 0) throw usage('None of these moments has anything to cast', fix)
    const asked = textFlag(context, 'from')
    const [first] = places
    if (
      asked !== null &&
      (first === undefined || new Set(places.map((one) => one.moment)).size > 1)
    )
      throw usage('--from begins at one sound of one moment', fix)
    const from =
      asked === null || first === undefined ? null : takeAt(opened, first.moment, { asked, fix })
    const begun: (Place & { readonly id: string })[] = []
    const running: Place[] = []
    for (const one of JUDGE_SUBJECTS) {
      const own = places.filter((place) => place.subject === one).map((place) => place.moment)
      if (own.length === 0 || (from !== null && from.subject !== one)) continue
      const answer = await context.client().postJson(
        `${AUDITION}/${game.id}/castings`,
        {
          subject: one,
          moments: own,
          anew: context.args.flags.anew === true,
          filed: isFiled,
          ...(from === null ? {} : { from: { name: from.name, prompt: from.prompt } }),
        },
        by(begunCastings),
      )
      begun.push(...answer.begun.map((place) => ({ ...place, subject: one })))
      running.push(...answer.running.map((moment) => ({ moment, subject: one })))
    }
    if (seconds !== null) {
      const isOwn = (moment: string, of: JudgeSubject) =>
        [...begun, ...running].some((one) => one.moment === moment && one.subject === of)
      const all = await castingsOf(context, game, { moment: null, subject: null })
      const ids = new Set(all.filter((one) => isOwn(one.moment, one.subject)).map(({ id }) => id))
      return waited(context, game, { ids, seconds })
    }
    return {
      lines: [
        ...(begun.length === 0
          ? []
          : table(begun.map((one) => ['begun', shortId(one.id), one.moment, one.subject]))),
        ...running.map(
          (one) => `runs already: ${one.moment}, ${one.subject} (--anew begins again)`,
        ),
        `wait for all: yarn studio audition castings ${shortId(game.id)} --wait`,
      ],
      json: { begun, running },
    }
  },
}

const castings: Command = {
  path: ['audition', 'castings'],
  usage: '<game> [<moment>]',
  summary: 'the newest casting of every moment, or all of one: what each does and how long still',
  flags: { for: `${FOR} alone`, wait: WAIT },
  run: async (context) => {
    const fix = 'yarn studio audition castings <game>'
    const game = await gameOf(context, operand(context, castings, 0, 'the game'))
    const [subject, seconds] = [subjectOf(context, fix), waitOf(context, fix)]
    const moment = context.operands[1] ?? null
    const items = await castingsOf(context, game, { moment, subject })
    const running = items.filter(({ endedAt }) => endedAt === null)
    if (seconds !== null && running.length > 0)
      return waited(context, game, { ids: new Set(running.map(({ id }) => id)), seconds })
    return { lines: castingRows(items), json: { items } }
  },
}

const show: Command = {
  path: ['audition', 'show'],
  usage: '<game> <casting|moment>',
  summary:
    'all of a casting: its brief, questions, ideas, what it shows and why, and what it left out',
  run: async (context) => {
    const game = await gameOf(context, operand(context, show, 0, 'the game'))
    const { id } = await castingOf(context, game, operand(context, show, 1, 'the casting'))
    const whole = await readCasting(context, game, id)
    return { lines: wholeRows(whole), json: whole }
  },
}

const stop: Command = {
  path: ['audition', 'stop'],
  usage: '<game> <casting|moment>',
  summary: 'ends a casting; what it shows by then stays',
  run: async (context) => {
    const game = await gameOf(context, operand(context, stop, 0, 'the game'))
    const { id } = await castingOf(context, game, operand(context, stop, 1, 'the casting'))
    const line = await context
      .client()
      .postJson(`${AUDITION}/${game.id}/castings/${id}/stop`, {}, by(castingLine))
    return { lines: castingRows([line]), json: line }
  },
}

const wishCommand: Command = {
  path: ['audition', 'wish'],
  usage: '<game> [<words>]',
  summary:
    'asks something of every casting from now on: "drier, less metal"; without words lists the wishes',
  flags: {
    moment: 'for this moment alone; without it for the whole game',
    for: `${FOR} (sound when left out): a wish for the sounds says nothing of the songs`,
    'take-back': 'takes the wish back whose id begins so',
  },
  run: async (context) => {
    const fix = 'yarn studio audition wish <game> "drier, less metal" --moment <moment>'
    const game = await gameOf(context, operand(context, wishCommand, 0, 'the game'))
    const path = `${AUDITION}/${game.id}/wishes`
    const words = context.operands.slice(1).join(' ').trim()
    const back = textFlag(context, 'take-back')
    if (words !== '') {
      const made = await context.client().postJson(
        path,
        {
          words,
          moment: textFlag(context, 'moment'),
          subject: subjectOf(context, fix) ?? 'sound',
        },
        by(wish),
      )
      return {
        lines: [
          `wish ${shortId(made.id)} holds from the next casting on`,
          `cast again: yarn studio audition cast ${shortId(game.id)} ${made.moment ?? '--open'} --for ${made.subject} --anew`,
        ],
        json: made,
      }
    }
    const { items } = await context.client().getJson(path, by(wishes))
    if (back !== null) {
      const [found, ...others] = items.filter(({ id }) => id.startsWith(back))
      if (found === undefined || others.length > 0) throw usage(`No one wish ${back}`, fix)
      await context.client().request('DELETE', `${path}/${found.id}`)
      return { lines: [`taken back: ${found.words}`], json: found }
    }
    return {
      lines:
        items.length === 0
          ? ['No wishes']
          : table(
              items.map((one) => [
                shortId(one.id),
                one.moment ?? 'the whole game',
                one.subject,
                one.words,
              ]),
            ),
      json: { items },
    }
  },
}

const refuseCommand: Command = {
  path: ['audition', 'refuse'],
  usage: '<game> [<moment> <sound|song>]',
  summary:
    'turns a sound or a song down, by its name or how its file begins; without one lists what was',
  flags: {
    why: Object.entries(REFUSED_FOR)
      .map(([why, words]) => `${why} (${words})`)
      .join(', '),
    'take-back': 'takes the refusal back',
  },
  run: async (context) => {
    const fix = 'yarn studio audition refuse <game> <moment> <sound> --why wrong'
    const game = await gameOf(context, operand(context, refuseCommand, 0, 'the game'))
    const path = `${AUDITION}/${game.id}/refusals`
    const { items } = await context.client().getJson(path, by(refusals))
    const [, moment] = context.operands
    if (moment === undefined)
      return {
        lines:
          items.length === 0
            ? ['Nothing was turned down']
            : table(
                items.map((one) => [
                  one.moment,
                  one.subject,
                  shortId(one.file),
                  one.name,
                  one.why === null ? '-' : REFUSED_FOR[one.why],
                ]),
              ),
        json: { items },
      }
    const asked = context.operands.slice(2).join(' ')
    if (asked === '') throw usage('Missing the sound or the song', fix)
    if (context.args.flags['take-back'] !== undefined) {
      const refused = items.find(
        (one) => one.moment === moment && (one.name === asked || one.file.startsWith(asked)),
      )
      if (refused === undefined) throw usage(`${asked} was not turned down at ${moment}`, fix)
      await context
        .client()
        .request('DELETE', `${path}/${encodeURIComponent(moment)}/${refused.file}`)
      return { lines: [`taken back: ${refused.name}`], json: refused }
    }
    const why = refusedFor.nullable().safeParse(textFlag(context, 'why'))
    if (!why.success) throw usage(`--why is one of ${Object.keys(REFUSED_FOR).join(', ')}`, fix)
    const take = takeAt(await openedGame(context, game), moment, { asked, fix })
    await context.client().request('PUT', `${path}/${encodeURIComponent(moment)}/${take.file}`, {
      json: { why: why.data },
    })
    return {
      lines: [`turned down: ${take.name}; it leaves the shortlist at the next hearing`],
      json: { moment, file: take.file, name: take.name, why: why.data },
    }
  },
}

const rescue: Command = {
  path: ['audition', 'rescue'],
  usage: '<game> <casting|moment> <take>',
  summary: 'brings a take back that a casting left out, to where the page shows it',
  run: async (context) => {
    const game = await gameOf(context, operand(context, rescue, 0, 'the game'))
    const { id } = await castingOf(context, game, operand(context, rescue, 1, 'the casting'))
    const take = operand(context, rescue, 2, 'the take, as `show` names it (1a-3)')
    const answer = await context
      .client()
      .request(
        'POST',
        `${AUDITION}/${game.id}/castings/${id}/takes/${encodeURIComponent(take)}/rescue`,
      )
    return { lines: [`${take} stands on the page again`], json: await answer.json() }
  },
}

const words: Command = {
  path: ['audition', 'words'],
  usage: '<game> <moment> --from <sound|song> --wish <words>',
  summary: 'writes the words of a sound or a song anew by a wish, and makes nothing yet',
  flags: {
    from: 'the sound or the song in hand: its name, or how its file begins',
    wish: 'what should change: "drier, less metal"',
  },
  run: async (context) => {
    const fix = `yarn studio audition words ${words.usage}`
    const game = await gameOf(context, operand(context, words, 0, 'the game'))
    const moment = operand(context, words, 1, 'the moment')
    const [asked, wished] = [neededFlag(context, 'from', fix), neededFlag(context, 'wish', fix)]
    const { subject, name, prompt } = takeAt(await openedGame(context, game), moment, {
      asked,
      fix,
    })
    const now = await context
      .client()
      .postJson(
        `${AUDITION}/${game.id}/${subject === 'sound' ? 'sounds' : 'songs'}/${encodeURIComponent(moment)}/words`,
        { from: { name, prompt }, wish: wished },
        by(changedWords),
      )
    return {
      lines: [`was  ${name}: ${prompt}`, `now  ${now.name}: ${now.prompt}`],
      json: { was: { name, prompt }, now },
    }
  },
}

export const auditionCommands: readonly Command[] = [
  games,
  cast,
  castings,
  show,
  stop,
  wishCommand,
  refuseCommand,
  rescue,
  words,
]
