// More, on phones (information-architecture.md, Navigation): every entry the bottom bar leaves
// out, and Sign out.
import { Link } from '@tanstack/react-router'
import { Pill } from '../../design/controls'
import { moreEntries } from '../../shell/navigation'
import { useSignOut } from '../Profile'

export const More = () => {
  const leave = useSignOut()
  return (
    <>
      <ul className="rows" aria-label="More">
        {moreEntries().map((entry) => {
          const Icon = entry.icon
          return (
            <li key={entry.id}>
              <Link to={entry.to} className="nav-link more-link">
                <Icon className="nav-icon" aria-hidden="true" />
                <span className="nav-label">{entry.label}</span>
              </Link>
            </li>
          )
        })}
      </ul>
      <Pill variant="quiet" onClick={() => void leave()}>
        Sign out
      </Pill>
    </>
  )
}
