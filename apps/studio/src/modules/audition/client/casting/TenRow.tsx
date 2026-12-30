import { useEffect } from 'react'
import type { CastingLine } from '../../../../shared/casting/castingApi'
import { Keys } from '../keys'
import { Pads, type PadsProps } from '../Pads'
import type { StandingSound } from '../soundsDesk'
import { useComesNear } from '../useComesNear'

/** Tens of sounds as rows of pads: the newest with a place for each that is still to come, those before it below. */

const TEN = 10

type Row = Pick<PadsProps, 'desk' | 'known' | 'mayChoose' | 'onKeep' | 'saidOf' | 'keysFrom'> & {
  readonly sounds: readonly StandingSound[]
}

type TenProps = Row & {
  /** The casting goes on: the places that are empty may still be filled. */
  readonly isRunning: boolean
}

export const Ten = ({ sounds, isRunning, ...pads }: TenProps) => (
  <fieldset className="ten" aria-label="The ten">
    <Pads {...pads} sounds={sounds} />
    {Array.from({ length: Math.max(0, TEN - sounds.length) }, (_, index) => (
      <span key={index} className="pad-ghost" data-coming={isRunning || undefined} aria-hidden>
        {pads.keysFrom === null ? null : Keys.labelOf(pads.keysFrom + sounds.length + index)}
      </span>
    ))}
  </fieldset>
)

type BeforeProps = Row & {
  readonly title: string
  readonly note?: string
  readonly learn: (files: readonly string[]) => void
}

/** A row that is fetched when it comes near the screen. */
export const RowBefore = ({ title, note, sounds, learn, ...pads }: BeforeProps) => {
  const [place, isNear] = useComesNear<HTMLElement>()
  const files = sounds.map(({ file }) => file).join(' ')
  useEffect(() => {
    if (isNear && files !== '') learn(files.split(' '))
  }, [isNear, files, learn])
  return (
    <section className="ten-before" ref={place} aria-label={title}>
      <h3>
        {title} {note === undefined ? null : <small>{note}</small>}
      </h3>
      <div className="thirty thirty-one">
        <Pads {...pads} sounds={sounds} />
      </div>
    </section>
  )
}

/** How an older ten is called: by what was asked for it. */
export const titleOf = ({ wishes, startedAt }: CastingLine): { title: string; note: string } => {
  const asked = wishes.at(-1)
  const day = new Date(startedAt).toLocaleDateString('en-GB', { day: 'numeric', month: 'long' })
  return {
    title: asked === undefined ? 'Cast before' : `Cast before: “${asked}”`,
    note: day,
  }
}
