import { createRoute, notFound, useNavigate, useRouter } from '@tanstack/react-router'
import { z } from 'zod'
import { studioRoute } from '../../../client/studioRoute'
import type { GamePerson, OpenGame } from '../../../shared/audition/auditionApi'
import type { Moment } from '../../../shared/audition/cueSheet'
import type { CastingLine } from '../../../shared/casting/castingApi'
import type { Role } from '../../../shared/roles'
import type { JudgeSubject } from '../../../shared/types/audioJudge'
import { loadTeam } from '../../team/client/teamApi'
import { Access } from './Access'
import { auditionClient } from './auditionClient'
import type { Tab, TabCount } from './GameHead'
import { Games } from './Games'
import { MusicPage } from './music/MusicPage'
import { NarrationPage } from './narration/NarrationPage'
import { SoundsPage } from './SoundsPage'

/** Audition's two pages: the games, and one game at the moment its address names, so that a link opens what was seen. */

const loadGames = async () => {
  const answer = await auditionClient.games()
  if (!answer.ok) throw new Error(answer.error.error)
  return answer.value.items
}

/** What castings are of on a page; the narrator's lines are never cast. */
const CAST_ON: Readonly<Partial<Record<Tab, JudgeSubject>>> = { sounds: 'sound', music: 'music' }

/** The castings that a page follows, and whether anybody judges what they make. */
const loadCastings = async (id: string, page: Tab) => {
  const subject = CAST_ON[page]
  if (subject === undefined) return { ok: true as const, lines: [], hasJudge: false }
  const castings = await auditionClient.castings(id, subject).newest()
  return castings.ok
    ? {
        ok: true as const,
        lines: castings.value.items,
        hasJudge: castings.value.judges[subject],
      }
    : { ok: false as const, why: castings.error.error }
}

/** The page that a game opens with when it has nothing for the one that was asked for. */
const standsFor = (page: Tab, moments: readonly Moment[]): Tab =>
  page === 'sounds' && !moments.some((one) => one.sound ?? one.narration) ? 'music' : page

const loadGame = async (id: string, page: Tab) => {
  // Asked together, as the page draws both at once.
  const [answer, asked] = await Promise.all([auditionClient.open(id), loadCastings(id, page)])
  if (!answer.ok) throw answer.status === 404 ? notFound() : new Error(answer.error.error)
  const game = answer.value
  const shown = standsFor(page, game.sheet?.moments ?? [])
  const castings = shown === page ? asked : await loadCastings(id, shown)
  if (!castings.ok) throw new Error(castings.why)
  const { lines, hasJudge } = castings
  if (game.game.may !== 'owns') return { game, lines, hasJudge, people: [] }
  const people = await auditionClient.people(id)
  if (!people.ok) throw new Error(people.error.error)
  return { game, lines, hasJudge, people: people.value.items }
}

const GamesScreen = ({
  games,
  role,
}: {
  readonly games: Awaited<ReturnType<typeof loadGames>>
  readonly role: Role
}) => {
  const router = useRouter()
  const navigate = useNavigate()
  return (
    <Games
      games={games}
      mayAdd={role === 'owner'}
      client={auditionClient}
      onOpen={(game) => void navigate({ to: '/audition/$game', params: { game } })}
      onChanged={() => router.invalidate()}
    />
  )
}

const teamMembers = async () => (await loadTeam()).members

/** What the address says: which tab, which moment, and the round when that stands in the place of a moment. */
const shown = z.object({
  tab: z.enum(['sounds', 'narration', 'music']).optional(),
  moment: z.string().max(64).optional(),
  round: z.string().max(64).optional(),
})
type Shown = z.infer<typeof shown>

/** Which page draws what the address asks for: a round is played among the sounds, wherever it was opened from. */
const pageOf = ({ tab = 'sounds', round }: Shown): Tab => (round === undefined ? tab : 'sounds')

/** The moment that is asked for, or else the first that is open. */
const momentOf = (
  moments: readonly Moment[],
  asked: string | undefined,
  isOpen: (moment: string) => boolean,
): Moment | undefined =>
  moments.find((one) => one.id === asked) ?? moments.find((one) => isOpen(one.id)) ?? moments[0]

const settledIn =
  (choices: Readonly<Record<string, { readonly settled: boolean }>>) =>
  (one: Moment): boolean =>
    choices[one.id]?.settled === true

