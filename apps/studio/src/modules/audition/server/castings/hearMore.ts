import { and, eq, sql } from 'drizzle-orm'
import { graphicsJobs } from '../../../../server/db/graphicsSchema'
import type { StudioEnv } from '../../../../server/env'
import { refuse } from '../../../../server/errors'
import { AUDITION_FOLDER } from '../../../../shared/audition/auditionApi'
import { REFUSAL_STATUS } from '../../../../shared/brainstorm/refusals'
import { CastingMatter } from '../../../../shared/casting/castingMatter'
import type { Listening } from '../../../../shared/casting/castingWriter'
import { type AskedMoreHeard, MORE_MOST, MoreHeard } from '../../../../shared/casting/moreHeard'
import { PlayerUid } from '../../../../shared/kernel'
import { Hearings } from '../../../generation/server/hearings/hearings'
import { AskWords, wordsDependenciesOf } from '../../../words/server/askWords'
import { FinishedSound } from '../finishedSound'
import { auditionDatabase, type GameRow, Games } from '../games'
import { auditionTake } from '../schema'
import { CastingStore } from './castingStore'
import { shelfOf } from './shelves'
import { Steering } from './steering'

/**
 * Ten more of a sound, heard (docs/specs/010-audition/castings.md, Steering): one hearing of the row, asked with the
 * questions of the moment's newest casting, or with new ones where it has none.
 */

type Place = { readonly game: GameRow; readonly momentId: string; readonly userId: string }

const jobsOf = (gameId: string): string => `more-${gameId}-`

/** A sound that was bent lies here while it is heard; the others are heard where they lie. */
const bentFolder = (job: string): string => `${AUDITION_FOLDER}/heard/${job}/`

const matterOf = async (env: StudioEnv, { game, momentId }: Place): Promise<CastingMatter> => {
  const db = auditionDatabase(env.STUDIO_DB)
  const sheet = Games.sheetOf(game)
  const moment = sheet?.moments.find((one) => one.id === momentId)
  const [wishes, refusals, chosen] = await Promise.all([
    Steering.wishes(db, game.id),
    Steering.refusals(db, game.id, momentId),
    shelfOf('sound').chosen(db, game.id, [momentId]),
  ])
  const matter =
    !sheet || moment === undefined
      ? null
      : CastingMatter.of(
          'sound',
          { sheet, moment },
          {
            liked: chosen.get(momentId)?.map(({ name }) => name) ?? [],
            ...Steering.sinceOf({ momentId, subject: 'sound' }, { wishes, refusals }),
          },
        )
  return matter ?? refuse(404, 'not_found', 'No such moment with a sound')
}

/** What the moment's sounds are listened for: as its newest casting that knows. */
const listeningOf = async (
  env: StudioEnv,
  { game, momentId, userId }: Place,
  matter: CastingMatter,
): Promise<Listening> => {
  const castings = await CastingStore.newest(auditionDatabase(env.STUDIO_DB), game.id, {
    momentId,
    subject: 'sound',
  })
  const known = castings.find(({ work }) => work.questions.length > 0)?.work
  if (known !== undefined) return known
  const uid = PlayerUid.parse(userId)
  if (!uid.ok) return refuse(403, 'forbidden', 'No member asks')
  const written = await AskWords.ask(wordsDependenciesOf(env), uid.value, {
    call: 'casting questions',
    about: CastingMatter.about(matter),
    ...CastingMatter.writer(matter).questions(),
  })
  if (written.ok) return written.value
  const { code, message } = written.violation
  return refuse(REFUSAL_STATUS[code], 'unavailable', message)
}

/** Queues the hearing, and answers its id; null when no judge is chosen. */
const begin = async (
  env: StudioEnv,
  place: Place,
  { sounds }: AskedMoreHeard,
): Promise<string | null> => {
  const { game, momentId, userId } = place
  const matter = await matterOf(env, place)
  const files = JSON.stringify(sounds.map(({ take }) => take))
  const made = await auditionDatabase(env.STUDIO_DB)
    .select({ file: auditionTake.file })
    .from(auditionTake)
    .where(
      and(
        eq(auditionTake.gameId, game.id),
        eq(auditionTake.momentId, momentId),
        sql`${auditionTake.file} IN (SELECT value FROM json_each(${files}))`,
      ),
    )
  const isMade = new Set(made.map(({ file }) => file))
  if (sounds.some(({ take }) => !isMade.has(take)))
    return refuse(400, 'bad_request', 'A sound was never made for this moment')
  const judge = await Hearings.judgeFor(env.STUDIO_DB, 'sound')
  if (judge === null) return null
  if (env.STUDIO_ORIGIN === undefined) throw new Error('STUDIO_ORIGIN is not set')
  const { questions, captions } = await listeningOf(env, place, matter)
  const id = `${jobsOf(game.id)}${crypto.randomUUID()}`
  const takes: { id: string; storageKey: string }[] = []
  // One after the other: together they would hold every sound in memory at once.
  for (const { id: sound, take, semitones, stretch } of sounds) {
    const isBent = semitones !== 0 || stretch !== 1
    const storageKey = isBent
      ? `${bentFolder(id)}${takes.length}.wav`
      : `${AUDITION_FOLDER}/${game.id}/${take}`
    if (isBent) {
      const tuning = { take, semitones, stretch, gain: 1 }
      const bent = await FinishedSound.finish(env.STUDIO_ASSETS, game.id, tuning)
      await env.STUDIO_ASSETS.put(storageKey, bent, { httpMetadata: { contentType: 'audio/wav' } })
    }
    takes.push({ id: sound, storageKey })
  }
  await Hearings.queue(
    env,
    env.STUDIO_ORIGIN,
    {
      id,
      project: AUDITION_FOLDER,
      judge,
      subject: 'sound',
      brief: CastingMatter.words(matter),
      questions,
      captions,
      notes: takes.length,
      takes,
    },
    { kind: 'member', id: userId },
  )
  return id
}

/** The bent sounds of a hearing that is over: nobody hears them again. */
const clear = async (bucket: R2Bucket, id: string, count: number): Promise<void> => {
  await bucket.delete(Array.from({ length: count }, (_, index) => `${bentFolder(id)}${index}.wav`))
}

/** What became of a hearing of this game; null when it has no such hearing. */
const read = async (env: StudioEnv, gameId: string, id: string): Promise<MoreHeard | null> => {
  if (!id.startsWith(jobsOf(gameId))) return null
  const row = await auditionDatabase(env.STUDIO_DB)
    .select()
    .from(graphicsJobs)
    .where(and(eq(graphicsJobs.gameId, AUDITION_FOLDER), eq(graphicsJobs.id, id)))
    .get()
  if (row === undefined) return null
  if (row.status !== 'done' && row.status !== 'failed')
    return { state: 'hearing', why: null, sounds: [] }
  const answer = row.status === 'done' ? Hearings.answerOf(row) : null
  if (answer?.ok !== true) {
    await clear(env.STUDIO_ASSETS, id, MORE_MOST)
    return { state: 'failed', why: answer?.violation ?? row.lastError, sounds: [] }
  }
  const { task, result } = answer.value
  await clear(env.STUDIO_ASSETS, id, task.takes.length)
  return { state: 'done', why: null, sounds: MoreHeard.soundsOf(row.model ?? '', task, result) }
}

export const MoreHearing = { begin, read } as const
