import type { Context } from 'hono'
import type { Caller, CallerContext } from '../../../server/caller'
import type { Database } from '../../../server/db/database'
import { refuse } from '../../../server/errors'
import type { AskedVoice, SaidLine } from '../../../shared/audition/auditionApi'
import type { CueSheet } from '../../../shared/audition/cueSheet'
import { SaidWords } from '../../../shared/audition/saidWords'
import { telemetry } from '../../../shared/telemetry'
import { GameFiles } from './gameFiles'
import { Recordings } from './recordings'
import { speakerOf } from './speaker'

/**
 * Has a line said in the game's own voice (docs/specs/010-audition/audition.md, Money). The characters are taken before
 * the call and given back only when the voice refused, so that nothing is ever said that was not counted.
 */

type Place = {
  readonly db: Database
  readonly gameId: string
  readonly sheet: CueSheet | null
  readonly moment: string
  readonly line: string
}

export const sayLine = async (
  context: Context<CallerContext>,
  { kind, userId }: Caller,
  { db, gameId, sheet, moment: momentId, line }: Place,
  { id, language, words }: AskedVoice,
): Promise<SaidLine> => {
  if (kind !== 'member')
    return refuse(403, 'forbidden', 'A line is paid for by a person, signed in to the studio')
  const moment = sheet?.moments.find((one) => one.id === momentId)
  if (sheet === null || moment?.narration === undefined)
    return refuse(404, 'not_found', 'This game says nothing at that moment')
  const voice = SaidWords.voiceOf(sheet, moment)
  if (voice === undefined || !voice.speaks.includes(language))
    return refuse(400, 'bad_request', 'This game has no voice that speaks this language')

  const said = SaidWords.of(moment, words)
  const asked = {
    id,
    gameId,
    lineId: line,
    language,
    words,
    said,
    voice: voice.voice,
    model: voice.model,
  }
  if (!(await Recordings.reserve(db, { ...asked, madeBy: userId, madeAt: new Date() }))) {
    const before = await Recordings.call(db, gameId, id)
    if (before?.state === 'said' && before.file !== null)
      return {
        recording: {
          id,
          line: before.lineId,
          language: before.language,
          words: before.words,
          file: before.file,
        },
        left: await Recordings.left(db),
      }
    if (before !== null) return refuse(409, 'conflict', 'This line is being said already')
    telemetry.trace('audition', 'a line was not said: no characters left', { game: gameId })
    return refuse(
      429,
      'unavailable',
      `This line takes ${said.length} characters, more than are left`,
    )
  }

  const spoken = await speakerOf(context.env).say({
    voice: voice.voice,
    model: voice.model,
    text: said,
  })
  if (!spoken.ok) {
    await Recordings.settle(db, id, {
      state: 'failed',
      file: null,
      ...(spoken.mayBeCounted ? {} : { characters: 0 }),
    })
    return refuse(502, 'unavailable', spoken.why)
  }
  const file = await GameFiles.keep(context.env.STUDIO_ASSETS, gameId, spoken)
  await Recordings.settle(db, id, {
    state: 'said',
    file,
    ...(spoken.characters === null ? {} : { characters: spoken.characters }),
  })
  telemetry.trace('audition', 'a line was said', {
    game: gameId,
    characters: spoken.characters ?? said.length,
  })
  return { recording: { id, line, language, words, file }, left: await Recordings.left(db) }
}
