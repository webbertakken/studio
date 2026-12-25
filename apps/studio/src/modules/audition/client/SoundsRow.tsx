import { Check, X } from 'lucide-react'
import { useState } from 'react'
import type { ChosenSound } from '../../../shared/audition/auditionApi'
import type { Moment } from '../../../shared/audition/cueSheet'
import { MORE_MOST } from '../../../shared/audition/soundChoice'
import type { Known } from './ears'
import { handsFree } from './handsFree'
import { Keys } from './keys'
import { MomentWords } from './momentWords'
import { Pad } from './Pad'
import type { SoundsDesk, StandingSound } from './soundsDesk'

/** What may be heard at a moment: the thirty, what is in its pool, and more like the sound in hand. */

type PadsProps = {
  readonly desk: SoundsDesk
  readonly sounds: readonly StandingSound[]
  readonly known: ReadonlyMap<string, Known | null>
  readonly mayChoose: boolean
  readonly nameOf?: (sound: StandingSound) => string
  readonly labels: boolean
}

const Pads = ({ desk, sounds, known, mayChoose, nameOf, labels }: PadsProps) => {
  const { hand, heard, moment, sounding } = desk.get()
  return sounds.map((sound, place) => {
    const isInHand = hand?.id === sound.id
    const isIn = desk.isIn({ take: sound.file, semitones: sound.semitones, stretch: sound.stretch })
    return (
      <Pad
        key={sound.id}
        sound={sound}
        name={nameOf?.(sound) ?? sound.name}
        label={labels ? Keys.labelOf(place) : null}
        shape={known.get(sound.file)?.shape ?? []}
        isHeard={heard.has(`${moment}/${sound.id}`)}
        isIn={isIn}
        isInHand={isInHand}
        mayChoose={mayChoose}
        sounding={sounding}
        onPress={() => desk.press(sound)}
        onPool={desk.pool}
      />
    )
  })
}

const THIRTY = Array.from({ length: 30 }, (_, index) => index)

const NotMadeYet = ({ waits }: { readonly waits: string | undefined }) => (
  <div className="thirty" data-waiting>
    {THIRTY.map((index) => (
      <span key={index} className="pad-ghost" aria-hidden />
    ))}
    <p>
      <b>No sounds here yet</b>
      <span>{waits === undefined ? 'They are made before you come.' : `Waits for: ${waits}`}</span>
    </p>
  </div>
)

type PoolProps = {
  readonly choice: ChosenSound
  readonly wish: number
  readonly mayChoose: boolean
  readonly desk: SoundsDesk
}

const Pool = ({ choice, wish, mayChoose, desk }: PoolProps) => (
  <div className="pool" data-done={choice.settled || undefined}>
    <p className="side-word">
      <b>In the game</b>
      <span>{MomentWords.poolOf(choice.pool.length, wish)}</span>
    </p>
    <div className="pool-sounds">
      {choice.pool.length === 0 ? (
        <span className="pool-none">
          Nothing yet. <kbd>V</kbd> puts what you hear in.
        </span>
      ) : null}
      {choice.pool.map((member) => (
        <span key={member.id} className="pool-sound">
          <button type="button" {...handsFree} onClick={() => desk.hear(member)}>
            <Check aria-hidden />
            {member.name}
          </button>
          {mayChoose ? (
            <button
              type="button"
              className="pool-out"
              aria-label={`Take ${member.name} out`}
              {...handsFree}
              onClick={() => desk.takeOut(member.id)}
            >
              <X aria-hidden />
            </button>
          ) : null}
        </span>
      ))}
    </div>
  </div>
)

const PER_ROW = 10
const inTens = (sounds: readonly StandingSound[]) =>
  Array.from({ length: Math.ceil(sounds.length / PER_ROW) }, (_, row) =>
    sounds.slice(row * PER_ROW, (row + 1) * PER_ROW),
  )
/** "Knot on wood, higher" stands under "Knot on wood" as "Higher". */
const shortName = ({ name }: StandingSound): string =>
  name.slice(name.indexOf(', ') + 2).replace(/^./, (letter) => letter.toUpperCase())

const More = ({ desk, known }: Pick<PadsProps, 'desk' | 'known'>) => {
  const [far, setFar] = useState(20)
  const { hand } = desk.get()
  const more = desk.more()
  const from = hand === null || hand.kind === 'today' ? null : hand.name
  const isFull = more.length >= MORE_MOST
  return (
    <>
      <div className="more" data-shut={from === null || undefined}>
        <p className="side-word">
          <b>More like it</b>
          <span>{from ?? 'play a sound first'}</span>
        </p>
        <div className="more-tools">
          <label className="dial">
            <span>A little</span>
            <input
              type="range"
              min={0}
              max={100}
              value={far}
              disabled={from === null}
              aria-label="How far from it"
              aria-valuetext={`${far} %`}
              onChange={(event) => setFar(Number(event.target.value))}
            />
            <span>A lot</span>
          </label>
          <button
            type="button"
            className="more-go"
            disabled={from === null || isFull}
            {...handsFree}
            onClick={() => desk.bendTen(far / 100)}
          >
            Ten more<small>at once</small>
          </button>
        </div>
      </div>
      {inTens(more).map((row) => (
        <div key={row[0]?.id} className="more-row">
          <p className="side-word">
            <b>{row[0]?.name.split(', ')[0]}</b>
            <span>bent a little</span>
          </p>
          <div className="thirty thirty-one">
            <Pads
              desk={desk}
              sounds={row}
              known={known}
              mayChoose
              labels={false}
              nameOf={shortName}
            />
          </div>
        </div>
      ))}
    </>
  )
}

type Props = Pick<PadsProps, 'desk' | 'known' | 'mayChoose'> & { readonly moment: Moment }

export const SoundsRow = ({ desk, known, mayChoose, moment }: Props) => {
  const sounds = desk.thirty()
  return (
    <>
      <div className="row-matter">
        {sounds.length === 0 ? (
          <NotMadeYet waits={moment.waits} />
        ) : (
          <div className="thirty">
            <Pads desk={desk} sounds={sounds} known={known} mayChoose={mayChoose} labels />
          </div>
        )}
      </div>
      {sounds.length === 0 ? null : (
        <div className="row-under">
          <Pool
            choice={desk.choiceAt(moment.id)}
            wish={moment.sound?.pool ?? 1}
            mayChoose={mayChoose}
            desk={desk}
          />
          {mayChoose ? <More desk={desk} known={known} /> : null}
        </div>
      )}
    </>
  )
}
