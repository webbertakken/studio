import { type ReactNode, useCallback, useEffect, useMemo, useState } from 'react'
import { inView } from '../../../client/inView'
import { useRoom } from '../../../design/useRoom'
import type { OpenGame } from '../../../shared/audition/auditionApi'
import type { CueSheet } from '../../../shared/audition/cueSheet'
import type { CastingLine } from '../../../shared/casting/castingApi'
import type { AuditionClient } from './auditionClient'
import { FilmFace } from './casting/FilmFace'
import { MomentSum } from './casting/MomentSum'
import { Steer } from './casting/Steer'
import { useBroughtBack, useDesks } from './casting/useCasting'
import { useFace } from './casting/useFace'
import { useNarrow } from './casting/useNarrow'
import { createEars, type Ears, type Known } from './ears'
import { GameHead, type Tab, type TabCount } from './GameHead'
import type { Command } from './keys'
import { MomentPicture, type PictureView } from './MomentPicture'
import { MomentWords } from './momentWords'
import { after, fetchBytes } from './pageWorld'
import { RoundBar } from './round/RoundBar'
import { RoundDesk } from './round/RoundDesk'
import { useRounds } from './round/useRounds'
import { Pool, SoundBar } from './SoundBar'
import type { SoundsDesk } from './soundsDesk'
import { createSoundShelf } from './soundShelf'
import { Strip } from './Strip'
import { useKeyboard } from './useKeyboard'
import { newId, useSoundMaker } from './useSoundMaker'

/**
 * One moment on the screen (docs/specs/010-audition/audition.md, The face): the game as a strip above, what stands at the
 * moment in the middle, laid out by its face, and what is done with the sound in hand at the foot.
 */

/** What is known of the sounds that were learnt, as each arrives; what stands first at a moment is learnt as it opens. */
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
  const first = desk
    .groups()[0]
    ?.sounds.map(({ file }) => file)
    .join(' ')
  useEffect(() => {
    const today = desk.today(moment)
    learn([...(first ? first.split(' ') : []), ...(today === null ? [] : [today.file])])
  }, [desk, moment, first, learn])
  return { known, learn }
}

type Props = {
  readonly game: OpenGame
  readonly sheet: CueSheet
  readonly moment: string
  /** The round that stands on the screen in the place of the moment. */
  readonly round?: string | undefined
  /** The newest casting of each moment. */
  readonly castings: readonly CastingLine[]
  /** Whether the studio has a judge for sounds. */
  readonly hasJudge: boolean
  readonly client: AuditionClient
  readonly onMoment: (moment: string) => void
  /** Opens a round, from a moment that is come back to. */
  readonly onRound: (from: string, round: string) => void
  /** Closes the round, back to where it was opened from. */
  readonly onLeaveRound: () => void
  /** Every tab of the game, with what is settled in it. */
  readonly tabs: readonly TabCount[]
  readonly onTab: (tab: Tab) => void
  readonly onGames: () => void
  /** Who may open the game, for its owner. */
  readonly access: ReactNode
  readonly openEars?: () => Ears
}

