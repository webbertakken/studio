import type { Known } from './ears'
import { Keys } from './keys'
import { Pad } from './Pad'
import type { SoundsDesk, StandingSound } from './soundsDesk'

/** Sounds side by side, each on its pad. */

/** A sound that is not here yet has no shape. */
export const NO_SHAPE: Known['shape'] = []

export type PadsProps = {
  readonly desk: SoundsDesk
  readonly sounds: readonly StandingSound[]
  readonly known: ReadonlyMap<string, Known | null>
  readonly mayChoose: boolean
  readonly nameOf?: (sound: StandingSound) => string
  readonly labels: boolean
}

export const Pads = ({ desk, sounds, known, mayChoose, nameOf, labels }: PadsProps) => {
  const { hand, heard, moment, sounding } = desk.get()
  return sounds.map((sound, place) => {
    const isInHand = hand?.id === sound.id
    const isIn = desk.isIn({ take: sound.file, semitones: sound.semitones, stretch: sound.stretch })
    return (
      <Pad
        key={sound.id}
        desk={desk}
        sound={sound}
        name={nameOf?.(sound) ?? sound.name}
        label={labels ? Keys.labelOf(place) : null}
        shape={known.get(sound.file)?.shape ?? NO_SHAPE}
        isHeard={heard.has(`${moment}/${sound.id}`)}
        isIn={isIn}
        isInHand={isInHand}
        mayChoose={mayChoose}
        sounding={sounding?.id === sound.id ? sounding : null}
      />
    )
  })
}
