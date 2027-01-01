// The app's routes. Signed-in pages sit under the studio layout, which draws the shell; signed-out
// visitors are sent to sign in (information-architecture.md, Sign in).
import {
  createRoute,
  createRouter,
  notFound,
  redirect,
  useNavigate,
  useRouter,
} from '@tanstack/react-router'
import { useState } from 'react'
import { z } from 'zod'
import { Apps } from '../modules/apps/client/Apps'
import { appsApi } from '../modules/apps/client/appsApi'
import { AppScreen, StoreScreen } from '../modules/apps/client/appScreens'
import { auditionRoutes } from '../modules/audition/client/routes'
import { BrainstormCanvas, BrainstormList } from '../modules/brainstorm/client/Brainstorm'
import { createBrainstormApi } from '../modules/brainstorm/client/brainstormApi'
import { useWarmPictures } from '../modules/brainstorm/client/useWarmPictures'
import { shownViewOf } from '../modules/brainstorm/client/views'
import { gamesRoutes } from '../modules/games/client/routes'
import { benchmarksLinkRoute, benchmarksRoute } from '../modules/generation/client/benchmarks/route'
import {
  generationApi,
  loadJobs,
  loadMachines,
  loadMachinesPage,
  loadModelRoles,
  readOlderJobs,
  setRoleDefault,
} from '../modules/generation/client/generationApi'
import { Jobs } from '../modules/generation/client/Jobs'
import { jobsSearch } from '../modules/generation/client/jobsView'
import { Machines } from '../modules/generation/client/Machines'
import { Models } from '../modules/generation/client/Models'
import { KeysAndCaps, loadProviders, setCap } from '../modules/hosted/client/KeysAndCaps'
import {
  exploreReads,
  ExploreScreen,
  libraryReads,
  LibraryScreen,
} from '../modules/library/client/screens'
import { type MakeSearch, makeSearch } from '../modules/make/client/address'
import { loadMake, MakeScreen, takeWordsOf } from '../modules/make/client/MakeScreen'
import { playgroundApi } from '../modules/make/client/playgroundApi'
import { reportsRoute } from '../modules/reports/client/route'
import { Review } from '../modules/review/client/Review'
import { loadQueues, reviewApi } from '../modules/review/client/reviewApi'
import { Agents, agentsApi, loadAgents } from '../modules/team/client/Agents'
import { Team } from '../modules/team/client/Team'
import { loadTeam, teamApi } from '../modules/team/client/teamApi'
import { inviteGreetingSchema } from '../shared/team'
import { callApi } from './api'
import { Invite } from './screens/Invite'
import { MakeStart } from './screens/MakeStart'
import { loadMakeStart } from './screens/makeStartData'
import { More } from './screens/More'
import { SettingsNav } from './screens/SettingsNav'
import { SignIn } from './screens/SignIn'
import { loadSignInMethods, pageReads, signedIn } from './session'
import { rootRoute, studioRoute } from './studioRoute'
import { useNow } from './time'
import { useRefresh } from './useRefresh'

const signInRoute = createRoute({
  getParentRoute: () => rootRoute,
  path: '/sign-in',
  validateSearch: z.object({ error: z.string().optional() }),
  beforeLoad: ({ context }) => {
    if (context.me) throw redirect({ to: '/' })
  },
  loader: loadSignInMethods,
  component: function SignInRoute() {
    return <SignIn error={signInRoute.useSearch().error} methods={signInRoute.useLoaderData()} />
  },
})

const inviteRoute = createRoute({
  getParentRoute: () => rootRoute,
  path: '/invite/$token',
  loader: async ({ params }) => {
    const [result, methods] = await Promise.all([
      callApi(`/invites/by-token/${encodeURIComponent(params.token)}`, inviteGreetingSchema),
      loadSignInMethods(),
    ])
    if (result.ok) return { greeting: result.value, methods }
    if (result.status === 404) return { greeting: undefined, methods }
    throw new Error(result.error.error)
  },
  component: function InviteRoute() {
    const { greeting, methods } = inviteRoute.useLoaderData()
    return <Invite greeting={greeting} methods={methods} />
  },
})

/** What the start page reads, unless something is open or another mode is asked. */
const startsNew = ({ v, mode }: MakeSearch): boolean =>
  v === undefined && (mode === undefined || mode === 'image')

