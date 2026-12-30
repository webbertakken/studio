import { useEffect, useRef } from 'react'
import { AnotherTry } from '../../../shared/audition/anotherTry'
import { OtherWords } from '../../../shared/audition/otherWords'
import { TEN } from '../../../shared/audition/otherWords'
import type { SoundRow, Way } from '../../../shared/audition/soundChoice'
import { SoundNames } from '../../../shared/audition/soundNames'
import type { RowHearings } from './casting/moreHearings'
import type { Known } from './ears'
import { handsFree } from './handsFree'
import { MomentWords } from './momentWords'
import { Pad } from './Pad'
import { NO_SHAPE, Pads, type PadsProps } from './Pads'
import { type MakingRow, secondsUntil, type SoundMaker } from './soundMaker'
import { SoundRows } from './soundRows'
import type { SoundsDesk, StandingSound } from './soundsDesk'
import { glide } from './stillness'
import { useComesNear } from './useComesNear'

/**
 * Three ways to more like the sound in hand, and the rows of ten that came of them: the latest first, each behind the
 * sound it was made from, so that a person goes on from any sound to the next until it is the one.
 */

const WAYS: Readonly<Record<Way, { readonly name: string; readonly takes: string }>> = {
  bend: { name: 'Bent a little', takes: 'at once' },
  again: { name: 'Same words, another try', takes: 'about 1 min' },
  words: { name: 'Other words', takes: 'about 1 min' },
}
const IN_ORDER = ['bend', 'again', 'words'] as const

type Props = Pick<PadsProps, 'desk' | 'known' | 'onKeep' | 'saidOf'> & {
  /** What a judge said of the rows. */
  readonly hearings: RowHearings
  /** Whether the row under the ten is played by the second row of the keyboard. */
  readonly hasKeys: boolean
  readonly maker: SoundMaker
  /** Fetches sounds, so that their shapes are drawn and a press plays them at once. */
  readonly learn: (files: readonly string[]) => void
}

const percentOf = (far: number): string => `${Math.round(far * 100)} %`

/** How far a way goes, as its slider says it. */
const farWords = (way: Way, far: number): string => {
  if (way === 'again') return AnotherTry.placeOf(far).name
  return way === 'words' ? `${percentOf(far)}: ${OtherWords.distanceOf(far).name}` : percentOf(far)
}

type FarProps = {
  readonly way: Way
  readonly far: number
  readonly isShut: boolean
  readonly onFar: (far: number) => void
}

/** How far from the sound the ten will lie; the same words have three places, each with its name. */
const HowFar = ({ way, far, isShut, onFar }: FarProps) => {
  const isNamed = way === 'again'
  return (
    <label className="dial" data-named={isNamed || undefined}>
      {isNamed ? null : <span>A little</span>}
      <input
        type="range"
        min={0}
        max={100}
        step={isNamed ? AnotherTry.STEP * 100 : 1}
        value={Math.round(far * 100)}
        disabled={isShut}
        aria-label="How far from it"
        aria-valuetext={farWords(way, far)}
        title={way === 'words' ? OtherWords.distanceOf(far).name : undefined}
        onChange={(event) => onFar(Number(event.target.value) / 100)}
      />
      {isNamed ? null : <span>A lot</span>}
      <output>{isNamed ? farWords(way, far) : percentOf(far)}</output>
    </label>
  )
}

/** Which way he asked for more last, and how far: it holds from one sound to the next. */
export type AskedWay = { readonly way: Way; readonly far: number }
export const FIRST_WAY: AskedWay = { way: 'bend', far: 0.2 }

type AskingProps = Pick<Props, 'desk' | 'maker'> & {
  readonly asked: AskedWay
  readonly onAsked: (asked: AskedWay) => void
  /** Ten were asked for. */
  readonly onTen?: (() => void) | undefined
}

export const Asking = ({ desk, maker, asked: last, onAsked, onTen }: AskingProps) => {
  const { way, far: asked } = last
  const { moment } = desk.get()
  const { asking } = maker.get()
  const source = desk.source()
  const isShut = source === null
  const far = way === 'again' ? AnotherTry.placeOf(asked).far : asked

  const tenMore = () => {
    onTen?.()
    if (way === 'bend') {
      desk.bendTen(far)
      return
    }
    const row = desk.begin(way, far)
    if (source === null || row === null) return
    const { name, prompt } = source
    void maker.ten({ moment, row, from: { name, prompt }, names: [...desk.takeNames().values()] })
  }

  return (
    <div className="more" data-shut={isShut || undefined}>
      <div className="more-tools">
        <fieldset className="more-three" aria-label="Which way">
          {IN_ORDER.map((one) => (
            <button
              key={one}
              type="button"
              aria-pressed={way === one}
              disabled={isShut}
              {...handsFree}
              onClick={() => onAsked({ ...last, way: one })}
            >
              {WAYS[one].name}
            </button>
          ))}
        </fieldset>
        <HowFar way={way} far={far} isShut={isShut} onFar={(to) => onAsked({ ...last, far: to })} />
        <button
          type="button"
          className="more-go"
          disabled={isShut || asking !== null}
          {...handsFree}
          onClick={tenMore}
        >
          Ten more<small>{asking === null ? WAYS[way].takes : 'asked'}</small>
        </button>
      </div>
    </div>
  )
}

type Row = SoundRow & {
  readonly sounds: readonly StandingSound[]
  readonly making: MakingRow | null
}

/** The rows of the moment that is open, the latest first: those that stand, each with what is still to come. */
const rowsAt = (desk: SoundsDesk, maker: SoundMaker): readonly Row[] => {
  const { moment } = desk.get()
  const { more } = desk.choiceAt(moment)
  const making = maker.get().rows.filter((one) => one.moment === moment)
  const sounds = Map.groupBy(desk.more(), (_, index) => more[index]?.row.id)
  return SoundRows.latestFirst<SoundRow>([...more.map((one) => one.row), ...making]).map((row) => ({
    ...row,
    sounds: sounds.get(row.id) ?? [],
    making: making.find((one) => one.id === row.id) ?? null,
  }))
}

