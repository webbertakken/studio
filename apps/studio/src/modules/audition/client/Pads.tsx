import type { RefusedFor } from '../../../shared/casting/steering'
import type { Fit } from './casting/theTen'
import type { Known } from './ears'
import { Keys } from './keys'
import { Pad } from './Pad'
import type { SoundsDesk, StandingSound } from './soundsDesk'

/** Sounds side by side, each on its pad. */

/** A sound that is not here yet has no shape. */
export const NO_SHAPE: Known['shape'] = []

/** What is known of a sound besides its shape, once it was heard: how it fits, and why it was turned down. */
export type Said = {
  readonly fit: Fit | null
  readonly refused: { readonly why: RefusedFor | null } | null
}

export type PadsProps = {
  readonly desk: SoundsDesk
  readonly sounds: readonly StandingSound[]
  readonly known: ReadonlyMap<string, Known | null>
  readonly mayChoose: boolean
  readonly onKeep: () => void
  readonly nameOf?: (sound: StandingSound) => string
  /** The place on the keyboard of the first; null when no key plays them. */
  readonly keysFrom: number | null
  readonly saidOf?: (sound: StandingSound) => Said
}

export const Pads = (props: PadsProps) => {
  const { desk, sounds, known, mayChoose, onKeep, nameOf, keysFrom, saidOf } = props
  const { hand, heard, moment, sounding } = desk.get()
  return sounds.map((sound, place) => {
    const isInHand = hand?.id === sound.id
    const isHeard = heard.has(`${moment}/${sound.id}`)
    const said = saidOf?.(sound)
    const isIn = desk.isIn({ take: sound.file, semitones: sound.semitones, stretch: sound.stretch })
    return (
      <Pad
        key={sound.id}
        desk={desk}
        sound={sound}
        name={nameOf?.(sound) ?? sound.name}
        label={keysFrom === null ? null : Keys.labelOf(keysFrom + place)}
        shape={known.get(sound.file)?.shape ?? NO_SHAPE}
        isHeard={isHeard}
        fit={isHeard ? (said?.fit ?? null) : null}
        refused={said?.refused?.why ?? (said?.refused ? 'none' : null)}
        isIn={isIn}
        isInHand={isInHand}
        mayChoose={mayChoose}
        onKeep={onKeep}
        sounding={sounding?.id === sound.id ? sounding : null}
      />
    )
  })
}
