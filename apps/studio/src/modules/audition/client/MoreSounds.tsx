import { useEffect, useRef, useState } from 'react'
import type { ChosenSound } from '../../../shared/audition/auditionApi'
import { OtherWords } from '../../../shared/audition/otherWords'
import type { Way } from '../../../shared/audition/soundChoice'
import { handsFree } from './handsFree'
import { MomentChoice } from './momentChoice'
import { Pads, type PadsProps } from './Pads'
import { type MakingRow, secondsUntil, type SoundMaker } from './soundMaker'
import type { SoundsDesk, StandingSound } from './soundsDesk'
import { glide } from './stillness'

/** Three ways to more like the sound in hand, and the rows of ten that came of them. */

const WAYS: Readonly<Record<Way, { readonly name: string; readonly takes: string }>> = {
  bend: { name: 'Bent a little', takes: 'at once' },
  again: { name: 'Same words, another try', takes: 'about 1 min' },
  words: { name: 'Other words', takes: 'about 1 min' },
}
const IN_ORDER = ['bend', 'again', 'words'] as const

type Props = Pick<PadsProps, 'desk' | 'known'> & { readonly maker: SoundMaker }

const farWords = (way: Way, far: number): string =>
  way === 'words' ? OtherWords.distanceOf(far).name : `${Math.round(far * 100)} %`

const Asking = ({ desk, maker }: Omit<Props, 'known'>) => {
  const [way, setWay] = useState<Way>('bend')
  const [percent, setPercent] = useState(20)
  const { hand, moment } = desk.get()
  const { asking } = maker.get()
  const source = desk.source()
  const isShut = source === null
  // The same words made again have no distance: only another beginning.
  const isDialOff = isShut || way === 'again'
  const far = percent / 100
  const underway = maker.underway(moment)
  const full = MomentChoice.fullOf(desk.choiceAt(moment), underway)

  const tenMore = () => {
    if (source === null) return
    if (way === 'bend') {
      desk.bendTen(far, underway)
      return
    }
    const { name, prompt } = source
    const before = desk
      .choiceAt(moment)
      .more.filter((one) => one.row.way === 'again' && one.row.from === name).length
    void maker.ten({ moment, way, from: { name, prompt }, far, before })
  }

  return (
    <div className="more" data-shut={isShut || undefined}>
      <p className="side-word">
        <b>More like it</b>
        <span>{isShut ? 'play a sound first' : hand?.name}</span>
      </p>
      <div className="more-tools">
        <fieldset className="more-three" aria-label="Which way">
          {IN_ORDER.map((one) => (
            <button
              key={one}
              type="button"
              aria-pressed={way === one}
              disabled={isShut}
              {...handsFree}
              onClick={() => setWay(one)}
            >
              {WAYS[one].name}
            </button>
          ))}
        </fieldset>
        <label className="dial" data-off={way === 'again' || undefined}>
          <span>A little</span>
          <input
            type="range"
            min={0}
            max={100}
            value={percent}
            disabled={isDialOff}
            aria-label="How far from it"
            aria-valuetext={farWords(way, far)}
            title={way === 'words' ? farWords(way, far) : undefined}
            onChange={(event) => setPercent(Number(event.target.value))}
          />
          <span>A lot</span>
        </label>
        <button
          type="button"
          className="more-go"
          disabled={isShut || full !== null || asking !== null}
          title={full ?? undefined}
          {...handsFree}
          onClick={tenMore}
        >
          Ten more<small>{asking === null ? WAYS[way].takes : 'asked'}</small>
        </button>
      </div>
    </div>
  )
}

type Row = {
  readonly id: string
  readonly way: Way
  readonly from: string
  readonly sounds: readonly StandingSound[]
  readonly making: MakingRow | null
}

/** The rows in the order they came: those that stand, each with what is still to come, then those that only began. */
const rowsOf = (
  { more }: ChosenSound,
  standing: readonly StandingSound[],
  making: readonly MakingRow[],
): readonly Row[] => {
  const begun = new Map(
    [...more.map((one) => one.row), ...making].map(({ id, way, from }) => [id, { id, way, from }]),
  )
  return [...begun.values()].map((row) => ({
    ...row,
    sounds: standing.filter((_, index) => more[index]?.row.id === row.id),
    making: making.find((one) => one.id === row.id) ?? null,
  }))
}

/** "Knot on wood, higher" stands under "Knot on wood" as "Higher". */
const shortName =
  (from: string) =>
  ({ name }: StandingSound): string =>
    name.startsWith(`${from}, `)
      ? name.slice(from.length + 2).replace(/^./, (letter) => letter.toUpperCase())
      : name

const ToCome = ({ wanted, waits }: MakingRow) =>
  wanted.map(({ place }, index) => (
    <span key={place} className="pad-making" data-next={(index === 0 && !waits) || undefined}>
      {waits === null ? (index === 0 ? 'Being made' : `in ${secondsUntil(index)} s`) : null}
    </span>
  ))

type RowProps = Props & { readonly row: Row }

const MoreRow = ({ row, desk, known, maker }: RowProps) => (
  <div className="more-row">
    <p className="side-word">
      <b>{row.from}</b>
      <span>
        {WAYS[row.way].name.toLowerCase()}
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
      </span>
      {row.making?.waits ? <span className="more-waits">{row.making.waits}</span> : null}
    </p>
    <div className="thirty thirty-one">
      <Pads
        desk={desk}
        sounds={row.sounds}
        known={known}
        mayChoose
        labels={false}
        nameOf={shortName(row.from)}
      />
      {row.making === null ? null : <ToCome {...row.making} />}
    </div>
  </div>
)

const rowsAt = (desk: SoundsDesk, maker: SoundMaker): readonly Row[] => {
  const { moment } = desk.get()
  const making = maker.get().rows.filter((one) => one.moment === moment)
  return rowsOf(desk.choiceAt(moment), desk.more(), making)
}

/** Brings a row that has just come into view, as it may begin under the foot of the page. */
const useNewRowInView = (moment: string, count: number) => {
  const rows = useRef<HTMLDivElement>(null)
  const seen = useRef({ moment, count })
  useEffect(() => {
    const before = seen.current
    seen.current = { moment, count }
    if (before.moment === moment && count > before.count)
      rows.current?.lastElementChild?.scrollIntoView({ block: 'nearest', behavior: glide() })
  }, [moment, count])
  return rows
}

export const MoreSounds = ({ desk, known, maker }: Props) => {
  const rows = rowsAt(desk, maker)
  const list = useNewRowInView(desk.get().moment, rows.length)
  return (
    <>
      <Asking desk={desk} maker={maker} />
      <div className="more-rows" ref={list}>
        {rows.map((row) => (
          <MoreRow key={row.id} row={row} desk={desk} known={known} maker={maker} />
        ))}
      </div>
    </>
  )
}
