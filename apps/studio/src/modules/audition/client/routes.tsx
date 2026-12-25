import { createRoute, notFound, useNavigate, useRouter } from '@tanstack/react-router'
import { z } from 'zod'
import { studioRoute } from '../../../client/studioRoute'
import type { GamePerson, OpenGame } from '../../../shared/audition/auditionApi'
import type { Role } from '../../../shared/roles'
import { loadTeam } from '../../team/client/teamApi'
import { Access } from './Access'
import { auditionClient } from './auditionClient'
import { Games } from './Games'
import { SoundsPage } from './SoundsPage'

/** Audition's two pages: the games, and one game at the moment its address names, so that a link opens what was seen. */

const loadGames = async () => {
  const answer = await auditionClient.games()
  if (!answer.ok) throw new Error(answer.error.error)
  return answer.value.items
}

const loadGame = async (id: string) => {
  const answer = await auditionClient.open(id)
  if (!answer.ok) throw answer.status === 404 ? notFound() : new Error(answer.error.error)
  const game = answer.value
  if (game.game.may !== 'owns') return { game, people: [] }
  const people = await auditionClient.people(id)
  if (!people.ok) throw new Error(people.error.error)
  return { game, people: people.value.items }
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

const GameScreen = ({
  game,
  people,
  moment,
  round,
}: {
  readonly game: OpenGame
  readonly people: readonly GamePerson[]
  readonly moment: string | undefined
  readonly round: string | undefined
}) => {
  const navigate = useNavigate()
  const { sheet } = game
  if (sheet === null) return <p className="aud-games">This game has sent no sheet yet.</p>
  const withSound = sheet.moments.filter((one) => one.sound !== undefined)
  const here =
    withSound.find((one) => one.id === moment) ??
    withSound.find((one) => game.takes[one.id] && !game.sounds[one.id]?.settled) ??
    withSound[0]
  if (here === undefined) return <p className="aud-games">This game has no moment with a sound.</p>
  const { id, may } = game.game
  const show = (search: { readonly moment: string; readonly round?: string }) =>
    void navigate({ to: '/audition/$game', params: { game: id }, search })
  return (
    <SoundsPage
      key={id}
      game={game}
      sheet={sheet}
      moment={here.id}
      client={auditionClient}
      round={round}
      onMoment={(to) => show({ moment: to })}
      onRound={(from, to) => show({ moment: from, round: to })}
      onGames={() => void navigate({ to: '/audition' })}
      access={
        may === 'owns' ? (
          <Access game={id} given={people} client={auditionClient} team={teamMembers} />
        ) : null
      }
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
  validateSearch: z.object({
    moment: z.string().max(64).optional(),
    round: z.string().max(64).optional(),
  }),
  loader: ({ params }) => loadGame(params.game),
  // What is chosen lives in the page once it is open; reading the game again would only start it anew.
  staleTime: Infinity,
  gcTime: 0,
  component: function GameRoute() {
    const { moment, round } = gameRoute.useSearch()
    return <GameScreen {...gameRoute.useLoaderData()} moment={moment} round={round} />
  },
})

export const auditionRoutes = [gamesRoute, gameRoute] as const