type GameScreenProps = {
  readonly game: OpenGame
  readonly lines: readonly CastingLine[]
  readonly hasJudge: boolean
  readonly people: readonly GamePerson[]
  readonly shown: Shown
}

const GameScreen = ({ game, lines, hasJudge, people, shown: asked }: GameScreenProps) => {
  const { tab, moment, round } = asked
  const navigate = useNavigate()
  const { sheet } = game
  if (sheet === null) return <p className="aud-games">This game has sent no sheet yet.</p>
  const sounding = sheet.moments.filter((one) => one.sound !== undefined)
  const speaking = sheet.moments.filter((one) => one.narration !== undefined)
  const playing = sheet.moments.filter((one) => one.music !== undefined)
  const { id, may } = game.game
  const show = (search: Shown) =>
    void navigate({ to: '/audition/$game', params: { game: id }, search })
  const tabs: readonly TabCount[] = [
    { tab: 'sounds' as const, of: sounding, settled: settledIn(game.sounds) },
    { tab: 'narration' as const, of: speaking, settled: settledIn(game.scripts) },
    { tab: 'music' as const, of: playing, settled: settledIn(game.music) },
  ]
    .filter(({ of }) => of.length > 0)
    .map((one) => ({ tab: one.tab, settled: one.of.filter(one.settled).length, of: one.of.length }))
  const shared = {
    game,
    sheet,
    tabs,
    client: auditionClient,
    onTab: (to: Tab) => show({ tab: to, moment }),
    onRound: (from: string, to: string) => show({ tab, moment: from, round: to }),
    onGames: () => void navigate({ to: '/audition' }),
    access:
      may === 'owns' ? (
        <Access game={id} given={people} client={auditionClient} team={teamMembers} />
      ) : null,
  }

  const place = momentOf(playing, moment, (one) => !game.music[one]?.settled)
  const isPlayed =
    pageOf(asked) === 'music' || (round === undefined && sounding.length + speaking.length === 0)
  if (isPlayed && place !== undefined)
    return (
      <MusicPage
        key={id}
        {...shared}
        moment={place.id}
        castings={lines}
        hasJudge={hasJudge}
        onMoment={(to) => show({ tab: 'music', moment: to })}
      />
    )
  const line = momentOf(speaking, moment, (one) => !game.scripts[one]?.settled)
  const isSpoken = pageOf(asked) === 'narration' || (round === undefined && sounding.length === 0)
  if (isSpoken && line !== undefined)
    return (
      <NarrationPage
        key={id}
        {...shared}
        moment={line.id}
        onMoment={(to) => show({ tab: 'narration', moment: to })}
      />
    )
  const isWaiting = (one: string) => game.takes[one] !== undefined && !game.sounds[one]?.settled
  const sound = momentOf(sounding, moment, isWaiting)
  if (sound === undefined)
    return <p className="aud-games">This game has no moment to choose for.</p>
  return (
    <SoundsPage
      key={id}
      {...shared}
      moment={sound.id}
      castings={lines}
      hasJudge={hasJudge}
      round={round}
      onMoment={(to) => show({ moment: to })}
      onLeaveRound={() => show({ tab, moment })}
    />
  )
}

const gamesRoute = createRoute({
  getParentRoute: () => studioRoute,
  path: '/audition',
  staticData: { title: 'Audition' },
  loader: loadGames,
  component: function GamesRoute() {
    const { me } = gamesRoute.useRouteContext()
    return <GamesScreen games={gamesRoute.useLoaderData()} role={me.role} />
  },
})

const gameRoute = createRoute({
  getParentRoute: () => studioRoute,
  path: '/audition/$game',
  staticData: { title: 'Audition', ownHead: true },
  validateSearch: shown,
  // Each page reads the game anew, as the other one may have changed it.
  loaderDeps: ({ search }) => ({ page: pageOf(search) }),
  loader: ({ params, deps }) => loadGame(params.game, deps.page),
  // What is chosen lives in the page once it is open; reading the game again would only start it anew.
  staleTime: Infinity,
  gcTime: 0,
  component: function GameRoute() {
    return <GameScreen {...gameRoute.useLoaderData()} shown={gameRoute.useSearch()} />
  },
})

export const auditionRoutes = [gamesRoute, gameRoute] as const