const ToCome = ({ wanted, waits }: MakingRow) =>
  wanted.map(({ place }, index) => (
    <span key={place} className="pad-making" data-next={(index === 0 && !waits) || undefined}>
      {waits === null ? (index === 0 ? 'Being made' : `in ${secondsUntil(index)} s`) : null}
    </span>
  ))

/** How a row was asked for: the way and how far, or for the same words what one gets. */
const askedOf = ({ way, far }: SoundRow): string => {
  if (far === undefined) return WAYS[way].name
  return way === 'again' ? farWords(way, far) : `${WAYS[way].name}, ${farWords(way, far)}`
}

/** How the sound a row was made from was bent itself; null for one as it was made. */
const bentOf = ({ source }: SoundRow): string | null => {
  const bent = [
    source && source.semitones !== 0 ? `pitch ${MomentWords.pitch(source.semitones)}` : null,
    source && source.stretch !== 1 ? `length ${MomentWords.length(source.stretch)}` : null,
  ].filter((words) => words !== null)
  return bent.length === 0 ? null : `From ${bent.join(', ')}`
}

type SourceProps = Pick<PadsProps, 'desk' | 'onKeep'> & {
  readonly sound: StandingSound
  readonly known: Known | null | undefined
}

/** The sound a row was made from, before its ten: a press plays it, to hear what became of it. */
const Source = ({ desk, onKeep, sound, known }: SourceProps) => {
  const { hand, sounding } = desk.get()
  return (
    <div className="more-source">
      <Pad
        desk={desk}
        onKeep={onKeep}
        sound={sound}
        name={sound.name}
        label={null}
        shape={known?.shape ?? NO_SHAPE}
        isHeard
        isIn={desk.isIn({ take: sound.file, semitones: sound.semitones, stretch: sound.stretch })}
        isInHand={hand?.id === sound.id}
        mayChoose
        sounding={sounding?.id === sound.id ? sounding : null}
      />
    </div>
  )
}

type RowProps = Props & {
  readonly row: Row
  /** What the takes of the moment are called, by their files. */
  readonly takeNames: ReadonlyMap<string, string>
}

const MoreRow = (props: RowProps) => {
  const { row, desk, known, onKeep, saidOf, maker, learn, takeNames, hasKeys } = props
  const hearing = props.hearings[row.id]
  const [place, isNear] = useComesNear<HTMLDivElement>()
  const source = desk.sourceOf(row)
  const files = [...new Set([...(source ? [source] : []), ...row.sounds].map((one) => one.file))]
  const wanted = files.join(' ')
  useEffect(() => {
    if (isNear && wanted !== '') learn(wanted.split(' '))
  }, [isNear, wanted, learn])
  const bent = bentOf(row)
  return (
    <div className="more-row" ref={place}>
      <div className="more-from" data-kept={source !== null || undefined}>
        {source === null ? null : (
          <Source desk={desk} onKeep={onKeep} sound={source} known={known.get(source.file)} />
        )}
        <div className="side-word">
          {source === null ? <b>{row.from}</b> : null}
          <span className="more-asked">{askedOf(row)}</span>
          {bent === null ? null : <span>{bent}</span>}
          {hearing === null ? <span className="more-waits">A judge listens to them.</span> : null}
          {hearing?.state === 'failed' ? <span>No judge could hear them.</span> : null}
          {row.making?.waits ? <span className="more-waits">{row.making.waits}</span> : null}
          <button
            type="button"
            className="more-clear"
            aria-label={`Clear the row of ${row.from}, ${WAYS[row.way].name.toLowerCase()}`}
            {...handsFree}
            onClick={() => {
              void maker.stop(row.id)
              if (row.sounds.length > 0) desk.clearRow(row.id)
            }}
          >
            Clear
          </button>
        </div>
      </div>
      <div className="thirty thirty-one">
        <Pads
          desk={desk}
          sounds={row.sounds}
          known={known}
          mayChoose
          onKeep={onKeep}
          {...(saidOf === undefined ? {} : { saidOf })}
          keysFrom={hasKeys ? TEN : null}
          nameOf={({ name, file }) => SoundNames.short(row.way, name, takeNames.get(file) ?? '')}
        />
        {row.making === null ? null : <ToCome {...row.making} />}
      </div>
    </div>
  )
}

/** Brings a row that has just come into view: it stands first, and the person may be further down. */
const useLatestInView = (moment: string, latest: string | undefined, count: number) => {
  const rows = useRef<HTMLDivElement>(null)
  const seen = useRef({ moment, latest, count })
  useEffect(() => {
    const before = seen.current
    seen.current = { moment, latest, count }
    if (before.moment === moment && before.latest !== latest && count > before.count)
      rows.current?.firstElementChild?.scrollIntoView({ block: 'nearest', behavior: glide() })
  }, [moment, latest, count])
  return rows
}

/** The rows of ten that were made here, the latest first. */
export const MoreSounds = ({ hasKeys, ...props }: Props) => {
  const { desk, maker } = props
  const rows = rowsAt(desk, maker)
  const takeNames = desk.takeNames()
  const list = useLatestInView(desk.get().moment, rows[0]?.id, rows.length)
  return (
    <div className="more-rows" ref={list}>
      {rows.map((row, index) => (
        <MoreRow
          key={row.id}
          row={row}
          {...props}
          takeNames={takeNames}
          hasKeys={hasKeys && index === 0}
        />
      ))}
    </div>
  )
}
