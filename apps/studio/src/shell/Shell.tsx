import { Link, useMatches, useRouterState } from '@tanstack/react-router'
import { Ellipsis } from 'lucide-react'
import { Fragment, type ReactNode } from 'react'
// The shell (information-architecture.md, Navigation): a slim rail on desktop; a top bar and a
// bottom bar on phones. The page title comes from the current route's static data.
import { NowPlayingBar } from '../design/audio/NowPlayingBar'
import { NewsMark, RailReport, ReportButton } from '../modules/reports/client/ReportEntry'
import type { AppView } from '../shared/apps'
import {
  type AppNavGroup,
  appNavGroups,
  isAppPath,
  type NavEntry,
  moreEntries,
  phoneBarEntries,
  railEntries,
  REPORTS_ENTRY,
} from './navigation'
import { useTabName } from './useTabName'

declare module '@tanstack/react-router' {
  interface StaticDataRouteOption {
    /** The page's name, in the page bar and the phone bar. */
    title?: string
    /** Make shows no title: its question or the work in focus is the title (information-architecture.md). */
    titleHidden?: boolean
    /** The page fills the room edge to edge: a connected app's frame. */
    bleed?: boolean
    /** The page fills the screen beside the navigation and brings its own heading. */
    ownHead?: boolean
  }
}

const loadedTitle = (data: unknown): string | undefined =>
  typeof data === 'object' &&
  data !== null &&
  'pageTitle' in data &&
  typeof data.pageTitle === 'string'
    ? data.pageTitle
    : undefined

const usePageTitle = (): { title: string | undefined; hidden: boolean } => {
  const matches = useMatches()
  // A connected app's entry names its page from what its route loaded (connected-apps.md).
  const loaded = matches.map((match) => loadedTitle(match.loaderData)).findLast(Boolean)
  if (loaded) return { title: loaded, hidden: false }
  const titled = matches.findLast((match) => match.staticData.title !== undefined)
  return {
    title: titled?.staticData.title,
    hidden: titled?.staticData.titleHidden ?? false,
  }
}

const NavLink = ({ entry, compact }: { entry: NavEntry; compact?: boolean }) => {
  const Icon = entry.icon
  return (
    <Link
      to={entry.to}
      className={compact ? 'nav-link nav-link-compact' : 'nav-link'}
      activeOptions={{ exact: entry.to === '/' || entry.exact === true, includeSearch: false }}
    >
      <Icon className="nav-icon" aria-hidden="true" />
      <span className="nav-label">{entry.label}</span>
      {entry.id === REPORTS_ENTRY ? <NewsMark as="count" /> : null}
    </Link>
  )
}

const Brand = () => (
  <Link to="/" className="brand">
    <span className="brand-mark" aria-hidden="true" />
    <span className="brand-name">Studio</span>
  </Link>
)

const AppIcon = ({ src }: { src: string }) => (
  <img className="app-icon" src={src} alt="" width={20} height={20} loading="lazy" />
)

/** One connected app: its name and icon, then its entries, grouped by their sections. */
export const AppGroup = ({ group, compact }: { group: AppNavGroup; compact?: boolean }) => (
  <div className="rail-group app-group">
    <p className="app-group-name type-label">
      <AppIcon src={group.icon} />
      {group.name}
    </p>
    {group.entries.map((entry, index) => (
      <Fragment key={entry.entryId}>
        {entry.section && entry.section !== group.entries[index - 1]?.section ? (
          <p className="app-group-section type-label quiet">{entry.section}</p>
        ) : null}
        <Link
          to="/apps/$appId/$entryId/$"
          params={{ appId: group.appId, entryId: entry.entryId, _splat: '' }}
          className={compact ? 'nav-link more-link' : 'nav-link'}
          activeOptions={{ exact: false }}
        >
          <span className="nav-label">{entry.label}</span>
        </Link>
      </Fragment>
    ))}
  </div>
)

const Rail = ({ profile, apps }: { profile: ReactNode; apps: ReadonlyArray<AppView> }) => (
  <nav className="rail" aria-label="Main">
    <Brand />
    <div className="rail-group">
      {railEntries('primary').map((entry) => (
        <NavLink key={entry.id} entry={entry} />
      ))}
    </div>
    {appNavGroups(apps).map((group) => (
      <AppGroup key={group.appId} group={group} />
    ))}
    <div className="rail-group rail-foot">
      {railEntries('foot', apps).map((entry) => (
        <NavLink key={entry.id} entry={entry} />
      ))}
      <RailReport />
      {profile}
    </div>
  </nav>
)

/** On a phone this bar stands in the place of the page bar, so it carries the page's heading. */
const PhoneBar = ({ title }: { title: string }) => (
  <header className="phone-bar">
    <span className="brand-mark" aria-hidden="true" />
    <h1 className="phone-bar-title">{title}</h1>
    <ReportButton />
  </header>
)

const BottomBar = ({ apps }: { apps: ReadonlyArray<AppView> }) => {
  const pathname = useRouterState({ select: (state) => state.location.pathname })
  // More stays current on every page it holds (information-architecture.md, Navigation).
  const inMore =
    pathname === '/more' ||
    isAppPath(pathname) ||
    moreEntries(apps).some((entry) => pathname.startsWith(entry.to))
  return (
    <nav className="bottom-bar" aria-label="Main">
      {phoneBarEntries().map((entry) => (
        <NavLink key={entry.id} entry={entry} compact />
      ))}
      {moreEntries(apps).length > 0 || appNavGroups(apps).length > 0 ? (
        <Link
          to="/more"
          className="nav-link nav-link-compact"
          aria-current={inMore ? 'page' : undefined}
          activeProps={{}}
        >
          <Ellipsis className="nav-icon" aria-hidden="true" />
          <span className="nav-label">More</span>
          <NewsMark as="dot" />
        </Link>
      ) : null}
    </nav>
  )
}

export const Shell = ({
  children,
  profile,
  apps = [],
}: {
  children: ReactNode
  profile?: ReactNode
  apps?: ReadonlyArray<AppView>
}) => {
  const { title: named, hidden } = usePageTitle()
  useTabName(named)
  const title = named ?? 'Studio'
  const bleed = useMatches({ select: (matches) => matches.some((match) => match.staticData.bleed) })
  const ownHead = useMatches({
    select: (matches) => matches.some((match) => match.staticData.ownHead),
  })
  return (
    <div className="shell">
      <a className="skip-link" href="#main">
        Skip to the page
      </a>
      <Rail profile={profile} apps={apps} />
      {ownHead ? null : <PhoneBar title={title} />}
      <main className="main" id="main" tabIndex={-1}>
        {ownHead ? null : (
          <header className="page-bar">
            <h1 className={hidden ? 'visually-hidden' : 'type-headline'}>{title}</h1>
          </header>
        )}
        <div className="page" data-bleed={bleed || ownHead || undefined}>
          {children}
        </div>
        <NowPlayingBar />
      </main>
      <BottomBar apps={apps} />
    </div>
  )
}