export const SoundsPage = (props: Props) => {
  const { game, sheet, moment: asked, client, onMoment, onRound, tabs, onGames, access } = props
  const { id, name, may } = game.game
  const mayChoose = may !== 'listens'
  const [shelf] = useState(() => createSoundShelf(fetchBytes))
  const [ears] = useState(() => props.openEars?.() ?? createEars(shelf))
  const urlOf = useMemo(() => (file: string) => client.fileUrl(id, file), [client, id])
  const desks = useDesks(
    game,
    { moment: asked, lines: props.castings, hasJudge: props.hasJudge },
    client,
    {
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
      after,
    },
  )
  const { desk, casting } = desks
  useBroughtBack(desks)
  const state = desk.get()
  const maker = useSoundMaker({ game: id, sheet, client, desk })
  const face = useFace({ ...desks, maker, mayChoose })
  const isNarrow = useNarrow()
  const [view, setView] = useState<PictureView>('near')
  const { known, learn } = useKnown(ears, desk, urlOf)
  const groups = useMemo(() => MomentWords.groupsOf(sheet), [sheet])
  const pathUrl = (path: string) => {
    const file = game.files[path]
    return file === undefined ? null : urlOf(file)
  }

  useEffect(() => {
    if (desk.get().moment !== asked) desk.open(asked)
    casting.open(asked)
  }, [desk, casting, asked])
  useEffect(() => desk.leave, [desk])

  const { players, shown } = useRounds({
    game,
    sheet,
    shelf,
    desk,
    urlOf,
    shown: props.round,
    onMoment,
    onLeave: props.onLeaveRound,
  })
  const inRound = shown?.commands

  const { openPanel, keep, settle, onPlace: play } = face
  const commands = useMemo((): Readonly<Partial<Record<Command, () => void>>> => {
    const go = (to: string | null) => {
      if (to !== null) onMoment(to)
    }
    const listening = {
      back: () => desk.walk(-1),
      on: () => desk.walk(1),
      all: desk.all,
      today: () => desk.press(desk.today()),
      before: () => go(desk.neighbour(-1)),
      after: () => go(desk.neighbour(1)),
      left: openPanel.left,
      words: openPanel.words,
      round: () => {
        const [first] = players
        if (first !== undefined) onRound(desk.get().moment, first.round.id)
      },
    }
    if (!mayChoose) return listening
    return {
      ...listening,
      pool: keep,
      wish: openPanel.wish,
      settle: () => go(settle()),
      undo: () => go(desk.undo()),
    }
  }, [desk, players, openPanel, keep, settle, mayChoose, onMoment, onRound])
  const onCommand = useCallback(
    (command: Command) => (inRound ?? commands)[command]?.(),
    [commands, inRound],
  )
  const onPlace = useCallback(
    (place: number) => {
      if (inRound === undefined) play(place)
    },
    [play, inRound],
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
    <div className="audition" {...inView('Moment', props.moment)}>
      <GameHead
        name={name}
        cover={coverUrl}
        here="sounds"
        unsaved={state.unsaved}
        tabs={tabs.map((one) => (one.tab === 'sounds' ? { ...one, settled } : one))}
        onTab={props.onTab}
        onGames={onGames}
        access={access}
      />
      <div className="app-body way-desk">
        <MomentSum
          subject="sound"
          place={desk.moments.indexOf(moment) + 1}
          standings={desk.moments.map((one) => face.standing(one.id))}
          uncast={face.uncast.length}
          mayChoose={mayChoose}
          hasJudge={face.hasJudge}
          asking={face.asking}
          onCastAll={() => void face.castAll()}
          onStopAll={face.stopAll}
        />
        <Strip
          rounds={players.map((one) => one.round)}
          cover={coverUrl}
          groups={groups}
          here={shown?.player.round.id ?? moment.id}
          stateOf={face.standing}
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
            <FilmFace
              face={face}
              moment={moment}
              known={known}
              isNarrow={isNarrow}
              learn={learn}
              film={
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
              }
            />
          </div>
        )}
      </div>
      <output className="aud-notice">
        {state.notice === null ? null : <span>{state.notice}</span>}
      </output>
      {shown === null ? (
        <SoundBar
          hand={hand}
          isPlayingAll={state.isPlayingAll}
          isIn={isIn}
          hasPool={desk.choiceAt(moment.id).pool.length > 0}
          mayChoose={mayChoose}
          isShut={{
            today: desk.today() === null,
            pool: hand === null || hand.kind === 'today',
            undo: !desk.canUndo(),
            all: desk.groups().every(({ sounds }) => sounds.length === 0),
          }}
          onCommand={onCommand}
          onBend={desk.bend}
        >
          {isNarrow ? (
            <Steer subject="sound" face={face} />
          ) : (
            <Pool
              choice={desk.choiceAt(moment.id)}
              wish={moment.sound?.pool ?? 1}
              mayChoose={mayChoose}
              desk={desk}
            />
          )}
        </SoundBar>
      ) : (
        <RoundBar player={shown.player} choiceAt={desk.choiceAt} onCommand={onCommand} />
      )}
    </div>
  )
}
