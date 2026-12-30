import { ArrowRight, AudioLines, Check, FastForward, Pause, Play, Plus, Repeat } from 'lucide-react'
import { type RefObject, useEffect, useMemo, useRef } from 'react'
import type { Song } from '../../../../shared/audition/auditionApi'
import type { Moment } from '../../../../shared/audition/cueSheet'
import { handsFree } from '../handsFree'
import { Keys } from '../keys'
import { Maker } from './Maker'
import type { Before, MusicDesk } from './musicDesk'
import { MusicWords } from './musicWords'
import { SongWays } from './songWays'

/** The songs of a place: each a row that is heard with a press, and from any second with a press on its shape. */

type Shared = { readonly desk: MusicDesk; readonly mayChoose: boolean }

/** Moves the line through the shape of a song, its slider and its clock, without drawing the page anew. */
const useSecond = (
  { desk, song }: { readonly desk: MusicDesk; readonly song: Song },
  row: RefObject<HTMLElement | null>,
  slider: RefObject<HTMLInputElement | null>,
  time: RefObject<HTMLElement | null>,
) => {
  const { file, seconds } = song
  const isHeard = desk.get().heard === file
  const stands = isHeard ? null : desk.secondOf(file)
  useEffect(() => {
    let frame = 0
    const move = () => {
      const second = stands ?? desk.secondOf(file)
      row.current?.style.setProperty('--at', `${(second / seconds) * 100}%`)
      if (slider.current !== null) {
        slider.current.value = String(second)
        slider.current.setAttribute(
          'aria-valuetext',
          `${MusicWords.clock(second)} of ${MusicWords.clock(seconds)}`,
        )
      }
      if (time.current !== null)
        time.current.textContent = MusicWords.clock(second > 0 ? second : seconds)
      if (stands === null) frame = requestAnimationFrame(move)
    }
    move()
    return () => cancelAnimationFrame(frame)
  }, [desk, file, seconds, stands, row, slider, time])
}

const HIGH = 40
const FULL = 36
const LEAST = 1.4
/** How loud a song is from its beginning to its end, as bars about a middle line. */
const barsOf = (shape: readonly number[]): string =>
  shape
    .map((loud, index) => {
      const high = Math.max(LEAST, (loud / 100) * FULL)
      return `M${index + 0.16} ${(HIGH - high) / 2}h.68v${high}h-.68z`
    })
    .join('')

type WaveProps = {
  readonly song: Song
  readonly loops: boolean
  readonly slider: RefObject<HTMLInputElement | null>
  readonly onGoTo: (second: number) => void
}

const Wave = ({ song, loops, slider, onGoTo }: WaveProps) => {
  const { shape, title, seconds } = song
  const bars = useMemo(() => barsOf(shape), [shape])
  const loudest = useMemo(() => SongWays.loudestOf(song), [song])
  return (
    <div className="wave" data-loops={loops || undefined}>
      <svg viewBox={`0 0 ${shape.length} ${HIGH}`} preserveAspectRatio="none" aria-hidden>
        <path d={bars} />
        <path className="wave-past" d={bars} />
      </svg>
      {loudest === null ? null : (
        <span
          className="wave-loudest"
          style={{ left: `${(loudest / seconds) * 100}%` }}
          aria-hidden
        />
      )}
      <input
        ref={slider}
        type="range"
        min={0}
        max={seconds}
        step={1}
        defaultValue={0}
        aria-label={`${title}, from any second`}
        onChange={(event) => onGoTo(Number(event.target.value))}
      />
    </div>
  )
}

type ToolsProps = Pick<Shared, 'desk'> & {
  readonly song: Song
  readonly loops: boolean
  readonly befores: readonly Before[]
}

/** The short ways to hear a song of minutes, and what it was asked for with. */
const Tools = ({ desk, song, loops, befores }: ToolsProps) => {
  const { playing } = desk.get()
  const isHeard = (way: string) => playing?.file === song.file && playing.way === way
  return (
    <div className="line-tools">
      {SongWays.loudestOf(song) === null ? null : (
        <button
          type="button"
          aria-pressed={isHeard('loudest')}
          {...handsFree}
          onClick={() => desk.hearSo(song.file, 'loudest')}
        >
          <AudioLines aria-hidden />
          Loudest part <kbd aria-hidden>L</kbd>
        </button>
      )}
      <button
        type="button"
        aria-pressed={isHeard('short')}
        {...handsFree}
        onClick={() => desk.hearSo(song.file, 'short')}
      >
        <FastForward aria-hidden />
        All of it in 30 seconds <kbd aria-hidden>K</kbd>
      </button>
      {loops ? (
        <button
          type="button"
          aria-pressed={isHeard('seam')}
          {...handsFree}
          onClick={() => desk.hearSo(song.file, 'seam')}
        >
          <Repeat aria-hidden />
          Where the loop closes
        </button>
      ) : null}
      {befores.map((before) =>
        before.song === null ? null : (
          <button
            key={before.place.id}
            type="button"
            aria-pressed={isHeard('coming')}
            {...handsFree}
            onClick={() => desk.hearSo(song.file, 'coming', before)}
          >
            <ArrowRight aria-hidden />
            Coming from {MusicWords.inASentence(before.place.name)}
          </button>
        ),
      )}
      <details className="song-words">
        <summary>What was asked for</summary>
        <p>{song.prompt}</p>
      </details>
    </div>
  )
}

