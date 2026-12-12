// Make's Sound and Music modes (information-architecture.md, Make: Sound, Music): the takes run as
// rows, newest first, each with its words, state and a Play pill; the composer describes the next.
import { Download, Music2 } from 'lucide-react'
import { type ReactNode, useEffect, useId, useState } from 'react'
import type { ApiResult } from '../../../client/api'
import { ago } from '../../../client/time'
import {
  Chip,
  Composer,
  type ComposerRefusal,
  type RunState,
  StateWord,
} from '../../../design/controls'
import type { AudioJobStatus } from '../../../shared/audioJobStatus'
import type { SfxJobRecord } from '../../../shared/sfx/jobs'
import { type AudioApi, type Song, songPathOf, soundPathOf } from './audioApi'
import { SoundPlayer } from './SoundPlayer'

/** A sound's length in seconds: 0.5 to 30, 2 unless the maker says otherwise. */
export const SOUND_SECONDS = { min: 0.5, max: 30, default: 2 } as const
/** How often a running song is asked for news. */
export const SONG_POLL_MS = 5000

const stateOf = (status: AudioJobStatus): RunState =>
  status === 'done' ? 'done' : status === 'failed' ? 'failed' : 'running'

const STATE_WORDS: Readonly<Record<RunState, string>> = {
  done: 'Ready',
  failed: 'Failed',
  running: 'Making',
  waiting: 'Waiting',
}

type Take = {
  readonly id: string
  readonly prompt: string
  readonly status: AudioJobStatus
  readonly error: string | null
  readonly createdAt: string
  readonly path: string | null
  readonly extension: string
}

const Takes = ({
  takes,
  empty,
  label,
  now,
}: {
  takes: ReadonlyArray<Take>
  empty: ReactNode
  label: string
  now: Date
}) =>
  takes.length === 0 ? (
    <div className="stage-art stage-empty">{empty}</div>
  ) : (
    <ol className="takes" aria-label={label}>
      {takes.map((take) => (
        <li key={take.id} className="take">
          <div className="take-words">
            <p className="take-prompt">{take.prompt}</p>
            <p className="quiet type-label">
              <StateWord state={stateOf(take.status)}>
                {STATE_WORDS[stateOf(take.status)]}
              </StateWord>
              {' · '}
              {ago(take.createdAt, now)}
              {take.status === 'failed' && take.error ? ` · ${take.error}` : null}
            </p>
          </div>
          {take.path ? (
            <span className="row-actions">
              <SoundPlayer src={take.path} words={take.prompt} variant="secondary" />
              <a
                className="pill"
                data-variant="quiet"
                href={take.path}
                download={`${take.id}.${take.extension}`}
              >
                <Download className="pill-icon" aria-hidden="true" />
                <span className="visually-hidden">Download {take.prompt}</span>
              </a>
            </span>
          ) : null}
        </li>
      ))}
    </ol>
  )

const refusalOf = (result: ApiResult<unknown>): ComposerRefusal | undefined =>
  result.ok ? undefined : { message: result.error.error }

