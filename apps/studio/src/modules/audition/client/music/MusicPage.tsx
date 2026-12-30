import { type ReactNode, useEffect, useMemo, useState, useSyncExternalStore } from 'react'
import { useRoom } from '../../../../design/useRoom'
import type { OpenGame } from '../../../../shared/audition/auditionApi'
import type { CueSheet } from '../../../../shared/audition/cueSheet'
import type { AuditionClient } from '../auditionClient'
import { GameHead, type Tab, type TabCount } from '../GameHead'
import { type Command, SONG_PLACES } from '../keys'
import { MomentPicture } from '../MomentPicture'
import { MomentWords } from '../momentWords'
import { after, fetchBytes } from '../pageWorld'
import { RoundFilm } from '../round/RoundFilm'
import { RoundPlan } from '../round/roundPlan'
import type { RoundPlayer } from '../round/roundPlayer'
import { createRoundPlayers } from '../round/roundPlayers'
import { createSoundShelf } from '../soundShelf'
import { Strip } from '../Strip'
import { useKeyboard } from '../useKeyboard'
import { MusicBar } from './MusicBar'
import { createMusicDesk } from './musicDesk'
import { MusicWords } from './musicWords'
import { createSongDeck, type SongVoices } from './songDeck'
import { Songs } from './Songs'
import { keptSpots } from './songSpots'
import { createSongVoices } from './songVoices'

/**
 * The music of one place in the game (docs/specs/010-audition/audition.md, Music): the round it is heard in on the left,
 * the songs that were made for it on the right, the places as a strip above.
 */

type Props = {
  readonly game: OpenGame
  readonly sheet: CueSheet
  /** The place that stands on the screen. */
  readonly moment: string
  readonly client: Pick<AuditionClient, 'fileUrl' | 'chooseMusic' | 'open'>
  /** The other tabs, with what is settled in them. */
  readonly tabs: readonly TabCount[]
  readonly onTab: (tab: Tab) => void
  readonly onMoment: (moment: string) => void
  readonly onRound: (from: string, round: string) => void
  readonly onGames: () => void
  readonly access: ReactNode
  readonly openVoices?: () => SongVoices
}

type World = Pick<Props, 'game' | 'sheet' | 'client' | 'openVoices'> & {
  readonly urlOf: (file: string) => string
}

/** Everything that is heard here: the songs, and the rounds without their own music, which plays over it here. */
const openWorld = ({ game, sheet, client, openVoices, urlOf }: World, first: string) => {
  const { id } = game.game
  const shelf = createSoundShelf(fetchBytes)
  const rounds = RoundPlan.of(sheet)
  const players = createRoundPlayers({
    game,
    sheet,
    shelf,
    urlOf,
    loops: true,
    rounds: rounds.map((round) => ({ ...round, songs: [] })),
  })
  const roundOf = (place: string): RoundPlayer | null => {
    const own = rounds.find(({ songs }) => songs.some(({ moment }) => moment.id === place))
    return players.find(({ round }) => round.id === own?.id) ?? null
  }
  const deck = createSongDeck({
    voices: openVoices?.() ?? createSongVoices(shelf.context),
    urlOf,
    after,
  })
  const desk = createMusicDesk(game, first, {
    deck,
    gameAt: roundOf,
    save: async (place, choice, revision) => {
      const kept = await client.chooseMusic(id, place, choice, revision)
      return kept.ok
        ? { ok: true, revision: kept.value.revision }
        : { ok: false, status: kept.status, why: kept.error.error }
    },
    look: async () => {
      const looked = await client.open(id)
      return looked.ok ? looked.value : null
    },
    spots: keptSpots(id),
    now: () => performance.now(),
  })
  return { desk, roundOf }
}

const nameIn = (player: RoundPlayer) => (moment: string) =>
  player.round.sounds.find((one) => one.moment.id === moment)?.moment.name ?? ''

