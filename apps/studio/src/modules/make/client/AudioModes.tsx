// Make's Sound mode (information-architecture.md, Make: Sound): the takes run as rows, newest first, each
// with its words, state and a Play pill; the composer describes the next. Music lives in MusicMode.tsx.
import { Download } from 'lucide-react'
import { type ReactNode, useId, useState } from 'react'
import type { ApiResult } from '../../../client/api'
import { ago } from '../../../client/time'
import { AudioPlayer } from '../../../design/audio/AudioPlayer'
import { Composer, type ComposerRefusal, type RunState, StateWord } from '../../../design/controls'
import type { AudioJobStatus } from '../../../shared/audioJobStatus'
import type { SfxJobRecord } from '../../../shared/sfx/jobs'
import { type AudioApi, soundPathOf } from './audioApi'

/** A sound's length in seconds: 0.5 to 30, 2 unless the maker says otherwise. */
export const SOUND_SECONDS = { min: 0.5, max: 30, default: 2 } as const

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
          {take.path ? <AudioPlayer src={take.path} title={take.prompt} compact /> : null}
          {take.path ? (
            <span className="row-actions">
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
