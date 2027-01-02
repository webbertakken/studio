import { Check, Play } from 'lucide-react'
import type { Recording } from '../../../../shared/audition/auditionApi'
import type { Moment } from '../../../../shared/audition/cueSheet'
import { Script, type StandingLine } from '../../../../shared/audition/scriptChoice'
import type { Known } from '../ears'
import { handsFree } from '../handsFree'
import { Outline } from '../Outline'
import { LineWords } from './lineWords'
import type { ScriptDesk } from './scriptDesk'

/** How the line in hand was said: what was said again, the latest first, and today's recording under it. */

type Said = {
  readonly file: string
  readonly label: string
  readonly words: string
  readonly isIn: boolean
  /** The recording to take; null for the game's own words and today's. */
  readonly recording: Recording | null
}

type Props = {
  readonly desk: ScriptDesk
  readonly line: StandingLine
  readonly language: string
  readonly mayChoose: boolean
  readonly knownOf: (file: string) => Known | null
}

const saidOf = ({ desk, line, language }: Props): readonly Said[] => {
  const made = desk.voices.recordingsOf(line).toReversed()
  if (made.length === 0) return []
  const voice = Script.voiceOf(line, language)
  const again = made.map((recording, place) => ({
    file: recording.file,
    label: place === 0 ? 'New' : 'Earlier',
    words: recording.words,
    isIn: voice?.file === recording.file,
    recording,
  }))
  const today = line.now[language]
  const old = {
    file: today ?? '',
    label: 'Old',
    words: line.today[language] ?? '',
    isIn: voice?.isToday ?? false,
    recording: null,
  }
  return today === undefined ? again : [...again, old]
}

export const Voices = (props: Props) => {
  const { desk, line, mayChoose, knownOf } = props
  const said = saidOf(props)
  if (said.length === 0) return null
  return (
    <ul className="line-voices" aria-label="How it was said">
      {said.map(({ file, label, words, isIn, recording }) => (
        <li key={recording?.id ?? 'today'} data-in={isIn || undefined}>
          <button
            type="button"
            className="voice-hear"
            aria-label={`Hear ${label.toLowerCase()}: ${words}`}
            {...handsFree}
            onClick={() => desk.hear(line.id, recording)}
          >
            <Play aria-hidden />
            <b>{label}</b>
            <Outline shape={knownOf(file)?.shape ?? []} />
            <span>{words}</span>
          </button>
          {isIn ? (
            <span className="voice-in">
              <Check aria-label="The line is said like this" />
            </span>
          ) : null}
          {!isIn && mayChoose ? (
            <button
              type="button"
              className="voice-take"
              aria-label={`Take this: ${label.toLowerCase()}, ${words}`}
              {...handsFree}
              onClick={({ currentTarget }) => {
                // The button is gone once its recording is in; a keyboard goes on from the recording itself.
                currentTarget.parentElement?.querySelector('button')?.focus()
                desk.take(line.id, recording)
              }}
            >
              Take this
            </button>
          ) : null}
        </li>
      ))}
    </ul>
  )
}

type SayProps = Pick<Props, 'desk' | 'line' | 'language'> & { readonly moment: Moment }

/** Has the line said in the game's voice; what it takes stands on the button before it is pressed. */
export const SayAgain = ({ desk, line, language, moment }: SayProps) => {
  const { voice, beingSaid } = desk.get()
  const words = desk.wordsOf(line, language).trim()
  if (voice?.standing !== 'ready' || line.isOut || words === '' || !desk.voices.canSay(moment))
    return null
  const cost = desk.voices.costOf(moment, words)
  const why = desk.voices.whyNot(cost)
  const isBeingSaid = beingSaid.has(line.id)
  const isShut = why !== null || isBeingSaid
  const isNew = line.now[language] === undefined && desk.voices.recordingsOf(line).length === 0
  return (
    <button
      type="button"
      className="line-say"
      aria-disabled={isShut}
      {...handsFree}
      onClick={() => {
        if (!isShut) void desk.sayAgain(line.id)
      }}
    >
      <span>{isBeingSaid ? 'Being said' : isNew ? 'Say it' : 'Say it again'}</span>{' '}
      <small>{why ?? LineWords.characters(cost)}</small>
    </button>
  )
}