const makeRoute = createRoute({
  getParentRoute: () => studioRoute,
  path: '/',
  staticData: { title: 'Make', titleHidden: true },
  validateSearch: makeSearch,
  loaderDeps: ({ search }) => ({ mode: search.mode, like: search.like }),
  // What is open is no dependency: a step to a work already read shows at once, and is read again behind it.
  loader: async ({ deps, location, context, preload }) => {
    const { like, ...asked } = makeSearch.parse(location.search)
    // The words are taken once, into the composer: from then on they are the maker's, and no address brings them back.
    if (like !== undefined) {
      if (!preload) await takeWordsOf(like)
      throw redirect({ to: '/', search: asked, replace: true })
    }
    const early = startsNew(asked) ? loadMakeStart(context.me) : undefined
    const make = await loadMake({ mode: deps.mode, chosenId: asked.v })
    // A mode that is not ready shows Image, and its start page with it.
    const showsStart = make.mode === 'image' && asked.v === undefined
    return { make, start: showsStart ? await (early ?? loadMakeStart(context.me)) : undefined }
  },
  component: function MakeRoute() {
    const router = useRouter()
    const navigate = useNavigate()
    const search = makeRoute.useSearch()
    const { me } = makeRoute.useRouteContext()
    const { make, start } = makeRoute.useLoaderData()
    // The way back from a work shows what the start page held, while it is read again.
    const [kept, setKept] = useState(start)
    if (start && start !== kept) setKept(start)
    const now = useNow()
    return (
      <MakeScreen
        data={make}
        chosenId={search.v}
        runId={search.run}
        onMode={(mode) =>
          void navigate({
            to: '/',
            search: ({ run: _left, ...previous }) => ({
              ...previous,
              mode: mode === 'image' ? undefined : mode,
            }),
          })
        }
        onPick={(imageId) =>
          void navigate({
            to: '/',
            search: (previous) => ({ ...previous, v: imageId }),
          })
        }
        onRun={(runId) =>
          void navigate({ to: '/', search: (previous) => ({ ...previous, run: runId }) })
        }
        onNew={() => void navigate({ to: '/', search: ({ mode }) => ({ mode }) })}
        start={
          <MakeStart
            me={me}
            images={make.images}
            data={start ?? kept}
            api={playgroundApi}
            onChanged={() => router.invalidate()}
            now={now}
          />
        }
      />
    )
  },
})

/** Links to Make from before it was the first page. */
const makeLinkRoute = createRoute({
  getParentRoute: () => studioRoute,
  path: '/make',
  validateSearch: makeSearch,
  beforeLoad: ({ search }) => {
    throw redirect({ to: '/', search, replace: true })
  },
})

const brainstormApi = createBrainstormApi()

const brainstormsRoute = createRoute({
  getParentRoute: () => studioRoute,
  path: '/brainstorm',
  staticData: { title: 'Brainstorm' },
  loader: () => brainstormApi.list(),
  component: function BrainstormsRoute() {
    const router = useRouter()
    const navigate = useNavigate()
    useWarmPictures(brainstormApi)
    return (
      <BrainstormList
        brainstorms={brainstormsRoute.useLoaderData()}
        api={brainstormApi}
        onOpen={(brainstorm) =>
          void navigate({
            to: '/brainstorm/$brainstormId',
            params: { brainstormId: brainstorm.id },
          })
        }
        onRemoved={() => router.invalidate()}
        now={useNow()}
      />
    )
  },
})

const brainstormRoute = createRoute({
  getParentRoute: () => studioRoute,
  path: '/brainstorm/$brainstormId',
  staticData: { title: 'Brainstorm' },
  validateSearch: z.object({
    q: z.string().max(64).optional(),
    view: z.string().max(16).optional(),
  }),
  loader: ({ params }) => brainstormApi.get(params.brainstormId),
  component: function BrainstormRoute() {
    const router = useRouter()
    const navigate = useNavigate()
    const detail = brainstormRoute.useLoaderData()
    const search = brainstormRoute.useSearch()
    useWarmPictures(brainstormApi)
    return (
      <BrainstormCanvas
        detail={detail}
        queryId={search.q ?? detail.focusQueryId}
        view={shownViewOf(search.view)}
        api={brainstormApi}
        onMove={(move) =>
          void navigate({
            to: '/brainstorm/$brainstormId',
            params: { brainstormId: detail.id },
            search: (previous) => ({ ...previous, ...move }),
          })
        }
        onDetailChanged={() => router.invalidate()}
      />
    )
  },
})