export const SoundMode = ({
  sounds,
  api,
  onStarted,
  now,
}: {
  sounds: ReadonlyArray<SfxJobRecord>
  api: Pick<AudioApi, 'makeSound'>
  onStarted: () => Promise<void>
  now: Date
}) => {
  const secondsId = useId()
  const [secondsText, setSecondsText] = useState(String(SOUND_SECONDS.default))
  const seconds = Number(secondsText)
  const secondsReadable =
    secondsText.trim() !== '' && seconds >= SOUND_SECONDS.min && seconds <= SOUND_SECONDS.max
  const [refusal, setRefusal] = useState<ComposerRefusal | undefined>()
  const takes = sounds.map((sound) => ({
    ...sound,
    path: soundPathOf(sound),
    extension: sound.assetKey?.split('.').at(-1) ?? 'audio',
  }))
  return (
    <div className="make">
      <section className="stage" aria-labelledby="sound-title">
        <h2 className="visually-hidden" id="sound-title">
          Sounds
        </h2>
        <Takes
          takes={takes}
          label="Sounds"
          now={now}
          empty={
            <>
              <p className="type-title">Make your first sound.</p>
              <p className="quiet">
                Describe it below: a door creaking, a coin landing, rain on a tent.
              </p>
            </>
          }
        />
      </section>
      <div className="make-composer">
        <Composer
          placeholder="Describe a sound"
          action="Make a sound"
          meta={secondsReadable ? `${seconds} s` : ''}
          refusal={refusal}
          onSubmit={async (prompt) => {
            if (!secondsReadable) {
              setRefusal({
                message: `A sound lasts ${SOUND_SECONDS.min} to ${SOUND_SECONDS.max} seconds.`,
              })
              return false
            }
            const result = await api.makeSound(prompt, seconds)
            setRefusal(refusalOf(result))
            if (result.ok) await onStarted()
            return result.ok
          }}
          chips={
            <label className="chip" htmlFor={secondsId}>
              <span>Seconds</span>
              <input
                id={secondsId}
                className="chip-number"
                type="number"
                inputMode="decimal"
                min={SOUND_SECONDS.min}
                max={SOUND_SECONDS.max}
                step={0.5}
                value={secondsText}
                onChange={(event) => setSecondsText(event.target.value)}
              />
            </label>
          }
        />
      </div>
    </div>
  )
}

/** Asks for news of every running song on a beat, and keeps each landed song in the studio once. */
export const useSongNews = (
  songs: ReadonlyArray<Song>,
  api: Pick<AudioApi, 'pollSong' | 'keepSong'>,
  onNews: () => Promise<void>,
): void => {
  const running = songs.filter((song) => song.status === 'pending' || song.status === 'processing')
  const unkept = songs.filter((song) => song.status === 'done' && !song.assetKey)
  const runningIds = running.map((song) => song.id).join(',')
  const unkeptIds = unkept.map((song) => song.id).join(',')
  useEffect(() => {
    if (runningIds === '') return () => {}
    const ask = () => {
      if (document.visibilityState !== 'visible') return
      void Promise.all(runningIds.split(',').map((id) => api.pollSong(id))).then(onNews)
    }
    const timer = setInterval(ask, SONG_POLL_MS)
    return () => clearInterval(timer)
  }, [runningIds, api, onNews])
  useEffect(() => {
    if (unkeptIds === '') return
    void Promise.all(unkeptIds.split(',').map((id) => api.keepSong(id))).then(onNews)
  }, [unkeptIds, api, onNews])
}

export const MusicMode = ({
  songs,
  api,
  onStarted,
  now,
}: {
  songs: ReadonlyArray<Song>
  api: AudioApi
  onStarted: () => Promise<void>
  now: Date
}) => {
  const [instrumental, setInstrumental] = useState(false)
  const [refusal, setRefusal] = useState<ComposerRefusal | undefined>()
  useSongNews(songs, api, onStarted)
  const takes = songs.map((song) => ({
    ...song,
    path: songPathOf(song),
    extension: song.assetKey?.split('.').at(-1) ?? 'mp3',
  }))
  return (
    <div className="make">
      <section className="stage" aria-labelledby="music-title">
        <h2 className="visually-hidden" id="music-title">
          Songs
        </h2>
        <Takes
          takes={takes}
          label="Songs"
          now={now}
          empty={
            <>
              <p className="type-title">Make your first song.</p>
              <p className="quiet">Describe its mood, its instruments and where it plays.</p>
            </>
          }
        />
      </section>
      <div className="make-composer">
        <Composer
          placeholder="Describe a song"
          action="Make a song"
          meta="a few minutes"
          refusal={refusal}
          onSubmit={async (prompt) => {
            const result = await api.makeSong(prompt, instrumental)
            setRefusal(refusalOf(result))
            if (result.ok) await onStarted()
            return result.ok
          }}
          chips={
            <Chip
              icon={Music2}
              aria-pressed={instrumental ? 'true' : 'false'}
              onClick={() => setInstrumental((value) => !value)}
            >
              Instrumental
            </Chip>
          }
        />
      </div>
    </div>
  )
}
