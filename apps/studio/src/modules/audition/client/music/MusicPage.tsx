import { type ReactNode, useCallback, useEffect, useMemo } from 'react'
import { inView } from '../../../../client/inView'
import { useRoom } from '../../../../design/useRoom'
import type { OpenGame } from '../../../../shared/audition/auditionApi'
import type { CueSheet } from '../../../../shared/audition/cueSheet'
import type { CastingLine } from '../../../../shared/casting/castingApi'
import { MomentSum } from '../casting/MomentSum'
import { Steer } from '../casting/Steer'
import { useNarrow } from '../casting/useNarrow'
import { GameHead, type Tab, type TabCount } from '../GameHead'
import { MomentPicture } from '../MomentPicture'
import { MomentWords } from '../momentWords'
import { RoundFilm } from '../round/RoundFilm'
import { RoundPlan } from '../round/roundPlan'
import type { RoundPlayer } from '../round/roundPlayer'
import { Strip } from '../Strip'
import { useKeyboard } from '../useKeyboard'
import { MusicBar, type SongCommand, SongPool } from './MusicBar'
import { NewSongs } from './NewSongs'
import type { SongVoices } from './songDeck'
import { SongFace } from './SongFace'
import { type SongClient, useSongDesks, useSongsBroughtBack } from './useSongDesks'
import { useSongFace } from './useSongFace'

/**
 * The music of one place in the game (docs/specs/010-audition/audition.md, Music): the places as a strip above, what
 * stands at the place in the middle, laid out by its face, and what is done with the song in hand at the foot.
 */

type Props = {
  readonly game: OpenGame
  readonly sheet: CueSheet
  /** The place that stands on the screen. */
  readonly moment: string
  /** The newest casting of songs of each place. */
  readonly castings: readonly CastingLine[]
  /** Whether the studio has a judge for songs. */
  readonly hasJudge: boolean
  readonly client: SongClient
  /** The other tabs, with what is settled in them. */
  readonly tabs: readonly TabCount[]
  readonly onTab: (tab: Tab) => void
  readonly onMoment: (moment: string) => void
  readonly onRound: (from: string, round: string) => void
  readonly onGames: () => void
  readonly access: ReactNode
  readonly openVoices?: () => SongVoices
}

const nameIn = (player: RoundPlayer) => (moment: string) =>
  player.round.sounds.find((one) => one.moment.id === moment)?.moment.name ?? ''