export const MusicPage = (props: Props) => {
  const { game, sheet, moment: asked, client, tabs, onMoment, onRound } = props
  const { id, name, may } = game.game
  const mayChoose = may !== 'listens'
  const urlOf = useMemo(() => (file: string) => client.fileUrl(id, file), [client, id])
  const [{ desk, roundOf }] = useState(() => openWorld({ ...props, urlOf }, asked))
  const state = useSyncExternalStore(desk.listen, desk.get)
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
  }, [desk, asked])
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

  const commands = useMemo((): Readonly<Partial<Record<Command, () => void>>> => {
    const go = (to: string | null) => {
      if (to !== null) onMoment(to)
    }
    return {
      back: () => desk.walk(-1),
      on: () => desk.walk(1),
      all: desk.all,
      today: desk.changeHow,
      before: () => go(desk.neighbour(-1)),
      after: () => go(desk.neighbour(1)),
      round: () => {
        const [first] = rounds
        if (first !== undefined) onRound(desk.get().place, first.id)
      },
      ...(mayChoose
        ? {
            pool: () => desk.turn(),
            settle: () => go(desk.settle()),
            undo: () => go(desk.undo()),
          }
        : {}),
    }
  }, [desk, mayChoose, onMoment, onRound, rounds])
  const onCommand = useMemo(() => (command: Command) => commands[command]?.(), [commands])
  const onPlace = useMemo(
    () => (place: number) => {
      if (place === SONG_PLACES.short) desk.hearHand('short')
      else if (place === SONG_PLACES.loudest) desk.hearHand('loudest')
      else desk.press(desk.songsAt()[place]?.file)
    },
    [desk],
  )
  useKeyboard(onPlace, onCommand)

  const moment = desk.places.find((one) => one.id === state.place)
  const cover = sheet.moments.find((one) => one.picture !== undefined)?.picture
  const coverUrl = cover ? pathUrl(cover.src) : null
  useRoom(moment?.picture ? pathUrl(moment.picture.src) : coverUrl)
  if (moment === undefined) return <p className="page-quiet">This game has no place for music.</p>

  const { pool, settled } = desk.choiceAt(moment.id)
  const song = desk.inHand()
  const isPlaying = state.playing !== null
  const film = player === null ? null : pathUrl(player.round.film)
  return (
    <div className="audition">
      <GameHead
        name={name}
        cover={coverUrl}
        here="music"
        tabs={tabs.map((one) =>
          one.tab === 'music'
            ? { ...one, settled: desk.places.filter((of) => desk.choiceAt(of.id).settled).length }
            : one,
        )}
        onTab={props.onTab}
        onGames={props.onGames}
        access={props.access}
      />
      <div className="app-body way-desk">
        <Strip
          rounds={rounds}
          cover={coverUrl}
          groups={groups}
          here={moment.id}
          stateOf={(of) => {
            const choice = desk.choiceAt(of)
            if (choice.settled) return 'settled'
            return choice.pool.length > 0 ? 'some' : 'open'
          }}
          urlOf={pathUrl}
          onOpen={onMoment}
          onRound={(to) => onRound(moment.id, to)}
        />
        <div className="desk-one">
          <section className="row" data-tab="music" data-live aria-label={moment.name}>
            <header className="row-head">
              <h2>{moment.name}</h2>
              <p>{MusicWords.metaOf(moment)}</p>
              {settled ? <span className="row-done">Settled</span> : null}
            </header>
            {player === null || film === null ? (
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
                press={{ isPlaying, onPress: desk.all }}
              />
            )}
            <Songs
              desk={desk}
              mayChoose={mayChoose}
              moment={moment}
              isInRound={player !== null && film !== null}
            />
          </section>
        </div>
      </div>
      <output className="aud-notice">
        {state.notice === null ? null : <span>{state.notice}</span>}
      </output>
      <MusicBar
        song={song}
        isPlaying={isPlaying}
        isIn={song !== null && pool.includes(song.file)}
        mayChoose={mayChoose}
        hasSongs={desk.songsAt().length > 0}
        canUndo={desk.canUndo()}
        onCommand={onCommand}
      />
    </div>
  )
}
