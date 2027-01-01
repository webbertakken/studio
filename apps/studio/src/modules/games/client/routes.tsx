import { createRoute, Link, notFound, useNavigate, useRouter } from '@tanstack/react-router'
import { z } from 'zod'
import type { ApiResult } from '../../../client/api'
import { studioRoute } from '../../../client/studioRoute'
import { useRefresh } from '../../../client/useRefresh'
import type { Board } from '../../../shared/games/gamesApi'
import type { Role } from '../../../shared/roles'
import { loadTeam } from '../../team/client/teamApi'
import { FeedbackPage } from './FeedbackPage'
import type { OpenedStop } from './GameLines'
import { gamesClient } from './gamesClient'
import { GamesPage } from './GamesPage'
import { GiveAccess } from './GiveAccess'
import './games.css'

/** The games' pages: all of them, one, and who may see them. The address names what stands open, so that a link shows it. */

/** How often a page asks what the agents did since (default). */
const ASK_AGAIN_MS = 10_000
/** The studio hands out no more pages than this. */
const PAGES_MOST = 20

const valueOf = <Value,>(answer: ApiResult<Value>): Value => {
  if (answer.ok) return answer.value
  throw answer.status === 404 ? notFound() : new Error(answer.error.error)
}

const asked = z.object({
  game: z.string().max(64).optional(),
  line: z.string().max(64).optional(),
  item: z.string().max(64).optional(),
  stop: z.string().max(64).optional(),
  /** How many pages of older items stand on the page of a game. */
  pages: z.number().int().min(1).max(PAGES_MOST).optional(),
})
type Asked = z.infer<typeof asked>

/** What stands open as the page is read: the reading does not hang on it, so that opening a stop asks for nothing. */
const askedIn = ({ search }: { readonly search: unknown }): Asked =>
  asked.safeParse(search).data ?? {}

const openedOf = ({ game, line, item, stop }: Asked): OpenedStop | null =>
  game && line && item && stop ? { game, line, item, stop } : null

type ScreenProps = {
  readonly board: Board
  readonly shown: string | null
  readonly asked: Asked
  readonly role: Role
}

const Screen = ({ board, shown, asked: { pages, ...open }, role }: ScreenProps) => {
  const router = useRouter()
  const navigate = useNavigate()
  useRefresh(ASK_AGAIN_MS)
  const show = (game: string | null) =>
    void (game === null
      ? navigate({ to: '/games' })
      : navigate({ to: '/games/$game', params: { game } }))
  /** Another address of the same page: what stands open, or how far back it goes. */
  const change = (search: Asked) =>
    void navigate({ to: '.', search, replace: true, resetScroll: false })
  return (
    <GamesPage
      games={board.games}
      names={board.names}
      apps={studioRoute.useLoaderData().apps}
      shown={shown}
      opened={openedOf(open)}
      client={gamesClient}
      access={
        <nav className="gm-links" aria-label="About the games">
          <Link to="/games/feedback" className="text-link">
            Pending feedback
          </Link>
          {role === 'owner' ? (
            <Link to="/games/access" className="text-link">
              Give access
            </Link>
          ) : null}
        </nav>
      }
      onShow={show}
      onOpen={(stop) => change({ ...stop, pages })}
      onHear={({ game, tab, moment }) =>
        void navigate({
          to: '/audition/$game',
          params: { game },
          search: { tab, ...(moment !== undefined && { moment }) },
        })
      }
      onOlder={() => change({ ...open, pages: Math.min((pages ?? 1) + 1, PAGES_MOST) })}
      onChanged={() => router.invalidate()}
    />
  )
}

const allRoute = createRoute({
  getParentRoute: () => studioRoute,
  path: '/games',
  staticData: { title: 'Games' },
  validateSearch: asked,
  loader: async ({ location }) => valueOf(await gamesClient.board(askedIn(location))),
  component: function AllGames() {
    const board = allRoute.useLoaderData()
    const { me } = allRoute.useRouteContext()
    return <Screen board={board} shown={null} asked={allRoute.useSearch()} role={me.role} />
  },
})

const oneRoute = createRoute({
  getParentRoute: () => studioRoute,
  path: '/games/$game',
  staticData: { title: 'Games' },
  validateSearch: asked,
  loaderDeps: ({ search }) => ({ pages: search.pages }),
  loader: async ({ params, deps, location }) =>
    valueOf(await gamesClient.game(params.game, { ...askedIn(location), ...deps })),
  component: function OneGame() {
    const board = oneRoute.useLoaderData()
    const { game } = oneRoute.useParams()
    const { me } = oneRoute.useRouteContext()
    return (
      <Screen key={game} board={board} shown={game} asked={oneRoute.useSearch()} role={me.role} />
    )
  },
})

const feedbackRoute = createRoute({
  getParentRoute: () => studioRoute,
  path: '/games/feedback',
  staticData: { title: 'Pending feedback' },
  loader: async () => valueOf(await gamesClient.feedback()),
  component: function PendingFeedback() {
    const router = useRouter()
    useRefresh(ASK_AGAIN_MS)
    return (
      <FeedbackPage
        houses={feedbackRoute.useLoaderData().houses}
        client={gamesClient}
        onChanged={() => router.invalidate()}
      />
    )
  },
})

const accessRoute = createRoute({
  getParentRoute: () => studioRoute,
  path: '/games/access',
  staticData: { title: 'Access to games' },
  loader: async () => {
    const [houses, team] = await Promise.all([gamesClient.houses(), loadTeam()])
    return {
      ...valueOf(houses),
      members: team.members.filter((one) => one.role !== 'owner'),
    }
  },
  component: function AccessScreen() {
    const { items, sheets, members } = accessRoute.useLoaderData()
    const router = useRouter()
    return (
      <GiveAccess
        houses={items}
        sheets={sheets}
        members={members}
        client={gamesClient}
        onChanged={() => router.invalidate()}
      />
    )
  },
})

export const gamesRoutes = [allRoute, accessRoute, feedbackRoute, oneRoute] as const
