import { ChevronDown } from 'lucide-react'
import {
  type ReactNode,
  useCallback,
  useEffect,
  useMemo,
  useState,
  useSyncExternalStore,
} from 'react'
import { useRoom } from '../../../design/useRoom'
import type { OpenGame } from '../../../shared/audition/auditionApi'
import type { CueSheet } from '../../../shared/audition/cueSheet'
import type { AuditionClient } from './auditionClient'
import { createEars, type Ears, type Known } from './ears'
import { type Command, Keys } from './keys'
import { MomentPicture, type PictureView } from './MomentPicture'
import { MomentWords } from './momentWords'
import { RoundBar } from './round/RoundBar'
import { RoundDesk } from './round/RoundDesk'
import { useRounds } from './round/useRounds'
import { SoundBar } from './SoundBar'
import { createSoundsDesk, type SoundsDesk } from './soundsDesk'
import { createSoundShelf } from './soundShelf'
import { SoundsRow } from './SoundsRow'
import { Strip } from './Strip'
import { newId, useSoundMaker } from './useSoundMaker'

/**
 * One moment on the screen (docs/specs/010-audition/audition.md, The face): what happens on the left, what may be heard
 * on the right, the game as a strip above, and what is done with the sound in hand at the foot.
 */

const fetchBytes = async (url: string): Promise<ArrayBuffer> => {
  const answer = await fetch(url, { credentials: 'same-origin' })
  if (!answer.ok) throw new Error(`${answer.status}`)
  return answer.arrayBuffer()
}

/** What is known of the sounds that were learnt, as each arrives; the thirty of a moment are learnt as it opens. */
const useKnown = (ears: Ears, desk: SoundsDesk, urlOf: (file: string) => string) => {
  const { moment } = desk.get()
  const [known, setKnown] = useState<ReadonlyMap<string, Known | null>>(new Map())
  const learn = useCallback(
    (files: readonly string[]) => {
      for (const file of files)
        void ears
          .ready(urlOf(file))
          .then((sound) =>
            setKnown((before) =>
              before.get(file) === sound ? before : new Map(before).set(file, sound),
            ),
          )
    },
    [ears, urlOf],
  )
  useEffect(() => {
    const today = desk.today(moment)
    learn([...desk.thirty(moment), ...(today === null ? [] : [today])].map((one) => one.file))
  }, [desk, moment, learn])
  return { known, learn }
}

/** Where a press of a key belongs to what is under it, and not to the board. */
const isTaken = ({ target }: KeyboardEvent): boolean =>
  document.querySelector('dialog[open]') !== null ||
  (target instanceof HTMLElement &&
    (target.closest('textarea, select, [contenteditable]') !== null ||
      (target instanceof HTMLInputElement && target.type !== 'range')))

const useKeyboard = (onPlace: (place: number) => void, onCommand: (command: Command) => void) => {
  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      if (isTaken(event)) return
      const asked = Keys.read(event)
      if (asked === null) return
      // Enter and Space press the button that a person walked to by keyboard.
      const isOnButton = event.target instanceof HTMLElement && event.target.closest('button, a')
      if (isOnButton && (event.code === 'Enter' || event.code === 'Space')) return
      event.preventDefault()
      if (event.repeat) return
      if (typeof asked === 'number') onPlace(asked)
      else onCommand(asked)
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [onPlace, onCommand])
}

type Props = {
  readonly game: OpenGame
  readonly sheet: CueSheet
  readonly moment: string
  /** The round that stands on the screen in the place of the moment. */
  readonly round?: string | undefined
  readonly client: AuditionClient
  readonly onMoment: (moment: string) => void
  /** Opens a round, from a moment that is come back to. */
  readonly onRound: (from: string, round: string) => void
  readonly onGames: () => void
  /** Who may open the game, for its owner. */
  readonly access: ReactNode
  readonly openEars?: () => Ears
}

