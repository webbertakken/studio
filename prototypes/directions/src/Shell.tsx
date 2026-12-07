import {
  CheckCheck,
  Ellipsis,
  House,
  Images,
  ListOrdered,
  type LucideIcon,
  Puzzle,
  Search,
  Server,
  Settings,
  Sparkles,
} from 'lucide-react'
import type { ReactNode } from 'react'

import { apps, machines, me, reviewWaitingTotal } from './data'
import { href, options, type ScreenId, screens, useOption } from './options'
import { Avatar, QueuePill } from './parts'

type NavItem = { readonly id: ScreenId; readonly label: string; readonly icon: LucideIcon; readonly count?: number }

const primaryNav: ReadonlyArray<NavItem> = [
  { id: 'home', label: 'Home', icon: House },
  { id: 'make', label: 'Make', icon: Sparkles },
  { id: 'library', label: 'Library', icon: Images },
  { id: 'review', label: 'Review', icon: CheckCheck, count: reviewWaitingTotal },
  { id: 'jobs', label: 'Jobs', icon: ListOrdered },
]

const readyMachines = machines.filter((machine) => machine.state === 'ready' || machine.state === 'running').length

const settingsScreens: ReadonlyArray<ScreenId> = ['settings', 'machines', 'models']

const isCurrent = (item: ScreenId, screen: ScreenId) =>
  item === screen || (item === 'settings' && settingsScreens.includes(screen) && screen !== 'machines')

const NavLink = ({ item, screen, compact }: { item: NavItem; screen: ScreenId; compact?: boolean }) => {
  const option = useOption()
  const Icon = item.icon
  return (
    <a className={`nav-link${compact ? ' nav-link-compact' : ''}`} href={href(option, item.id)} aria-current={isCurrent(item.id, screen) ? 'page' : undefined}>
      <Icon className="nav-icon" aria-hidden="true" />
      <span className="nav-label">{item.label}</span>
      {item.count ? (
        <span className="nav-count" aria-label={`${item.count} waiting`}>
          {item.count}
        </span>
      ) : null}
    </a>
  )
}

const Brand = () => (
  <a className="brand" href={href(useOption(), 'home')}>
    <span className="brand-mark" aria-hidden="true" />
    <span className="brand-name">Studio</span>
  </a>
)

const MachinesStatus = ({ screen }: { screen: ScreenId }) => (
  <a className="machines-status" href={href(useOption(), 'machines')} aria-current={screen === 'machines' ? 'page' : undefined}>
    <Server className="nav-icon" aria-hidden="true" />
    <span className="nav-label">
      Machines <span className="machines-count">{readyMachines} of {machines.length} ready</span>
    </span>
  </a>
)

const AppGroup = () => (
  <div className="app-group" role="group" aria-labelledby="app-minis">
    <p className="app-group-name" id="app-minis">
      <Puzzle className="nav-icon" aria-hidden="true" />
      {apps[0]?.name}
    </p>
    {apps[0]?.entries.map((entry) => (
      <a key={entry} className="nav-link nav-link-app" href="#apps">
        <span className="nav-label">{entry}</span>
      </a>
    ))}
  </div>
)

const Rail = ({ screen }: { screen: ScreenId }) => (
  <nav className="rail" aria-label="Main">
    <Brand />
    <div className="rail-primary">
      {primaryNav.map((item) => (
        <NavLink key={item.id} item={item} screen={screen} />
      ))}
    </div>
    <AppGroup />
    <div className="rail-foot">
      <MachinesStatus screen={screen} />
      <NavLink item={{ id: 'settings', label: 'Settings', icon: Settings }} screen={screen} />
      <button type="button" className="profile">
        <Avatar person={me} />
        <span className="nav-label">{me.name}</span>
      </button>
    </div>
  </nav>
)