export const MusicPage = (props: Props) => {
  const { game, sheet, moment: asked, client, tabs, onMoment, onRound } = props
  const { id, name, may } = game.game
  const mayChoose = may !== 'listens'
  const urlOf = useMemo(() => (file: string) => client.fileUrl(id, file), [client, id])
  const desks = useSongDesks({
    game,
    sheet,
    first: { moment: asked, lines: props.castings, hasJudge: props.hasJudge },
    client,
    urlOf,
    openVoices: props.openVoices,
  })
  const { desk, casting, roundOf } = desks
  useSongsBroughtBack(desks)
  const face = useSongFace({ ...desks, mayChoose })
  const isNarrow = useNarrow()
  const state = desk.get()
  const groups = useMemo(() => MomentWords.groupsOf(sheet, 'music'), [sheet])
  const rounds = useMemo(
    () =>
      RoundPlan.of(sheet).filter(
        ({ film, sounds }) => game.files[film] !== undefined && sounds.length > 0,
      ),
    [sheet, game],
  )
  const pathUrl = (path: string) => {
    const file = game.files[path]
    return file === undefined ? null : urlOf(file)
  }

  useEffect(() => {
    if (desk.get().place !== asked) desk.open(asked)
    casting.open(asked)
  }, [desk, casting, asked])
  // A page that is closed remembers where its song stood as well.
  useEffect(() => {
    window.addEventListener('pagehide', desk.leave)
    return () => {
      window.removeEventListener('pagehide', desk.leave)
      desk.leave()
    }
  }, [desk])
  const player = roundOf(state.place)
  useEffect(() => {
    void player?.open()
  }, [player])

  const { openPanel, keep, not, settle, onPlace } = face
  const commands = useMemo((): Readonly<Partial<Record<SongCommand, () => void>>> => {
    const go = (to: string | null) => {
      if (to !== null) onMoment(to)
    }
    const listening = {
      back: () => desk.walk(-1),
      on: () => desk.walk(1),
      all: desk.all,
      loudest: () => desk.hearHand('loudest'),
      short: () => desk.hearHand('short'),
      today: desk.changeHow,
      before: () => go(desk.neighbour(-1)),
      after: () => go(desk.neighbour(1)),
      left: openPanel.left,
      words: openPanel.words,
      round: () => {
        const [first] = rounds
        if (first !== undefined) onRound(desk.get().place, first.id)
      },
    }
    if (!mayChoose) return listening
    return {
      ...listening,
      pool: () => keep(),
      not: () => not(),
      wish: openPanel.wish,
      settle: () => go(settle()),
      undo: () => go(desk.undo()),
    }
  }, [desk, openPanel, keep, not, settle, mayChoose, onMoment, onRound, rounds])
  const onCommand = useCallback((command: SongCommand) => commands[command]?.(), [commands])
  useKeyboard(onPlace, onCommand)

  const moment = desk.places.find((one) => one.id === state.place)
  const cover = sheet.moments.find((one) => one.picture !== undefined)?.picture
  const coverUrl = cover ? pathUrl(cover.src) : null
  useRoom(moment?.picture ? pathUrl(moment.picture.src) : coverUrl)
  if (moment === undefined) return <p className="page-quiet">This game has no place for music.</p>

  const { song } = face
  const film = player === null ? null : pathUrl(player.round.film)
  const settled = desk.places.filter((of) => desk.choiceAt(of.id).settled).length
  return (
    <div className="audition" {...inView('Moment', props.moment)}>
      <GameHead
        name={name}
        cover={coverUrl}
        here="music"
        unsaved={state.unsaved}
        tabs={tabs.map((one) => (one.tab === 'music' ? { ...one, settled } : one))}
        onTab={props.onTab}
        onGames={props.onGames}
        access={props.access}
      />
      <div className="app-body way-desk">
        <MomentSum
          subject="music"
          place={desk.places.indexOf(moment) + 1}
          standings={desk.places.map((one) => face.standing(one.id))}
          uncast={face.uncast.length}
          mayChoose={mayChoose}
          hasJudge={face.hasJudge}
          asking={face.asking}
          onCastAll={() => void face.castAll()}
          onStopAll={face.stopAll}
        />
        <Strip
          rounds={rounds}
          cover={coverUrl}
          groups={groups}
          here={moment.id}
          stateOf={face.standing}
          urlOf={pathUrl}
          onOpen={onMoment}
          onRound={(to) => onRound(moment.id, to)}
        />
        <div className="desk-one">
          <SongFace
            face={face}
            moment={moment}
            isInRound={player !== null && film !== null}
            isNarrow={isNarrow}
            film={
              player === null || film === null ? (
                <MomentPicture
                  key={moment.id}
                  moment={moment}
                  round={[]}
                  view="near"
                  onView={() => undefined}
                  urlOf={pathUrl}
                  sounding={null}
                  onPress={desk.all}
                />
              ) : (
                <RoundFilm
                  key={player.round.id}
                  player={player}
                  film={film}
                  nameOf={nameIn(player)}
                  narrator={sheet.voices[0]?.name}
                  press={{ isPlaying: state.playing !== null, onPress: desk.all }}
                />
              )
            }
          />
        </div>
      </div>
      <output className="aud-notice">
        {state.notice === null ? null : <span>{state.notice}</span>}
      </output>
      <MusicBar
        hasHand={song !== null}
        playing={state.playing}
        isIn={song !== null && desk.choiceAt(moment.id).pool.includes(song.file)}
        isRefused={song !== null && face.casting.refusalOf(moment.id, song.file) !== null}
        mayChoose={mayChoose}
        hasSongs={desk.rows().length > 0}
        canUndo={desk.canUndo()}
        onCommand={onCommand}
      >
        {isNarrow ? (
          <Steer subject="music" face={face} />
        ) : (
          <div className="bar-side">
            <SongPool
              desk={desk}
              wish={moment.music?.songs ?? 1}
              mayChoose={mayChoose}
              onKeep={face.keep}
            />
            <NewSongs face={face} />
          </div>
        )}
      </MusicBar>
    </div>
  )
}
