import { Link } from '@tanstack/react-router'
import { Pause, Play } from 'lucide-react'
import { useEffect, useLayoutEffect, useMemo, useRef, useState, useSyncExternalStore } from 'react'
// The wall (information-architecture.md, Explore): every burst at its lead's own proportions, a stack where it holds
// more than one work. The tiles stand in the list in the order they were made; `wallLayout` says where each is drawn.
import { inView } from '../../../client/inView'
import { ago } from '../../../client/time'
import type { NowPlayingStore, Track } from '../../../design/audio/nowPlaying'
import type { LibraryItem } from '../../../shared/library'
import type { LibraryBurst } from '../../../shared/libraryBursts'
import { Face, isHeard, KindMark, madeByOf, titleOf } from './assets'
import type { ExploreFilter } from './exploreApi'
import { ratioOf, STACK_RISE, wallOf } from './wallLayout'

/** Touch has no hover, so a tile's words stand under it, in this much height. */
const CAPTION_HEIGHT = 48
const TOUCH = '(pointer: coarse)'
/** The room follows the pointer once it rests, not every tile it crosses. */
const LIGHT_SETTLE_MS = 140
/** The width before the wall is measured (tests, the first paint). */
const UNMEASURED_WIDTH = 1124

const useRoomToHang = () => {
  const wall = useRef<HTMLUListElement>(null)
  const [width, setWidth] = useState(UNMEASURED_WIDTH)
  useLayoutEffect(() => {
    const element = wall.current
    if (!element) return undefined
    const measure = () => {
      if (element.clientWidth > 0) setWidth(element.clientWidth)
    }
    measure()
    if (typeof ResizeObserver === 'undefined') return undefined
    const observer = new ResizeObserver(measure)
    observer.observe(element)
    return () => observer.disconnect()
  }, [])
  const touch = useSyncExternalStore(
    (changed) => {
      if (typeof matchMedia === 'undefined') return () => undefined
      const query = matchMedia(TOUCH)
      query.addEventListener('change', changed)
      return () => query.removeEventListener('change', changed)
    },
    () => typeof matchMedia !== 'undefined' && matchMedia(TOUCH).matches,
  )
  return { wall, room: { width, caption: touch ? CAPTION_HEIGHT : 0 } }
}

/** Lights the room with a face once the pointer or the focus rests on its tile. */
const useLight = (onLight: (face: string | null) => void) => {
  const settle = useRef<ReturnType<typeof setTimeout>>(undefined)
  useEffect(() => () => clearTimeout(settle.current), [])
  return (item: LibraryItem) => {
    clearTimeout(settle.current)
    if (item.face) settle.current = setTimeout(() => onLight(item.face), LIGHT_SETTLE_MS)
  }
}

const trackOf = (item: LibraryItem): Track => ({
  id: item.id,
  src: item.file,
  title: titleOf(item),
  cover: item.face,
})

const PlayTile = ({
  item,
  alike,
  player,
}: {
  item: LibraryItem
  /** The wall's works of its kind, in order: they follow it when it ends. */
  alike: ReadonlyArray<LibraryItem>
  player: NowPlayingStore
}) => {
  const playing = useSyncExternalStore(player.subscribe, player.read)
  const mine = playing.current?.id === item.id
  const sounding = mine && playing.playing
  const Icon = sounding ? Pause : Play
  return (
    <button
      type="button"
      className="wall-play"
      aria-label={`${sounding ? 'Pause' : 'Play'} ${titleOf(item)}`}
      onClick={() =>
        mine
          ? player.toggle()
          : player.play(
              alike.map(trackOf),
              alike.findIndex((each) => each.id === item.id),
            )
      }
    >
      <Icon aria-hidden="true" />
    </button>
  )
}

export const Wall = ({
  bursts,
  filter,
  me,
  open,
  now,
  player,
  onLight,
}: {
  bursts: ReadonlyArray<LibraryBurst>
  filter: ExploreFilter
  me: string
  /** The lead of the burst whose work is open. */
  open: string | undefined
  now: Date
  player: NowPlayingStore
  onLight: (face: string | null) => void
}) => {
  const { wall, room } = useRoomToHang()
  const { width, caption } = room
  const { places, height } = useMemo(
    () =>
      wallOf(
        bursts.map((burst) => ({ ratio: ratioOf(burst.lead), stacked: burst.members.length > 1 })),
        { width, caption },
      ),
    [bursts, width, caption],
  )
  const heard = useMemo(() => bursts.map((burst) => burst.lead).filter(isHeard), [bursts])
  const light = useLight(onLight)

  // Closing a work gives the focus to its tile: the one it was opened from, or the one Newer and Older walked to.
  const opened = useRef<string>(undefined)
  useEffect(() => {
    const last = opened.current
    opened.current = open
    if (open !== undefined || last === undefined) return
    const index = bursts.findIndex((burst) => burst.lead.id === last)
    wall.current?.children[index]?.querySelector('a')?.focus()
  }, [open, bursts, wall])

  return (
    <ul className="wall" ref={wall} aria-label="Everyone’s work" style={{ height }}>
      {bursts.map(({ lead, members }, index) => {
        const place = places[index]
        if (!place) return null
        const stacked = members.length > 1
        return (
          <li
            key={lead.id}
            className="wall-place"
            {...inView('Asset', lead.id)}
            data-stacked={stacked || undefined}
            style={{ transform: `translate(${place.left}px, ${place.top}px)`, width: place.width }}
          >
            <Link
              className="tile wall-tile"
              to="/explore"
              search={{ ...filter, item: lead.id }}
              preload={false}
              resetScroll={false}
              onPointerEnter={() => light(lead)}
              onFocus={() => light(lead)}
              aria-current={lead.id === open ? 'true' : undefined}
              style={{ marginTop: stacked ? STACK_RISE : 0 }}
            >
              <span className="wall-art" style={{ height: place.art }}>
                <Face item={lead} />
              </span>
              <span className="tile-words">
                <span>{titleOf(lead)}</span>
                <span className="quiet type-label">
                  {madeByOf(lead, me)} · {ago(lead.madeAt, now)}
                </span>
              </span>
              <KindMark kind={lead.kind} />
              {stacked ? (
                <span className="wall-count type-label">
                  {members.length}
                  <span className="visually-hidden"> works</span>
                </span>
              ) : null}
            </Link>
            {isHeard(lead) ? (
              <PlayTile
                item={lead}
                alike={heard.filter((each) => each.kind === lead.kind)}
                player={player}
              />
            ) : null}
          </li>
        )
      })}
    </ul>
  )
}
