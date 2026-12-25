import { Check, Volume2, VolumeX } from 'lucide-react'
import {
  type MouseEvent,
  type ReactNode,
  type RefObject,
  useEffect,
  useRef,
  useSyncExternalStore,
} from 'react'
import type { ChosenSound } from '../../../../shared/audition/auditionApi'
import { handsFree } from '../handsFree'
import { Maker } from '../music/Maker'
import type { Hit } from './roundPlan'
import type { Channel, RoundPlayer } from './roundPlayer'
import { RoundWords } from './roundWords'

/** The moments of a round as rows of ticks along its time: the row that is heard is lit, a press plays from there. */

/** How long before the place that was pressed it begins, so that the place itself is heard. */
const LEAD_SECONDS = 0.25

/** Moves the line along the rows, and the slider with it, without drawing the page anew. */
const useSecond = (
  player: RoundPlayer,
  rows: RefObject<HTMLElement | null>,
  slider: RefObject<HTMLInputElement | null>,
) => {
  const { isPlaying, at } = useSyncExternalStore(player.listen, player.get)
  useEffect(() => {
    let frame = 0
    const move = () => {
      const second = isPlaying ? player.second() : at
      rows.current?.style.setProperty('--at', `${(second / player.round.seconds) * 100}%`)
      if (slider.current !== null) {
        slider.current.value = String(second)
        slider.current.setAttribute('aria-valuetext', RoundWords.secondOf(second, player.round))
      }
      if (isPlaying) frame = requestAnimationFrame(move)
    }
    move()
    return () => cancelAnimationFrame(frame)
  }, [player, rows, slider, isPlaying, at])
}

type HeadProps = {
  readonly player: RoundPlayer
  readonly channel: Channel
  readonly name: string
  readonly about: string
}

const Head = ({ player, channel, name, about }: HeadProps) => {
  const isOn = !player.get().off.has(channel)
  return (
    <button
      type="button"
      className="lane-voice"
      aria-pressed={isOn}
      {...handsFree}
      onClick={() => player.turn(channel)}
    >
      {isOn ? <Volume2 aria-hidden /> : <VolumeX aria-hidden />}
      <b>{name}</b>
      <span>{about}</span>
    </button>
  )
}

type LaneProps = {
  readonly player: RoundPlayer
  readonly channel: Channel
  readonly name: ReactNode
  readonly isHere?: boolean
  /** The moment that is in hand once a place of this row was pressed. */
  readonly moment?: string
  readonly children: ReactNode
}

const Lane = ({ player, channel, name, isHere = false, moment, children }: LaneProps) => {
  const play = (event: MouseEvent<HTMLElement>) => {
    const { left, width } = event.currentTarget.getBoundingClientRect()
    const second = ((event.clientX - left) / width) * player.round.seconds
    player.from(second - LEAD_SECONDS, moment ?? null)
  }
  return (
    <div
      className="lane"
      data-here={isHere || undefined}
      data-off={player.get().off.has(channel) || undefined}
    >
      {name}
      {/* The slider above the rows does the same for a keyboard. */}
      <div className="round-line" aria-hidden onClick={play}>
        {children}
        <u />
      </div>
    </div>
  )
}

type SongNameProps = {
  readonly song: ReturnType<RoundPlayer['songIn']>
  readonly place: string
}

const SongName = ({ song, place }: SongNameProps) => (
  <span className="lane-name" data-song>
    <span>{song?.title ?? `${place}: no song yet`}</span>
    {song === null || song.model === null ? null : <Maker model={song.model} />}
  </span>
)

const share = (part: number, whole: number) => `${Math.min(100, (part / whole) * 100)}%`

type Props = {
  readonly player: RoundPlayer
  readonly choiceAt: (moment: string) => ChosenSound
  /** Who says the lines. */
  readonly narrator: string | undefined
}

export const Lanes = ({ player, choiceAt, narrator }: Props) => {
  const { isToday } = useSyncExternalStore(player.listen, player.get)
  const rows = useRef<HTMLDivElement>(null)
  const slider = useRef<HTMLInputElement>(null)
  useSecond(player, rows, slider)
  const { round } = player
  const here = player.here()
  const chosen = round.sounds.filter(({ moment }) => choiceAt(moment.id).pool.length > 0).length
  const tick = (hit: Hit, kind: string) => (
    <i key={hit.at} data-kind={kind} style={{ left: share(hit.at, round.seconds) }} />
  )
  const kindOf = (moment: string): string => {
    const { settled, pool } = choiceAt(moment)
    if (isToday || pool.length === 0) return 'open'
    return settled ? 'done' : 'some'
  }

  return (
    <div className="lanes" ref={rows}>
      <input
        ref={slider}
        className="round-second"
        type="range"
        aria-label="The second of the round"
        min={0}
        max={round.seconds}
        step={0.25}
        defaultValue={player.second()}
        onChange={(event) => player.goTo(Number(event.target.value))}
      />
      <Head
        player={player}
        channel="sounds"
        name="Sounds"
        about={RoundWords.sidesOf(chosen, round.sounds.length, isToday)}
      />
      {round.sounds.map(({ moment, hits }) => (
        <Lane
          key={moment.id}
          player={player}
          channel="sounds"
          isHere={moment.id === here}
          moment={moment.id}
          name={
            <button
              type="button"
              className="lane-name"
              aria-label={choiceAt(moment.id).settled ? `${moment.name}, settled` : moment.name}
              aria-pressed={moment.id === here}
              title={moment.name}
              {...handsFree}
              onClick={() => player.pick(moment.id)}
            >
              {choiceAt(moment.id).settled ? <Check aria-hidden /> : null}
              <span>{moment.name}</span>
            </button>
          }
        >
          {hits.map((hit) => tick(hit, kindOf(moment.id)))}
        </Lane>
      ))}
      {round.lines.length === 0 ? null : (
        <>
          <Head
            player={player}
            channel="narrator"
            name="Narrator"
            about={RoundWords.voiceOf(narrator, player.linesAnew(), isToday)}
          />
          <Lane
            player={player}
            channel="narrator"
            name={
              <span className="lane-name">
                {RoundWords.many(
                  round.lines.filter((said) => player.wordsOf(said) !== null).length,
                  'line',
                  'lines',
                )}
              </span>
            }
          >
            {round.lines
              .filter((said) => player.wordsOf(said) !== null)
              .map((said) => (
                <i
                  key={said.hit.at}
                  data-kind="line"
                  style={{
                    left: share(said.hit.at, round.seconds),
                    width: share(player.saysFor(said), round.seconds),
                  }}
                />
              ))}
          </Lane>
        </>
      )}
      {round.songs.length === 0 ? null : (
        <>
          <Head player={player} channel="music" name="Music" about="under the game" />
          {round.songs.map((lane) => (
            <Lane
              key={lane.moment.id}
              player={player}
              channel="music"
              name={<SongName song={player.songIn(lane)} place={lane.moment.name} />}
            >
              {lane.hits.map((hit) => tick(hit, 'song'))}
            </Lane>
          ))}
        </>
      )}
    </div>
  )
}