export const SoundsPage = (props: Props) => {
  const { game, sheet, moment: asked, client, onMoment, onRound, onGames, access } = props
  const { id, name, may } = game.game
  const mayChoose = may !== 'listens'
  const [shelf] = useState(() => createSoundShelf(fetchBytes))
  const [ears] = useState(() => props.openEars?.() ?? createEars(shelf))
  const urlOf = useMemo(() => (file: string) => client.fileUrl(id, file), [client, id])
  const [desk] = useState(() =>
    createSoundsDesk(game, asked, {
      ears,
      urlOf,
      save: async (moment, choice, revision) => {
        const kept = await client.choose(id, moment, choice, revision)
        return kept.ok
          ? { ok: true, revision: kept.value.revision }
          : { ok: false, status: kept.status, why: kept.error.error }
      },
      look: async () => {
        const looked = await client.open(id)
        return looked.ok ? looked.value : null
      },
      now: () => performance.now(),
      clock: () => Date.now(),
      newId,
      after: (milliseconds, run) => {
        const timer = setTimeout(run, milliseconds)
        return () => clearTimeout(timer)
      },
    }),
  )
  const state = useSyncExternalStore(desk.listen, desk.get)
  const maker = useSoundMaker({ game: id, sheet, client, desk })
  const [view, setView] = useState<PictureView>('near')
  const { known, learn } = useKnown(ears, desk, urlOf)
  const groups = useMemo(() => MomentWords.groupsOf(sheet), [sheet])
  const pathUrl = (path: string) => {
    const file = game.files[path]
    return file === undefined ? null : urlOf(file)
  }

  useEffect(() => {
    if (desk.get().moment !== asked) desk.open(asked)
  }, [desk, asked])
  useEffect(() => desk.leave, [desk])

  const { players, shown } = useRounds({
    game,
    sheet,
    shelf,
    desk,
    urlOf,
    shown: props.round,
    onMoment,
  })
  const inRound = shown?.commands

  const commands = useMemo(
    (): Readonly<Record<Command, () => void>> => ({
      back: () => desk.walk(-1),
      on: () => desk.walk(1),
      all: desk.all,
      today: () => desk.press(desk.today()),
      pool: desk.pool,
      settle: () => {
        const next = desk.settle()
        if (next !== null) onMoment(next)
      },
      undo: () => {
        const back = desk.undo()
        if (back !== null) onMoment(back)
      },
      round: () => {
        const [first] = players
        if (first !== undefined) onRound(desk.get().moment, first.round.id)
      },
    }),
    [desk, players, onMoment, onRound],
  )
  const onCommand = useMemo(
    () => (command: Command) => {
      if (inRound !== undefined) inRound[command]?.()
      else if (mayChoose || !['pool', 'settle', 'undo'].includes(command)) commands[command]()
    },
    [commands, inRound, mayChoose],
  )
  const onPlace = useMemo(
    () => (place: number) => {
      if (inRound === undefined) desk.press(desk.thirty()[place])
    },
    [desk, inRound],
  )
  useKeyboard(onPlace, onCommand)

  const moment = desk.moments.find((one) => one.id === state.moment) ?? desk.moments[0]
  const cover = sheet.moments.find((one) => one.picture !== undefined)?.picture
  useRoom(moment?.picture ? pathUrl(moment.picture.src) : cover ? pathUrl(cover.src) : null)
  if (moment === undefined)
    return <p className="page-quiet">This game has no moment with a sound.</p>

  const settled = desk.moments.filter((one) => desk.choiceAt(one.id).settled).length
  const { hand } = state
  const isIn =
    hand !== null &&
    desk.isIn({ take: hand.file, semitones: hand.semitones, stretch: hand.stretch })
  const coverUrl = cover ? pathUrl(cover.src) : null

  return (
    <div className="audition">
      <header className="app-head">
        <div className="app-first">
          <button type="button" className="app-game" title="Another game" onClick={onGames}>
            {coverUrl === null ? null : <img src={coverUrl} alt="" width={48} height={36} />}
            <h1>{name}</h1>
            <ChevronDown aria-hidden />
          </button>
        </div>
        <p className="app-tabs">
          <span>
            Sounds{' '}
            <small>
              {settled} / {desk.moments.length}
            </small>
          </span>
        </p>
        {access}
      </header>
      <div className="app-body way-desk">
        <Strip
          rounds={players.map((one) => one.round)}
          cover={coverUrl}
          groups={groups}
          here={shown?.player.round.id ?? moment.id}
          choiceAt={desk.choiceAt}
          urlOf={pathUrl}
          onOpen={onMoment}
          onRound={(to) => onRound(moment.id, to)}
        />
        {shown !== null ? (
          <RoundDesk
            key={shown.player.round.id}
            player={shown.player}
            film={shown.film}
            narrator={sheet.voices[0]?.name}
            choiceAt={desk.choiceAt}
            mayChoose={mayChoose}
            onStepIn={() => onCommand('settle')}
          />
        ) : (
          <div className="desk-one">
            <section className="row" data-tab="sounds" data-live aria-label={moment.name}>
              <header className="row-head">
                <h2>{moment.name}</h2>
                <p>{MomentWords.metaOf(moment)}</p>
                {desk.choiceAt(moment.id).settled ? (
                  <span className="row-done">Settled</span>
                ) : null}
              </header>
              <MomentPicture
                key={moment.id}
                moment={moment}
                round={MomentWords.placesOf(sheet, moment.id)}
                view={view}
                onView={setView}
                urlOf={pathUrl}
                sounding={state.sounding}
                onPress={desk.all}
              />
              <SoundsRow
                desk={desk}
                known={known}
                mayChoose={mayChoose}
                moment={moment}
                maker={maker}
                learn={learn}
              />
            </section>
          </div>
        )}
      </div>
      <output className="aud-notice">
        {state.notice === null ? null : <span>{state.notice}</span>}
      </output>
      {shown === null ? (
        <SoundBar
          state={state}
          isIn={isIn}
          mayChoose={mayChoose}
          isShut={{
            today: desk.today() === null,
            pool: hand === null || hand.kind === 'today',
            undo: !desk.canUndo(),
            all: desk.thirty().length === 0,
          }}
          onCommand={onCommand}
          onBend={desk.bend}
        />
      ) : (
        <RoundBar player={shown.player} choiceAt={desk.choiceAt} onCommand={onCommand} />
      )}
    </div>
  )
}
