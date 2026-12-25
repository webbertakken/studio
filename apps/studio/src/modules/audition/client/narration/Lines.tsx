import { Play, Plus, RotateCcw, Square } from 'lucide-react'
import { type KeyboardEvent, useRef } from 'react'
import { flushSync } from 'react-dom'
import type { Moment } from '../../../../shared/audition/cueSheet'
import { Script, type StandingLine } from '../../../../shared/audition/scriptChoice'
import type { Known } from '../ears'
import { handsFree } from '../handsFree'
import { LineWords } from './lineWords'
import type { ScriptDesk } from './scriptDesk'
import { SayAgain, Voices } from './Voices'

/** The lines of a moment: each a row that is heard with a press and written in where it stands. */

type Shared = {
  readonly desk: ScriptDesk
  /** The languages of the game; the first is the one they are written in, and heard in here. */
  readonly languages: readonly string[]
  readonly mayChoose: boolean
}

/** A line is one line: `Enter` and `Escape` are done with it, and keep what was written. */
const leaveField = (event: KeyboardEvent<HTMLTextAreaElement>) => {
  if (event.key !== 'Enter' && event.key !== 'Escape') return
  event.preventDefault()
  event.currentTarget.blur()
}

type RoomProps = {
  readonly seconds: number
  readonly room: number | undefined
  readonly isGuess: boolean
}

/** The room of a line without one, so that its length has something to stand against. */
const ROOM_SECONDS = 8

const Room = ({ seconds, room, isGuess }: RoomProps) => {
  const isOver = room !== undefined && seconds > room
  const whole = Math.max(room ?? ROOM_SECONDS, seconds)
  return (
    <span className="line-room" data-over={isOver || undefined}>
      <span className="line-meter" aria-hidden>
        <i style={{ width: `${(seconds / whole) * 100}%` }} />
        {isOver ? <u style={{ left: `${(room / whole) * 100}%` }} /> : null}
      </span>
      <span>{LineWords.lasts(seconds, room, isGuess)}</span>
    </span>
  )
}

type ToolsProps = Pick<Shared, 'desk'> & {
  readonly moment: Moment
  readonly line: StandingLine
  /** The language the lines are written and said in. */
  readonly language: string
}

type FieldProps = Shared & {
  readonly line: StandingLine
  readonly language: string
  readonly label: string
  /** What stands in the field while it has no words. */
  readonly empty: string
}

const Field = ({ desk, mayChoose, line, language, label, empty }: FieldProps) => (
  <textarea
    aria-label={label}
    placeholder={empty}
    lang={language}
    rows={1}
    maxLength={1200}
    readOnly={!mayChoose}
    value={desk.wordsOf(line, language)}
    onFocus={() => desk.pickUp(line.id)}
    onChange={(event) => desk.write(line.id, language, event.target.value.replaceAll('\n', ' '))}
    onBlur={desk.done}
    onKeyDown={leaveField}
  />
)

/** What can be done with the line in hand besides writing it. */
const Tools = ({ desk, line, moment, language }: ToolsProps) => (
  <div className="line-tools">
    <SayAgain desk={desk} line={line} moment={moment} language={language} />
    {line.written.length > 0 && !line.isAdded ? (
      <button type="button" {...handsFree} onClick={() => desk.restore(line.id)}>
        <RotateCcw aria-hidden />
        Back to the game’s words
      </button>
    ) : null}
    {line.isAdded ? (
      <button type="button" {...handsFree} onClick={() => desk.restore(line.id)}>
        Take this line away
      </button>
    ) : (
      <button
        type="button"
        aria-pressed={line.isOut}
        {...handsFree}
        onClick={() => desk.leaveOut(line.id, !line.isOut)}
      >
        {line.isOut ? 'Say this again in the game' : 'Never say this'}
      </button>
    )}
  </div>
)

type LineProps = Shared & {
  readonly moment: Moment
  readonly line: StandingLine
  readonly index: number
  readonly knownOf: (file: string) => Known | null
  readonly pace: number
  readonly room: number | undefined
}

