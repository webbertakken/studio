// The app's routes. Signed-in pages sit under the studio layout, which draws the shell; signed-out
// visitors are sent to sign in (information-architecture.md, Sign in).
import {
  createRootRoute,
  createRoute,
  createRouter,
  notFound,
  Outlet,
  redirect,
  useNavigate,
  useRouter,
} from '@tanstack/react-router'
import { useCallback } from 'react'
import { z } from 'zod'
import { Apps } from '../modules/apps/client/Apps'
import { appsApi, loadApps } from '../modules/apps/client/appsApi'
import { AppScreen, StoreScreen } from '../modules/apps/client/appScreens'
import { BrainstormCanvas, BrainstormList } from '../modules/brainstorm/client/Brainstorm'
import { createBrainstormApi } from '../modules/brainstorm/client/brainstormApi'
import { useWarmPictures } from '../modules/brainstorm/client/useWarmPictures'
import { shownViewOf } from '../modules/brainstorm/client/views'
import {
  generationApi,
  loadJobs,
  loadMachines,
  loadModelRoles,
  setRoleDefault,
} from '../modules/generation/client/generationApi'
import { Jobs } from '../modules/generation/client/Jobs'
import { Machines } from '../modules/generation/client/Machines'
import { Models } from '../modules/generation/client/Models'
import { KeysAndCaps, loadProviders, setCap } from '../modules/hosted/client/KeysAndCaps'
import { Library } from '../modules/library/client/Library'
import { librarySearch, loadLibrary } from '../modules/library/client/libraryApi'
import { useCompositeLanded } from '../modules/make/client/editing/useCompositeLanded'
import { loadMake, MakeScreen } from '../modules/make/client/MakeScreen'
import { playgroundApi } from '../modules/make/client/playgroundApi'
import { isRunning } from '../modules/make/client/thread'
import { Review } from '../modules/review/client/Review'
import { loadQueues, reviewApi } from '../modules/review/client/reviewApi'
import { Agents, agentsApi, loadAgents } from '../modules/team/client/Agents'
import { Team } from '../modules/team/client/Team'
import { loadTeam, teamApi } from '../modules/team/client/teamApi'
import { inviteGreetingSchema } from '../shared/team'
import { Shell } from '../shell/Shell'
import { ToastProvider } from '../shell/toasts'
import { callApi } from './api'
import { Profile } from './Profile'
import { Home } from './screens/Home'
import { loadHome } from './screens/homeData'
import { Invite } from './screens/Invite'
import { More } from './screens/More'
import { NotFound } from './screens/NotFound'
import { SettingsNav } from './screens/SettingsNav'
import { SignIn } from './screens/SignIn'
import { Unreachable } from './screens/Unreachable'
import { loadMe, loadSignInMethods } from './session'
import { useNow } from './time'
import { REFRESH_INTERVAL_MS, useRefresh } from './useRefresh'

/** Home and Make read again this often when nothing of the maker's is running. */
const HOME_REFRESH_MS = 30_000

const rootRoute = createRootRoute({
  beforeLoad: async () => ({ me: await loadMe() }),
  component: Outlet,
  notFoundComponent: NotFound,
  errorComponent: Unreachable,
})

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

const studioRoute = createRoute({
  getParentRoute: () => rootRoute,
  id: 'studio',
  beforeLoad: ({ context, location }) => {
    if (!context.me) throw redirect({ to: '/sign-in', replace: location.pathname === '/' })
    return { me: context.me }
  },
  // The apps the shell lists change rarely: read once, again after a change in Settings.
  loader: async () => ({ apps: await loadApps() }),
  staleTime: Infinity,
  component: function StudioLayout() {
    const { me } = studioRoute.useRouteContext()
    const { apps } = studioRoute.useLoaderData()
    return (
      <ToastProvider>
        <Shell profile={<Profile me={me} />} apps={apps}>
          <Outlet />
        </Shell>
      </ToastProvider>
    )
  },
})

const homeRoute = createRoute({
  getParentRoute: () => studioRoute,
  path: '/',
  staticData: { title: 'Home', titleHidden: true },
  loader: ({ context }) => loadHome(context.me.role === 'owner'),
  component: function HomeRoute() {
    const router = useRouter()
    const data = homeRoute.useLoaderData()
    useRefresh(isRunning(data.images) ? REFRESH_INTERVAL_MS : HOME_REFRESH_MS)
    const reload = useCallback(() => router.invalidate(), [router])
    useCompositeLanded(data.images, playgroundApi, reload)
    return (
      <Home
        me={homeRoute.useRouteContext().me}
        {...data}
        api={playgroundApi}
        onStarted={reload}
        now={useNow()}
      />
    )
  },
})

