import { createRoute, Link, notFound, useNavigate, useRouter } from '@tanstack/react-router'
import { useRef, useState } from 'react'
import { z } from 'zod'
import type { ApiResult } from '../../../client/api'
import { studioRoute } from '../../../client/studioRoute'
import { useRefresh } from '../../../client/useRefresh'
import type { Board, ShownLine } from '../../../shared/games/gamesApi'
import type { Role } from '../../../shared/roles'
import { loadTeam } from '../../team/client/teamApi'
import type { OpenedStop } from './GameLines'
import { gamesClient } from './gamesClient'
import { GamesPage } from './GamesPage'
import { GiveAccess } from './GiveAccess'
import './games.css'

/** The games' pages: all of them, one, and who may see them. The address names what stands open, so that a link shows it. */

/** How often a page asks what the agents did since (default). */
const ASK_AGAIN_MS = 10_000

const valueOf = <Value,>(answer: ApiResult<Value>): Value => {
  if (answer.ok) return answer.value
  throw answer.status === 404 ? notFound() : new Error(answer.error.error)
}

const openedStop = z.object({
  game: z.string().max(64).optional(),
  line: z.string().max(64).optional(),
  item: z.string().max(64).optional(),
  stop: z.string().max(64).optional(),
})
type Asked = z.infer<typeof openedStop>

/** What stands open as the page is read: the reading does not hang on it, so that opening a stop asks for nothing. */
const askedIn = ({ search }: { readonly search: unknown }): Asked =>
  openedStop.safeParse(search).data ?? {}

const openedOf = ({ game, line, item, stop }: Asked): OpenedStop | null =>
  game && line && item && stop ? { game, line, item, stop } : null

type ScreenProps = {
  readonly board: Board
  readonly names: Board
  readonly shown: string | null
  readonly asked: Asked
  readonly role: Role
}

/** The older items that were asked for on this page, by their line. */
type Older = Readonly<Record<string, Pick<ShownLine, 'items' | 'older'>>>

/** What the page read last goes before what it read of an item earlier; the newest stand first. */
const withOlder = (board: Board, older: Older): Board['games'] =>
  board.games.map((game) => ({
    ...game,
    lines: game.lines.map((line) => {
      const added = older[line.id]
      const items = new Map([...(added?.items ?? []), ...line.items].map((one) => [one.id, one]))
      return {
        ...line,
        items: [...items.values()].toSorted((one, other) => other.at.localeCompare(one.at)),
        older: added ? added.older : line.older,
      }
    }),
  }))

const Screen = ({ board, names, shown, asked, role }: ScreenProps) => {
  const router = useRouter()
  const navigate = useNavigate()
  const [older, setOlder] = useState<Older>({})
  const asking = useRef(false)
  useRefresh(ASK_AGAIN_MS)
  const show = (game: string | null) =>
    void (game === null
      ? navigate({ to: '/games' })
      : navigate({ to: '/games/$game', params: { game } }))
  const open = (stop: OpenedStop | null) =>
    void navigate({ to: '.', search: stop ?? {}, replace: true, resetScroll: false })
  const askOlder = async (game: string, line: ShownLine) => {
    if (line.older === null || asking.current) return
    asking.current = true
    const answer = await gamesClient.older(game, { line: line.id, ...line.older })
    asking.current = false
    if (!answer.ok) return
    setOlder((all) => ({
      ...all,
      [line.id]: {
        items: [...(all[line.id]?.items ?? []), ...answer.value.items],
        older: answer.value.older,
      },
    }))
  }
  return (
    <GamesPage
      games={shown === null ? board.games : withOlder(board, older)}
      names={names.games}
      shown={shown}
      opened={openedOf(asked)}
      client={gamesClient}
      access={
        role === 'owner' ? (
          <Link to="/games/access" className="text-link">
            Give access
          </Link>
        ) : null
      }
      onShow={show}
      onOpen={open}
      onHear={({ game, tab, moment }) =>
        void navigate({
          to: '/audition/$game',
          params: { game },
          search: { tab, ...(moment !== undefined && { moment }) },
        })
      }
      onOlder={(game, line) => void askOlder(game, line)}
      onChanged={() => router.invalidate()}
    />
  )
}

const allRoute = createRoute({
  getParentRoute: () => studioRoute,
  path: '/games',
  staticData: { title: 'Games' },
  validateSearch: openedStop,
  loader: async ({ location }) => valueOf(await gamesClient.board(askedIn(location))),
  component: function AllGames() {
    const board = allRoute.useLoaderData()
    const { me } = allRoute.useRouteContext()
    return (
      <Screen
        board={board}
        names={board}
        shown={null}
        asked={allRoute.useSearch()}
        role={me.role}
      />
    )
  },
})

const oneRoute = createRoute({
  getParentRoute: () => studioRoute,
  path: '/games/$game',
  staticData: { title: 'Games' },
  validateSearch: openedStop,
  loader: async ({ params, location }) => {
    const [game, every] = await Promise.all([
      gamesClient.game(params.game, askedIn(location)),
      gamesClient.board(),
    ])
    return { board: valueOf(game), names: valueOf(every) }
  },
  component: function OneGame() {
    const { board, names } = oneRoute.useLoaderData()
    const { game } = oneRoute.useParams()
    const { me } = oneRoute.useRouteContext()
    return (
      <Screen
        key={game}
        board={board}
        names={names}
        shown={game}
        asked={oneRoute.useSearch()}
        role={me.role}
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
      houses: valueOf(houses).items,
      members: team.members.filter((one) => one.role !== 'owner'),
    }
  },
  component: function AccessScreen() {
    const { houses, members } = accessRoute.useLoaderData()
    const router = useRouter()
    return (
      <GiveAccess
        houses={houses}
        members={members}
        client={gamesClient}
        onChanged={() => router.invalidate()}
      />
    )
  },
})

export const gamesRoutes = [allRoute, accessRoute, oneRoute] as const