/** The line in a language it is read in; one that was not written along with the first still tells the old line. */
const OtherLanguage = ({
  first,
  language,
  ...props
}: LineProps & { readonly first: string; readonly language: string }) => {
  const { line, index } = props
  const isOld = line.written.includes(first) && !line.written.includes(language)
  const name = LineWords.languageOf(language)
  return (
    <div className="line-other" data-old={isOld || undefined}>
      <span aria-hidden>
        {name}
        {isOld && line.words[language] !== undefined ? <em>still the old line</em> : null}
      </span>
      <Field
        {...props}
        language={language}
        label={`Line ${index + 1}, in ${name}`}
        empty="Not written yet"
      />
    </div>
  )
}

const Line = (props: LineProps) => {
  const { desk, languages, mayChoose, moment, line, index, knownOf, pace, room } = props
  const [first = 'en', ...others] = languages
  const { hand, saying } = desk.get()
  const isOpen = hand === line.id
  const isSaid = saying?.line === line.id
  const words = desk.wordsOf(line, first)
  const isKept = words.trim() === (line.words[first] ?? '')
  const voice = isKept ? Script.voiceOf(line, first) : null
  const known = voice === null ? null : knownOf(voice.file)
  const state = LineWords.stateOf(line, first)
  return (
    <li className="line" data-open={isOpen || undefined} data-out={line.isOut || undefined}>
      <button
        type="button"
        className="line-play"
        aria-label={isSaid ? 'Stop' : `Say line ${index + 1}`}
        {...handsFree}
        onClick={() => desk.press(line.id)}
      >
        {isSaid ? <Square aria-hidden /> : <Play aria-hidden />}
        <kbd aria-hidden>{index + 1}</kbd>
      </button>
      <div className="line-words">
        <Field
          {...props}
          language={first}
          label={`Line ${index + 1}, in ${LineWords.languageOf(first)}`}
          empty="What is said"
        />
      </div>
      <div className="line-side">
        {words === '' ? null : (
          <Room
            seconds={known === null ? words.length / pace : known.seconds}
            room={room}
            isGuess={known === null}
          />
        )}
        {state === null ? null : (
          <span className="line-state" data-kind={state.kind}>
            {state.says}
          </span>
        )}
      </div>
      {isOpen ? (
        <div className="line-rest">
          {others.map((language) => (
            <OtherLanguage key={language} {...props} first={first} language={language} />
          ))}
          {line.alsoTheirs.includes(first) ? (
            <p className="line-theirs">
              The game says now: <q>{line.today[first]}</q>
            </p>
          ) : null}
          <Voices {...props} language={first} />
          {mayChoose ? <Tools desk={desk} line={line} moment={moment} language={first} /> : null}
        </div>
      ) : null}
    </li>
  )
}

type Props = Shared & {
  readonly moment: Moment
  /** What is known of a recording, by its file as the choice or the sheet names it. */
  readonly knownOf: (file: string) => Known | null
}

export const Lines = ({ desk, languages, mayChoose, moment, knownOf }: Props) => {
  const list = useRef<HTMLOListElement>(null)
  const lines = desk.linesAt()
  const [first = 'en'] = languages
  const pace = LineWords.paceOf(
    lines.flatMap((line) => {
      const known = knownOf(line.now[first] ?? '')
      return known === null ? [] : [{ words: line.today[first] ?? '', seconds: known.seconds }]
    }),
  )
  /** A line that was just begun is there to be written in. */
  const begin = () => {
    flushSync(desk.add)
    list.current?.querySelector<HTMLElement>('.line:last-child textarea')?.focus()
  }
  return (
    <div className="script">
      <ol className="lines" ref={list}>
        {lines.map((line, index) => (
          <Line
            key={line.id}
            desk={desk}
            languages={languages}
            mayChoose={mayChoose}
            moment={moment}
            line={line}
            index={index}
            knownOf={knownOf}
            pace={pace}
            room={moment.narration?.room}
          />
        ))}
      </ol>
      {mayChoose ? (
        <button type="button" className="line-more" {...handsFree} onClick={begin}>
          <Plus aria-hidden />
          Another line for this moment
        </button>
      ) : null}
    </div>
  )
}