const makeRoute = createRoute({
  getParentRoute: () => studioRoute,
  path: '/make',
  staticData: { title: 'Make' },
  validateSearch: z.object({
    v: z.string().max(64).optional(),
    mode: z.string().max(16).optional(),
  }),
  loaderDeps: ({ search }) => ({ mode: search.mode }),
  loader: ({ deps }) => loadMake(deps.mode),
  component: function MakeRoute() {
    const navigate = useNavigate()
    const search = makeRoute.useSearch()
    return (
      <MakeScreen
        data={makeRoute.useLoaderData()}
        chosenId={search.v}
        onMode={(mode) =>
          void navigate({
            to: '/make',
            search: (previous) => ({ ...previous, mode: mode === 'image' ? undefined : mode }),
          })
        }
        onPick={(imageId) =>
          void navigate({ to: '/make', search: (previous) => ({ ...previous, v: imageId }) })
        }
      />
    )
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
  validateSearch: librarySearch,
  loaderDeps: ({ search }) => ({ kind: search.kind, words: search.words }),
  loader: async ({ deps }) => {
    const [first, machines] = await Promise.all([loadLibrary(deps), loadMachines(false)])
    return { first, machines: machines.workers }
  },
  component: function LibraryRoute() {
    const navigate = useNavigate()
    const { first, machines } = libraryRoute.useLoaderData()
    const { item, kind, words } = libraryRoute.useSearch()
    return (
      <Library
        first={first}
        kind={kind}
        words={words}
        selected={item}
        machines={machines}
        onFilter={(next) => void navigate({ to: '/library', search: next, replace: true })}
        now={useNow()}
      />
    )
  },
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
  validateSearch: z.object({ resolved: z.boolean().optional() }),
  loaderDeps: ({ search }) => ({ resolved: search.resolved === true }),
  loader: async ({ deps }) => {
    const [jobs, machines] = await Promise.all([loadJobs(deps.resolved), loadMachines(false)])
    return { jobs, machines: machines.workers }
  },
  component: function JobsRoute() {
    const router = useRouter()
    const navigate = useNavigate()
    useRefresh()
    const { jobs, machines } = jobsRoute.useLoaderData()
    const showResolved = jobsRoute.useSearch().resolved === true
    return (
      <Jobs
        jobs={jobs}
        machines={machines}
        api={generationApi}
        onChanged={() => router.invalidate()}
        showResolved={showResolved}
        onShowResolved={(show) =>
          void navigate({ to: '/jobs', search: show ? { resolved: true } : {} })
        }
      />
    )
  },
})

const machinesRoute = createRoute({
  getParentRoute: () => studioRoute,
  path: '/machines',
  staticData: { title: 'Machines' },
  loader: ({ context }) => loadMachines(context.me.role === 'owner'),
  component: function MachinesRoute() {
    const router = useRouter()
    useRefresh()
    const { workers, joins } = machinesRoute.useLoaderData()
    return (
      <Machines
        owner={machinesRoute.useRouteContext().me.role === 'owner'}
        machines={workers}
        joins={joins}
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
          owner={modelsRoute.useRouteContext().me.role === 'owner'}
          defaults={modelsRoute.useLoaderData().defaults}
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

// A connected app's entry, full height in the shell (connected-apps.md, In the shell).
const appRoute = createRoute({
  getParentRoute: () => studioRoute,
  path: '/apps/$appId/$entryId/$',
  staticData: { bleed: true },
  loader: async ({ params, parentMatchPromise }) => {
    const { loaderData } = await parentMatchPromise
    const app = loaderData?.apps.find(
      (candidate) =>
        candidate.id === params.appId && candidate.status === 'approved' && candidate.installed,
    )
    const entry = app?.entries.find((candidate) => candidate.id === params.entryId)
    if (!app || !entry) throw notFound()
    return { app, entry, pageTitle: entry.label }
  },
  component: AppScreen,
})

const routeTree = rootRoute.addChildren([
  signInRoute,
  inviteRoute,
  studioRoute.addChildren([
    homeRoute,
    makeRoute,
    brainstormsRoute,
    brainstormRoute,
    libraryRoute,
    reviewRoute,
    moreRoute,
    settingsRoute,
    keysRoute,
    agentsRoute,
    jobsRoute,
    machinesRoute,
    modelsRoute,
    storeRoute,
    appRoute,
  ]),
])

export const createStudioRouter = () => createRouter({ routeTree, defaultPreload: 'intent' })

declare module '@tanstack/react-router' {
  interface Register {
    router: ReturnType<typeof createStudioRouter>
  }
}
