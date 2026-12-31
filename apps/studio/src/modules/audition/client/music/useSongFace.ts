import { useEffect, useMemo, useRef, useState } from 'react'
import { REASONS } from '../casting/Refuse'
import { HAND_PLACES, SONG_PLACES } from '../keys'
import { songActionsOf } from './songActions'
import { factsOf } from './songFacts'
import type { SongDesks } from './useSongDesks'

/**
 * What stands at the place on the screen and what can be done there (docs/specs/010-audition/audition.md, Music): the
 * layout only says where each part goes.
 */

type Panel =
  | { readonly panel: 'words' | 'left' }
  | { readonly panel: 'game'; readonly words: string }

/** What a person opened to read or change, in the place of the notes; it belongs to its place in the game. */
type Opened = Panel & { readonly place: string }

type World = SongDesks & { readonly mayChoose: boolean }

/** The two upper rows of the keyboard play songs, by their rows on the page. */
const PLAYED = 2 * HAND_PLACES.row

export type SongFace = ReturnType<typeof useSongFace>

export const useSongFace = (desks: World) => {
  const { desk, casting, mayChoose } = desks
  const [opened, setOpened] = useState<Opened | null>(null)
  const [isMissing, setMissing] = useState(false)
  const [draft, setDraft] = useState('')
  const field = useRef<HTMLInputElement>(null)
  const [actions] = useState(() => songActionsOf(desks))

  /** What presses and keys open and close; the same functions all along. */
  const open = useMemo(() => {
    const here = () => desk.get().place
    const toggle = (panel: 'words' | 'left') =>
      setOpened((now) =>
        now?.panel === panel && now.place === here() ? null : { panel, place: here() },
      )
    return {
      lookWhole: async () => {
        setMissing(false)
        setMissing(!(await actions.lookWhole()))
      },
      close: () => setOpened(null),
      words: () => {
        if (desk.get().hand !== null) toggle('words')
      },
      left: () => {
        if (casting.get().newest[here()] === undefined) return
        toggle('left')
        setMissing(false)
      },
      game: (words: string) => setOpened({ panel: 'game', words, place: here() }),
      wish: () => {
        setOpened(null)
        // A panel stands where the field does: it is there once the panel is gone.
        setTimeout(() => field.current?.focus())
      },
    } as const
  }, [desk, casting, actions])

  /** What a place of the keyboard means: a song by its row, why it is turned down, or a short way to hear it. */
  const onPlace = useMemo(
    () => (place: number) => {
      const reason = REASONS[HAND_PLACES.refuse.findIndex((one) => one === place)]
      if (place < PLAYED) desk.press(desk.rows()[place]?.file)
      else if (place === SONG_PLACES.short) desk.hearHand('short')
      else if (place === SONG_PLACES.loudest) desk.hearHand('loudest')
      else if (place === SONG_PLACES.not && mayChoose) actions.not()
      else if (reason !== undefined && mayChoose) actions.refuse(reason.why)
    },
    [desk, actions, mayChoose],
  )

  const facts = factsOf(desks)
  const state = desk.get()
  const isGone = opened?.place !== state.place || (opened.panel === 'words' && state.hand === null)
  // A casting that goes on while its songs are read has more to show after each of its steps.
  const isLeftOpen = !isGone && opened.panel === 'left'
  const step = facts.line?.state
  useEffect(() => {
    if (isLeftOpen && step !== undefined)
      void actions.lookWhole().then((isThere) => setMissing(!isThere))
  }, [isLeftOpen, step, actions])
  const { asking, isCut, hasJudge } = casting.get()

  return {
    ...facts,
    ...actions,
    state,
    desk,
    casting,
    mayChoose,
    asking,
    isCut,
    hasJudge,
    isMissing,
    field,
    draft,
    setDraft,
    opened: isGone ? null : opened,
    openPanel: open,
    onPlace,
  }
}