type RowProps = Shared & {
  readonly song: Song
  readonly index: number
  readonly loops: boolean
  readonly befores: readonly Before[]
}

const SongRow = ({ desk, mayChoose, song, index, loops, befores }: RowProps) => {
  const row = useRef<HTMLLIElement>(null)
  const slider = useRef<HTMLInputElement>(null)
  const time = useRef<HTMLSpanElement>(null)
  useSecond({ desk, song }, row, slider, time)
  const { hand, playing, place } = desk.get()
  const { pool } = desk.choiceAt(place)
  const isPlayed = playing?.file === song.file
  const turn = pool.indexOf(song.file) + 1
  const isIn = turn > 0
  return (
    <li ref={row} className="song" data-open={hand === song.file || undefined}>
      <button
        type="button"
        className="line-play"
        aria-label={isPlayed ? `Hold ${song.title}` : `Play ${song.title}`}
        {...handsFree}
        onClick={() => desk.press(song.file)}
      >
        {isPlayed ? <Pause aria-hidden /> : <Play aria-hidden />}
        <kbd aria-hidden>{Keys.labelOf(index)}</kbd>
      </button>
      <div className="song-name">
        <h3>{song.title}</h3>
        <p>
          {song.about === null ? null : <>{song.about} · </>}
          <Maker model={song.model} />
        </p>
      </div>
      <span className="song-time" ref={time} aria-hidden />
      {mayChoose ? (
        <button
          type="button"
          className="song-in"
          aria-pressed={isIn}
          aria-label={`Put ${song.title} in the game`}
          {...handsFree}
          onClick={() => desk.turn(song.file)}
        >
          {isIn ? <Check aria-hidden /> : <Plus aria-hidden />}
          {isIn ? 'In the game' : 'Put it in'}
          {isIn && pool.length > 1 ? <small>{MusicWords.turnOf(turn)}</small> : null}
        </button>
      ) : null}
      <Wave
        song={song}
        loops={loops}
        slider={slider}
        onGoTo={(second) => desk.goTo(song.file, second)}
      />
      {hand === song.file ? (
        <Tools desk={desk} song={song} loops={loops} befores={befores} />
      ) : null}
    </li>
  )
}

const HOW = { game: 'Under the game', alone: 'The song alone' } as const

/** How a song is heard: under the game, as a player will, or by itself. */
const Under = ({ desk, isInRound }: Pick<Shared, 'desk'> & { readonly isInRound: boolean }) => {
  const { isAlone } = desk.get()
  if (!isInRound)
    return (
      <p className="song-under">
        No round of this place was filmed yet, so its songs are heard alone, as loud as in the game.
      </p>
    )
  return (
    <div className="song-mix">
      <fieldset className="more-three" aria-label="How a song is heard">
        {(['game', 'alone'] as const).map((how) => {
          const isHere = isAlone === (how === 'alone')
          return (
            <button
              key={how}
              type="button"
              aria-pressed={isHere}
              {...handsFree}
              onClick={() => {
                if (!isHere) desk.changeHow()
              }}
            >
              {HOW[how]}
              {isHere ? null : <kbd aria-hidden>C</kbd>}
            </button>
          )
        })}
      </fieldset>
      <p className="song-under">
        {isAlone
          ? 'As loud as in the game, with nothing over it.'
          : 'Below the sounds and the narrator of a real round, as loud as in the game.'}
      </p>
    </div>
  )
}

type Props = Shared & {
  readonly moment: Moment
  /** Whether a filmed round of this place plays over its songs. */
  readonly isInRound: boolean
}

export const Songs = ({ desk, mayChoose, moment, isInRound }: Props) => {
  const songs = desk.songsAt()
  const befores = desk.befores()
  if (songs.length === 0)
    return <p className="song-under">No song has been made for this place yet.</p>
  return (
    <div className="songs">
      <Under desk={desk} isInRound={isInRound} />
      {befores.map((before) => (
        <p key={before.place.id} className="song-from">
          <ArrowRight aria-hidden />
          <span>
            <b>{before.place.name}</b> {MusicWords.changeOf(before)}
          </span>
        </p>
      ))}
      <ol className="lines">
        {songs.map((song, index) => (
          <SongRow
            key={song.file}
            desk={desk}
            mayChoose={mayChoose}
            song={song}
            index={index}
            loops={moment.music?.loop ?? false}
            befores={befores}
          />
        ))}
      </ol>
    </div>
  )
}