const reviewRoute = createRoute({
  getParentRoute: () => studioRoute,
  path: '/review',
  staticData: { title: 'Review' },
  validateSearch: z.object({ queue: z.string().max(64).optional() }),
  loaderDeps: ({ search }) => ({ queue: search.queue }),
  loader: async ({ deps }) => {
    const queues = await loadQueues()
    const queue =
      deps.queue ?? queues.find((each) => each.waiting > 0)?.id ?? queues[0]?.id ?? undefined
    if (!queue) return { queues, queue, first: undefined }
    const first = await reviewApi.next(queue, [])
    if (!first.ok) throw new Error(first.error.error)
    return { queues, queue, first: first.value }
  },
  component: function ReviewRoute() {
    const router = useRouter()
    const navigate = useNavigate()
    const { queues, queue, first } = reviewRoute.useLoaderData()
    return (
      <Review
        key={queue}
        queues={queues}
        queue={queue}
        first={first}
        onQueue={(next) => void navigate({ to: '/review', search: { queue: next } })}
        apps={studioRoute.useLoaderData().apps}
        api={reviewApi}
        onChanged={() => router.invalidate()}
      />
    )
  },
})

const libraryRoute = createRoute({
  getParentRoute: () => studioRoute,
  path: '/library',
  staticData: { title: 'Library' },
  ...libraryReads,
  component: () => (
    <LibraryScreen data={libraryRoute.useLoaderData()} search={libraryRoute.useSearch()} />
  ),
})

const exploreRoute = createRoute({
  getParentRoute: () => studioRoute,
  path: '/explore',
  staticData: { title: 'Explore' },
  ...exploreReads,
  component: () => (
    <ExploreScreen
      data={exploreRoute.useLoaderData()}
      search={exploreRoute.useSearch()}
      me={studioRoute.useRouteContext().me.id}
    />
  ),
})

const moreRoute = createRoute({
  getParentRoute: () => studioRoute,
  path: '/more',
  staticData: { title: 'More' },
  component: function MoreRoute() {
    return <More apps={studioRoute.useLoaderData().apps} />
  },
})

const settingsRoute = createRoute({
  getParentRoute: () => studioRoute,
  path: '/settings',
  staticData: { title: 'Settings' },
  loader: loadTeam,
  component: function SettingsRoute() {
    const router = useRouter()
    const { members, invites } = settingsRoute.useLoaderData()
    const { apps } = studioRoute.useLoaderData()
    const { me } = settingsRoute.useRouteContext()
    return (
      <>
        <SettingsNav />
        <Team
          me={me}
          members={members}
          invites={invites}
          api={teamApi}
          onChanged={() => router.invalidate()}
        />
        <Apps
          me={me}
          members={members}
          apps={apps}
          api={appsApi}
          onChanged={() => router.invalidate()}
        />
      </>
    )
  },
})

const keysRoute = createRoute({
  getParentRoute: () => studioRoute,
  path: '/settings/keys',
  staticData: { title: 'Keys and caps' },
  loader: loadProviders,
  component: function KeysRoute() {
    const router = useRouter()
    const { month, providers } = keysRoute.useLoaderData()
    return (
      <>
        <SettingsNav />
        <KeysAndCaps
          owner={keysRoute.useRouteContext().me.role === 'owner'}
          month={month}
          providers={providers}
          setCap={setCap}
          onChanged={() => router.invalidate()}
        />
      </>
    )
  },
})

// The CLI's sign-in links here with its code (cli/commands/auth.ts).
const agentsRoute = createRoute({
  getParentRoute: () => studioRoute,
  path: '/agents',
  staticData: { title: 'Agents' },
  validateSearch: z.object({ code: z.string().max(20).optional() }),
  loaderDeps: ({ search }) => ({ code: search.code }),
  loader: ({ deps }) => loadAgents(deps.code),
  component: function AgentsRoute() {
    const router = useRouter()
    useRefresh()
    const { logins, tokens, linked } = agentsRoute.useLoaderData()
    return (
      <>
        <SettingsNav />
        <Agents
          logins={logins}
          tokens={tokens}
          code={agentsRoute.useSearch().code}
          linked={linked}
          api={agentsApi}
          onChanged={() => router.invalidate()}
        />
      </>
    )
  },
})

