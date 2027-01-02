import { Ban, Check, ChevronDown, Pause, Play, Plus } from 'lucide-react'
import { type RefObject, useEffect, useMemo, useRef } from 'react'
import type { Song } from '../../../../shared/audition/auditionApi'
import { REFUSED_FOR } from '../../../../shared/casting/steering'
import { CastingWords } from '../casting/castingWords'
import { FitMark, fitWordsOf } from '../casting/FitMark'
import { titleOf } from '../casting/TenRow'
import { handsFree } from '../handsFree'
import { HAND_PLACES, Keys } from '../keys'
import { glide } from '../stillness'
import { Maker } from './Maker'
import { type MusicDesk, SONG_GROUPS, type SongGroup } from './musicDesk'
import { MusicWords } from './musicWords'
import { SongWays } from './songWays'
import type { SongFace } from './useSongFace'

/** The songs of a place: each a row that is heard with a press, and from any second with a press on its shape. */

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
          style={{
            left: `${(loudest / seconds) * 100}%`,
            width: `${(SongWays.LOUDEST / seconds) * 100}%`,
          }}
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

type KeepProps = {
  readonly song: Song
  /** The songs that are kept, in the order they play. */
  readonly pool: readonly string[]
  readonly onPress: () => void
}

const Keep = ({ song, pool, onPress }: KeepProps) => {
  const turn = pool.indexOf(song.file) + 1
  const isIn = turn > 0
  const order = isIn && pool.length > 1 ? ` ${MusicWords.turnOf(turn)}` : ''
  return (
    <button
      type="button"
      className="song-in"
      aria-pressed={isIn}
      aria-label={isIn ? `Kept${order}: ${song.title}` : `Keep ${song.title}`}
      {...handsFree}
      onClick={onPress}
    >
      {isIn ? <Check aria-hidden /> : <Plus aria-hidden />}
      <span>
        {isIn ? 'Kept' : 'Keep'}
        {order === '' ? null : <small>{order}</small>}
      </span>
    </button>
  )
}

type RowProps = {
  readonly face: SongFace
  readonly song: Song
  /** Its place among the rows that are seen, which is its key. */
  readonly index: number
  readonly loops: boolean
}

/** Keeps the row of the song in hand in sight as a person steps through them; one under a pointer stays where it is. */
const useInSight = (row: RefObject<HTMLElement | null>, isInHand: boolean) => {
  useEffect(() => {
    if (isInHand && row.current?.matches(':hover') === false)
      row.current.scrollIntoView?.({ block: 'nearest', behavior: glide() })
  }, [row, isInHand])
}

const KEYS = 2 * HAND_PLACES.row

const SongRow = ({ face, song, index, loops }: RowProps) => {
  const { desk, state, mayChoose } = face
  const row = useRef<HTMLLIElement>(null)
  const slider = useRef<HTMLInputElement>(null)
  const time = useRef<HTMLSpanElement>(null)
  useSecond({ desk, song }, row, slider, time)
  const isInHand = state.hand === song.file
  useInSight(row, isInHand)
  const { pool } = desk.choiceAt(state.place)
  const isPlayed = state.playing?.file === song.file
  const fit = face.heardOf(song.file)?.fit ?? null
  const refusal = face.casting.refusalOf(state.place, song.file)
  const key = index < KEYS ? Keys.labelOf(index) : null
  return (
    <li
      ref={row}
      className="song"
      data-hand={isInHand || undefined}
      data-refused={refusal !== null || undefined}
    >
      <button
        type="button"
        className="line-play"
        aria-label={isPlayed ? `Hold ${song.title}` : `Play ${song.title}`}
        {...handsFree}
        onClick={() => desk.press(song.file)}
      >
        {isPlayed ? <Pause aria-hidden /> : <Play aria-hidden />}
        {key === null ? null : <kbd aria-hidden>{key}</kbd>}
      </button>
      <div className="song-name">
        <h3 title={song.title}>{song.title}</h3>
        <p>
          {fit === null ? null : (
            <>
              <FitMark fit={fit} />
              <span className="visually-hidden">{fitWordsOf('music')[fit]}. </span>
            </>
          )}
          {refusal === null ? (
            song.about === null ? null : (
              <span className="song-about">{song.about}</span>
            )
          ) : (
            // What was said of it keeps its room, so that no row moves.
            <span className="song-about" data-over>
              <i aria-hidden>{song.about}</i>
              <span>Turned down{refusal.why === null ? '' : `: ${REFUSED_FOR[refusal.why]}`}</span>
            </span>
          )}
          <Maker model={song.model} />
        </p>
      </div>
      <Wave
        song={song}
        loops={loops}
        slider={slider}
        onGoTo={(second) => desk.goTo(song.file, second)}
      />
      <span className="song-time" ref={time} aria-hidden />
      {mayChoose ? (
        <button
          type="button"
          className="song-not"
          aria-pressed={refusal !== null}
          aria-label={`Not ${song.title}`}
          title="Not this one"
          {...handsFree}
          onClick={() => face.not(song.file)}
        >
          <Ban aria-hidden />
        </button>
      ) : null}
      {mayChoose ? <Keep song={song} pool={pool} onPress={() => face.keep(song.file)} /> : null}
    </li>
  )
}

type GroupProps = Omit<RowProps, 'song' | 'index'> & {
  readonly group: SongGroup
  /** How many rows are seen above it. */
  readonly from: number
}

/** What a group is called; the newest shortlist stands first and needs no name. */
const nameOf = (face: SongFace, { id }: SongGroup): { title: string; note?: string } | null => {
  if (id === SONG_GROUPS.back) return { title: 'Brought back' }
  const before = face.earlier.find((one) => one.id === id)
  return before === undefined ? null : titleOf(before)
}

const foldWords = ({ id, songs }: SongGroup, isJudged: boolean): string => {
  if (id === SONG_GROUPS.before) return `${CastingWords.count(songs.length, 'song')} from before`
  return `${songs.length} more${isJudged ? ', which fit less' : ''}`
}

const Group = ({ face, group, from, loops }: GroupProps) => {
  const { id, songs, isFolding, isShown } = group
  const name = nameOf(face, group)
  const folded = foldWords(group, face.first !== null)
  return (
    <section className="song-group" aria-label={name?.title ?? (isFolding ? folded : 'Songs')}>
      {name === null ? null : (
        <h3 className="song-head">
          {name.title} {name.note === undefined ? null : <small>{name.note}</small>}
        </h3>
      )}
      {isFolding ? (
        <button
          type="button"
          className="cast-link face-fold"
          aria-expanded={isShown}
          {...handsFree}
          onClick={() => face.desk.fold(id)}
        >
          <ChevronDown aria-hidden /> {folded}
        </button>
      ) : null}
      {isShown ? (
        <ol className="lines">
          {songs.map((song, index) => (
            <SongRow key={song.file} face={face} song={song} index={from + index} loops={loops} />
          ))}
        </ol>
      ) : null}
    </section>
  )
}

export const SongRows = ({ face, loops }: Pick<RowProps, 'face' | 'loops'>) => {
  let from = 0
  return face.groups.map((group) => {
    const above = from
    if (group.isShown) from += group.songs.length
    return <Group key={group.id} face={face} group={group} from={above} loops={loops} />
  })
}
