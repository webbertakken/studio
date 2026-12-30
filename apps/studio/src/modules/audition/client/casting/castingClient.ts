import { z } from 'zod'
import { callApi, commandApi, jsonBody } from '../../../../client/api'
import type { SoundIdea } from '../../../../shared/audition/auditionApi'
import {
  type askedCastings,
  begunCastings,
  castingLine,
  castingLines,
  wholeCasting,
} from '../../../../shared/casting/castingApi'
import { type AskedMoreHeard, begunHearing, moreHeard } from '../../../../shared/casting/moreHeard'
import {
  changedWords,
  type RefusedFor,
  refusals,
  wish,
  wishes,
} from '../../../../shared/casting/steering'
import type { JudgeSubject } from '../../../../shared/types/audioJudge'

/** The calls for castings and for what steers them (docs/specs/010-audition/castings.md, The API and the command). */

const POST = { method: 'POST' } as const
type Asked = Omit<z.input<typeof askedCastings>, 'subject'>
/** Where the words of a sound and of a song are changed. */
const WORDS_AT = { sound: 'sounds', music: 'songs' } as const

export const castingCalls = (game: string, subject: JudgeSubject) => {
  const at = `/audition/games/${game}`
  const refusalOf = (moment: string, file: string) => `${at}/refusals/${moment}/${file}`
  return {
    newest: () => callApi(`${at}/castings?subject=${subject}`, castingLines),
    of: (moment: string) =>
      callApi(`${at}/castings?subject=${subject}&moment=${moment}`, castingLines),
    progress: (id: string) => callApi(`${at}/castings/${id}/progress`, castingLine),
    whole: (id: string) => callApi(`${at}/castings/${id}`, wholeCasting),
    begin: (asked: Asked) =>
      callApi(`${at}/castings`, begunCastings, { ...POST, ...jsonBody({ subject, ...asked }) }),
    stop: (id: string) => callApi(`${at}/castings/${id}/stop`, castingLine, POST),
    rescue: (id: string, take: string) =>
      callApi(`${at}/castings/${id}/takes/${take}/rescue`, z.object({ file: z.string() }), POST),
    wishes: () => callApi(`${at}/wishes`, wishes),
    wish: (words: string, moment: string | null) =>
      callApi(`${at}/wishes`, wish, { ...POST, ...jsonBody({ words, moment, subject }) }),
    takeBack: (id: string) => commandApi(`${at}/wishes/${id}`, { method: 'DELETE' }),
    refusals: () => callApi(`${at}/refusals`, refusals),
    refuse: (moment: string, file: string, why: RefusedFor | null) =>
      commandApi(refusalOf(moment, file), { method: 'PUT', ...jsonBody({ why }) }),
    forgive: (moment: string, file: string) =>
      commandApi(refusalOf(moment, file), { method: 'DELETE' }),
    /** Has the ten that were made from a sound heard; its id is null without a judge. */
    hearMore: (moment: string, sounds: AskedMoreHeard['sounds']) =>
      callApi(`${at}/sounds/${moment}/hearings`, begunHearing, {
        ...POST,
        ...jsonBody({ sounds }),
      }),
    moreHeard: (moment: string, id: string) =>
      callApi(`${at}/sounds/${moment}/hearings/${encodeURIComponent(id)}`, moreHeard),
    words: (moment: string, from: SoundIdea, asked: string) =>
      callApi(`${at}/${WORDS_AT[subject]}/${moment}/words`, changedWords, {
        ...POST,
        ...jsonBody({ from, wish: asked }),
      }),
  } as const
}

export type CastingCalls = ReturnType<typeof castingCalls>