const jobsRoute = createRoute({
  getParentRoute: () => studioRoute,
  path: '/jobs',
  staticData: { title: 'Jobs' },
  validateSearch: jobsSearch,
  // Not the view: either one draws the same jobs.
  loaderDeps: ({ search: { state, project, resolved } }) => ({ state, project, resolved }),
  loader: async ({ deps }) => {
    const [{ jobs, counts }, machines] = await Promise.all([loadJobs(deps), loadMachines(false)])
    return { jobs, counts, machines: machines.workers }
  },
  component: function JobsRoute() {
    const router = useRouter()
    const navigate = useNavigate()
    useRefresh()
    const { jobs, counts, machines } = jobsRoute.useLoaderData()
    const search = jobsRoute.useSearch()
    return (
      <Jobs
        jobs={jobs}
        counts={counts}
        machines={machines}
        api={generationApi}
        onChanged={() => router.invalidate()}
        readOlder={(offset) => readOlderJobs(search, offset)}
        search={search}
        onSearch={(next) => navigate({ to: '/jobs', search: next })}
      />
    )
  },
})

const machinesRoute = createRoute({
  getParentRoute: () => studioRoute,
  path: '/machines',
  staticData: { title: 'Machines' },
  loader: ({ context }) => loadMachinesPage(context.me.role === 'owner'),
  component: function MachinesRoute() {
    const router = useRouter()
    useRefresh()
    return (
      <Machines
        {...machinesRoute.useLoaderData()}
        owner={machinesRoute.useRouteContext().me.role === 'owner'}
        api={generationApi}
        onChanged={() => router.invalidate()}
      />
    )
  },
})

const modelsRoute = createRoute({
  getParentRoute: () => studioRoute,
  path: '/models',
  staticData: { title: 'Models' },
  loader: loadModelRoles,
  component: function ModelsRoute() {
    const router = useRouter()
    return (
      <>
        <SettingsNav />
        <Models
          {...modelsRoute.useLoaderData()}
          owner={modelsRoute.useRouteContext().me.role === 'owner'}
          setDefault={setRoleDefault}
          onChanged={() => router.invalidate()}
        />
      </>
    )
  },
})

// The app store (connected-apps.md, App store): the apps offered to the person, to install or remove.
const storeRoute = createRoute({
  getParentRoute: () => studioRoute,
  path: '/apps',
  staticData: { title: 'Apps' },
  component: StoreScreen,
})

/** Pages that stood in an app before the studio had them under the same name: links people kept lead there. */
const CAME_TO_THE_STUDIO: ReadonlySet<string> = new Set(['benchmarks'])

// A connected app's entry, full height in the shell (connected-apps.md, In the shell).
const appRoute = createRoute({
  getParentRoute: () => studioRoute,
  path: '/apps/$appId/$entryId/$',
  staticData: { bleed: true },
  loader: async ({ params, parentMatchPromise, location }) => {
    const { loaderData } = await parentMatchPromise
    const app = loaderData?.apps.find(
      (candidate) =>
        candidate.id === params.appId && candidate.status === 'approved' && candidate.installed,
    )
    const entry = app?.entries.find((candidate) => candidate.id === params.entryId)
    if (entry === undefined && CAME_TO_THE_STUDIO.has(params.entryId))
      throw redirect({ href: `/${params.entryId}${location.searchStr}`, replace: true })
    if (!app || !entry) throw notFound()
    return { app, entry, pageTitle: entry.label }
  },
  component: AppScreen,
})

const studioPages = studioRoute.addChildren([
  makeRoute,
  makeLinkRoute,
  brainstormsRoute,
  brainstormRoute,
  ...auditionRoutes,
  ...gamesRoutes,
  libraryRoute,
  exploreRoute,
  reviewRoute,
  moreRoute,
  settingsRoute,
  keysRoute,
  agentsRoute,
  jobsRoute,
  machinesRoute,
  modelsRoute,
  reportsRoute,
  benchmarksRoute,
  benchmarksLinkRoute,
  storeRoute,
  appRoute,
])

const routeTree = rootRoute.addChildren([signInRoute, inviteRoute, studioPages])

pageReads.keepSteady(studioPages.children ?? [])

export const createStudioRouter = () => {
  const router = createRouter({ routeTree, defaultPreload: 'intent' })
  signedIn.onChanged(() => void router.invalidate())
  return router
}

declare module '@tanstack/react-router' {
  interface Register {
    router: ReturnType<typeof createStudioRouter>
  }
}
