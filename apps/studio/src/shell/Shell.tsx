// The shell (information-architecture.md, Navigation): a slim rail on desktop; a top bar and a
// bottom bar on phones. The page title comes from the current route's static data.
import { Link, useMatches, useRouterState } from '@tanstack/react-router'
import { Ellipsis } from 'lucide-react'
import type { ReactNode } from 'react'
import { type NavEntry, moreEntries, phoneBarEntries, railEntries } from './navigation'

declare module '@tanstack/react-router' {
  interface StaticDataRouteOption {
    /** The page's name, in the page bar and the phone bar. */
    title?: string
    /** Home has no visible title: the work in focus is the title (information-architecture.md). */
    titleHidden?: boolean
  }
}

const usePageTitle = (): { title: string; hidden: boolean } => {
  const matches = useMatches()
  const titled = matches.findLast((match) => match.staticData.title !== undefined)
  return {
    title: titled?.staticData.title ?? 'Studio',
    hidden: titled?.staticData.titleHidden ?? false,
  }
}

const NavLink = ({ entry, compact }: { entry: NavEntry; compact?: boolean }) => {
  const Icon = entry.icon
  return (
    <Link
      to={entry.to}
      className={compact ? 'nav-link nav-link-compact' : 'nav-link'}
      activeOptions={{ exact: entry.to === '/' }}
    >
      <Icon className="nav-icon" aria-hidden="true" />
      <span className="nav-label">{entry.label}</span>
    </Link>
  )
}

const Brand = () => (
  <Link to="/" className="brand">
    <span className="brand-mark" aria-hidden="true" />
    <span className="brand-name">Studio</span>
  </Link>
)

const Rail = ({ profile }: { profile: ReactNode }) => (
  <nav className="rail" aria-label="Main">
    <Brand />
    <div className="rail-group">
      {railEntries('primary').map((entry) => (
        <NavLink key={entry.id} entry={entry} />
      ))}
    </div>
    <div className="rail-group rail-foot">
      {railEntries('foot').map((entry) => (
        <NavLink key={entry.id} entry={entry} />
      ))}
      {profile}
    </div>
  </nav>
)

const PhoneBar = ({ title }: { title: string }) => (
  <header className="phone-bar">
    <span className="brand-mark" aria-hidden="true" />
    <p className="phone-bar-title">{title}</p>
  </header>
)

const BottomBar = () => {
  const pathname = useRouterState({ select: (state) => state.location.pathname })
  // More stays current on every page it holds (information-architecture.md, Navigation).
  const inMore =
    pathname === '/more' || moreEntries().some((entry) => pathname.startsWith(entry.to))
  return (
    <nav className="bottom-bar" aria-label="Main">
      {phoneBarEntries().map((entry) => (
        <NavLink key={entry.id} entry={entry} compact />
      ))}
      {moreEntries().length > 0 ? (
        <Link
          to="/more"
          className="nav-link nav-link-compact"
          aria-current={inMore ? 'page' : undefined}
          activeProps={{}}
        >
          <Ellipsis className="nav-icon" aria-hidden="true" />
          <span className="nav-label">More</span>
        </Link>
      ) : null}
    </nav>
  )
}

export const Shell = ({ children, profile }: { children: ReactNode; profile?: ReactNode }) => {
  const { title, hidden } = usePageTitle()
  return (
    <div className="shell">
      <a className="skip-link" href="#main">
        Skip to the page
      </a>
      <Rail profile={profile} />
      <PhoneBar title={title} />
      <main className="main" id="main" tabIndex={-1}>
        <header className="page-bar">
          <h1 className={hidden ? 'visually-hidden' : 'type-headline'}>{title}</h1>
        </header>
        <div className="page">{children}</div>
      </main>
      <BottomBar />
    </div>
  )
}
