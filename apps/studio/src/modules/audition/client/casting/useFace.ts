import { useEffect, useMemo, useRef, useState } from 'react'
import { HAND_PLACES } from '../keys'
import { type AskedWay, FIRST_WAY } from '../MoreSounds'
import type { SoundMaker } from '../soundMaker'
import { BACK_GROUP } from '../soundsDesk'
import { castingActionsOf } from './castingActions'
import { factsOf } from './momentFacts'
import { REASONS } from './Refuse'
import type { Desks } from './useCasting'

/**
 * What stands at the moment on the screen and what can be done there, for any layout of it (docs/specs/010-audition/
 * audition.md, Sounds): a layout only says where each part goes.
 */

type Panel =
  | { readonly panel: 'more' | 'words' | 'left' }
  | { readonly panel: 'game'; readonly words: string }

/** What a person opened to read or change, in the place of the notes; it belongs to its moment. */
type Opened = Panel & { readonly moment: string }

type World = Desks & { readonly maker: SoundMaker; readonly mayChoose: boolean }

/** Has each row that stands whole heard: those that came while the page is open, and those whose hearing goes on. */
const useRowsHeard = ({ desk, hearings, casting, maker, mayChoose }: World) => {
  const [openedAt] = useState(() => Date.now())
  const { moment } = desk.get()
  const { more } = desk.choiceAt(moment)
  const { hasJudge } = casting.get()
  const making = maker.get().rows
  useEffect(() => {
    const rows = Map.groupBy(more, ({ row }) => row.id)
    for (const [id, sounds] of rows) {
      if (making.some((one) => one.id === id)) continue
      const isNew = mayChoose && hasJudge && (sounds[0]?.row.at ?? 0) >= openedAt
      void hearings.hear(moment, sounds, isNew)
    }
  }, [more, making, moment, hearings, hasJudge, mayChoose, openedAt])
}

export type Face = ReturnType<typeof useFace>

export const useFace = (world: World) => {
  const { desk, casting, hearings, maker, mayChoose, foldThirty } = world
  const [opened, setOpened] = useState<Opened | null>(null)
  const [thirtyAt, setThirtyAt] = useState<string | null>(null)
  const [isMissing, setMissing] = useState(false)
  const [asked, setAsked] = useState<AskedWay>(FIRST_WAY)
  const [draft, setDraft] = useState('')
  const field = useRef<HTMLInputElement>(null)
  const tools = useRef<HTMLElement>(null)
  const [actions] = useState(() => castingActionsOf(world, maker))

  /** What presses and keys open and close; the same functions all along. */
  const open = useMemo(() => {
    const isTakeInHand = () => {
      const { hand } = desk.get()
      return hand !== null && hand.kind !== 'today'
    }
    const toggle = (panel: 'more' | 'words' | 'left') => {
      const { moment } = desk.get()
      setOpened((now) => (now?.panel === panel && now.moment === moment ? null : { panel, moment }))
    }
    const lookWhole = async () => {
      setMissing(false)
      setMissing(!(await actions.lookWhole()))
    }
    return {
      lookWhole,
      close: () => setOpened(null),
      more: () => {
        if (!mayChoose || !isTakeInHand()) return
        // Once ten more were made the ways stand above their rows.
        if (tools.current === null) toggle('more')
        else tools.current.querySelector('button')?.focus()
      },
      words: () => {
        if (isTakeInHand()) toggle('words')
      },
      left: () => {
        if (factsOf({ desk, casting, hearings }).line === null) return
        toggle('left')
        setMissing(false)
      },
      game: (words: string) => setOpened({ panel: 'game', words, moment: desk.get().moment }),
      wish: () => {
        setOpened(null)
        // A panel stands where the field does: it is there once the panel is gone.
        setTimeout(() => field.current?.focus())
      },
    } as const
  }, [desk, casting, hearings, actions, mayChoose])

  /** What a place of the keyboard means: the thirty alone take all of it, a ten its two upper rows. */
  const onPlace = useMemo(
    () => (place: number) => {
      const { isAlone, ten, groups } = factsOf({ desk, casting, hearings })
      if (isAlone) {
        desk.press(desk.thirty()[place])
        return
      }
      const reason = REASONS[HAND_PLACES.refuse.findIndex((one) => one === place)]
      const second = groups[1]?.id === BACK_GROUP ? undefined : groups[1]
      if (reason !== undefined && mayChoose) actions.refuse(reason.why)
      else if (place === HAND_PLACES.more) open.more()
      else if (place < 2 * HAND_PLACES.row)
        desk.press((place < HAND_PLACES.row ? ten : second)?.sounds[place % HAND_PLACES.row])
    },
    [desk, casting, hearings, actions, open, mayChoose],
  )

  const facts = factsOf({ desk, casting, hearings })
  const state = desk.get()
  const { moment, hand } = state
  const isOfHand = opened?.panel === 'more' || opened?.panel === 'words'
  const isGone = opened?.moment !== moment || (isOfHand && (hand === null || hand.kind === 'today'))
  const hasThirty = thirtyAt === moment
  useRowsHeard(world)
  // A casting that goes on while its takes are read has more to show after each of its steps.
  const isLeftOpen = !isGone && opened?.panel === 'left'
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
    maker,
    mayChoose,
    asking,
    isCut,
    hasJudge,
    hearings: hearings.get(),
    isMissing,
    field,
    tools,
    asked,
    setAsked,
    draft,
    setDraft,
    opened: isGone ? null : opened,
    openPanel: open,
    onPlace,
    hasThirty,
    turnThirty: () => {
      const at = hasThirty ? null : moment
      foldThirty(at)
      setThirtyAt(at)
    },
  }
}
