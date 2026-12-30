// Settings holds Team, Keys and caps, Agents, Machines, Models and Apps (information-architecture.md):
// one row of links across its pages.
import { Link } from '@tanstack/react-router'

const pages = [
  { to: '/settings', label: 'Team and apps' },
  { to: '/settings/keys', label: 'Keys and caps' },
  { to: '/agents', label: 'Agents' },
  { to: '/models', label: 'Models' },
  { to: '/machines', label: 'Machines' },
] as const

export const SettingsNav = () => (
  <nav className="settings-nav" aria-label="Settings">
    {pages.map((page) => (
      <Link
        key={page.to}
        to={page.to}
        className="chip"
        activeOptions={{ exact: page.to === '/settings', includeSearch: false }}
        activeProps={{ 'aria-current': 'page' }}
      >
        {page.label}
      </Link>
    ))}
  </nav>
)