const CommandRail = ({ screen }: { screen: ScreenId }) => (
  <nav className="rail rail-compact" aria-label="Main">
    <Brand />
    {primaryNav.map((item) => (
      <NavLink key={item.id} item={item} screen={screen} compact />
    ))}
    <span className="rail-divider" aria-hidden="true" />
    <a className="nav-link nav-link-compact" href="#apps">
      <Puzzle className="nav-icon" aria-hidden="true" />
      <span className="nav-label">Minis</span>
    </a>
    <div className="rail-foot">
      <NavLink item={{ id: 'machines', label: 'Machines', icon: Server }} screen={screen} compact />
      <NavLink item={{ id: 'settings', label: 'Settings', icon: Settings }} screen={screen} compact />
    </div>
  </nav>
)

const TopNav = ({ screen }: { screen: ScreenId }) => (
  <header className="topnav">
    <Brand />
    <nav className="topnav-links" aria-label="Main">
      {primaryNav.map((item) => (
        <NavLink key={item.id} item={item} screen={screen} />
      ))}
      <a className="nav-link" href="#apps">
        <Puzzle className="nav-icon" aria-hidden="true" />
        <span className="nav-label">Minis</span>
      </a>
    </nav>
    <div className="topnav-end">
      <QueuePill />
      <MachinesStatus screen={screen} />
      <a className="icon-link" href={href(useOption(), 'settings')} aria-label="Settings" aria-current={isCurrent('settings', screen) ? 'page' : undefined}>
        <Settings className="nav-icon" aria-hidden="true" />
      </a>
      <button type="button" className="profile" aria-label="Webber, profile">
        <Avatar person={me} />
      </button>
    </div>
  </header>
)

const PageBar = ({ screen }: { screen: ScreenId }) => {
  const option = useOption()
  const title = screens.find((candidate) => candidate.id === screen)?.title ?? ''
  if (options[option].nav === 'command') {
    return (
      <header className="pagebar pagebar-command">
        <h1 className="pagebar-title">{title}</h1>
        <label className="command">
          <Sparkles className="command-icon" aria-hidden="true" />
          <span className="visually-hidden">{screen === 'make' ? 'Search' : 'Make something, or search'}</span>
          <input placeholder={screen === 'make' ? 'Search everything' : 'Make something, or search everything'} />
          <kbd>/</kbd>
        </label>
        <QueuePill />
      </header>
    )
  }
  return (
    <header className="pagebar">
      <h1 className={option === 'f' && screen === 'home' ? 'pagebar-title visually-hidden' : 'pagebar-title'}>{title}</h1>
      {options[option].nav === 'rail' ? (
        <div className="pagebar-end">
          <button type="button" className="search-button">
            <Search className="inline-icon" aria-hidden="true" />
            <span>Search</span>
            <kbd>/</kbd>
          </button>
          <QueuePill />
        </div>
      ) : null}
    </header>
  )
}

const BottomBar = ({ screen }: { screen: ScreenId }) => {
  const option = useOption()
  const items = primaryNav.filter((item) => item.id !== 'jobs')
  return (
    <nav className="bottombar" aria-label="Main">
      {items.map((item) => (
        <NavLink key={item.id} item={item} screen={screen} compact />
      ))}
      <a className="nav-link nav-link-compact" href={href(option, 'settings')} aria-current={['jobs', 'settings', 'machines', 'models'].includes(screen) ? 'page' : undefined}>
        <Ellipsis className="nav-icon" aria-hidden="true" />
        <span className="nav-label">More</span>
      </a>
    </nav>
  )
}

const PhoneBar = ({ screen }: { screen: ScreenId }) => (
  <header className="phonebar">
    <span className="brand-mark" aria-hidden="true" />
    <p className="phonebar-title">{screens.find((candidate) => candidate.id === screen)?.title}</p>
    <QueuePill />
  </header>
)

export const Shell = ({ screen, children }: { screen: ScreenId; children: ReactNode }) => {
  const option = useOption()
  const nav = options[option].nav
  return (
    <div className={`shell shell-${nav}`} data-screen={screen}>
      {nav === 'rail' ? <Rail screen={screen} /> : null}
      {nav === 'command' ? <CommandRail screen={screen} /> : null}
      {nav === 'top' ? <TopNav screen={screen} /> : null}
      <PhoneBar screen={screen} />
      <main className="main" id="main">
        <PageBar screen={screen} />
        <div className="page">{children}</div>
      </main>
      <BottomBar screen={screen} />
    </div>
  )
}
