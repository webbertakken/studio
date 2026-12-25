import { useEffect, useState, useSyncExternalStore } from 'react'
import type { ApiResult } from '../../../client/api'
import type { CueSheet } from '../../../shared/audition/cueSheet'
import { Wav } from '../../../shared/audition/ear/wav'
import { Take } from '../../../shared/audition/take'
import { base64Of, Json } from '../../../shared/kernel'
import { telemetry } from '../../../shared/telemetry'
import { INLINE_SOUND } from '../../../shared/types/sound'
import type { AuditionClient, SoundTask } from './auditionClient'
import { fetchBytes } from './pageWorld'
import {
  type Answer,
  createSoundMaker,
  SOUND_MODEL,
  type SoundMaker,
  type SoundStart,
} from './soundMaker'
import type { SoundsDesk } from './soundsDesk'

/** Joins the maker of more sounds to the studio, to this browser and to the desk that its sounds arrive at. */

const answered = <Value, As>(result: ApiResult<Value>, as: (value: Value) => As): Answer<As> =>
  result.ok ? { ok: true, value: as(result.value) } : { ok: false, why: result.error.error }

/** A name no other row of this game has. */
export const newId = (): string => crypto.randomUUID().slice(0, 8)

/** What this browser keeps under a key; one that keeps nothing (a private window) loses it with the page. */
const keptIn = (key: string) => ({
  read: () => {
    try {
      const parsed = Json.parse(localStorage.getItem(key) ?? '[]')
      return parsed.ok ? parsed.value : []
    } catch (error) {
      telemetry.degraded('audition', 'the browser keeps nothing', { error })
      return []
    }
  },
  write: (rows: unknown) => {
    try {
      localStorage.setItem(key, JSON.stringify(rows))
    } catch (error) {
      telemetry.degraded('audition', 'the browser keeps nothing', { error })
    }
  },
})

/**
 * The sound to begin from, as the queue takes it: written into the request, as no machine may open a game's files, and
 * written anew, as a take may be a file that does not say how long it is, which a machine refuses.
 */
const startIn = async (
  start: SoundStart | null,
  urlOf: (file: string) => string,
): Promise<Answer<Pick<SoundTask, 'initAudioUrl' | 'denoise'>>> => {
  if (start === null) return { ok: true, value: {} }
  const wav = await fetchBytes(urlOf(start.file)).catch((error: unknown) => {
    telemetry.degraded('audition', 'a sound to begin from was not loaded', { error })
    return null
  })
  const sound = wav === null ? null : Wav.read(new Uint8Array(wav))
  return sound === null
    ? { ok: false, why: 'The sound to begin from could not be loaded.' }
    : {
        ok: true,
        value: {
          initAudioUrl: `${INLINE_SOUND}${base64Of(Wav.write(sound))}`,
          denoise: start.denoise,
        },
      }
}

type Props = {
  readonly game: string
  readonly sheet: CueSheet
  readonly client: AuditionClient
  readonly desk: SoundsDesk
}

export const useSoundMaker = ({ game, sheet, client, desk }: Props): SoundMaker => {
  const [maker] = useState(() =>
    createSoundMaker({
      ideas: async (moment, from, far) =>
        answered(await client.ideas(game, moment, { from, far }), ({ ideas }) => ideas),
      queue: async ({ prompt, seed, start, ...length }) => {
        const from = await startIn(start, (file) => client.fileUrl(game, file))
        if (!from.ok) return from
        return answered(
          await client.makeSound(SOUND_MODEL, {
            prompt,
            seed,
            loop: length.loop,
            seconds: Take.askedSeconds(length),
            ...from.value,
          }),
          ({ id }) => id,
        )
      },
      look: async (job) => answered(await client.soundJob(job), (one) => one),
      fetch: async (job) => {
        const response = await fetch(client.soundJobUrl(job)).catch(() => null)
        return response?.ok
          ? { ok: true, value: new Uint8Array(await response.arrayBuffer()) }
          : { ok: false, why: 'its file could not be loaded' }
      },
      cancel: client.cancelSound,
      file: async (take, wav) =>
        answered(await client.fileTake(game, take, wav), (one) => one.file),
      wait: (milliseconds) => new Promise((resolve) => setTimeout(resolve, milliseconds)),
      seed: () => Math.floor(Math.random() * 2 ** 31),
      kept: keptIn(`audition.making.${game}`),
      momentOf: (id) => sheet.moments.find((one) => one.id === id),
      arrived: desk.arrive,
      say: desk.say,
    }),
  )
  useEffect(() => {
    maker.open()
    return maker.leave
  }, [maker])
  useSyncExternalStore(maker.listen, maker.get)
  return maker
}
