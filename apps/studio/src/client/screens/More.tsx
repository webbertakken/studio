// More, on phones (information-architecture.md, Navigation): every entry the bottom bar leaves
// out, and Sign out.
import { Link } from '@tanstack/react-router'
import { NewsMark } from '../../modules/reports/client/ReportEntry'
import type { AppView } from '../../shared/apps'
import { appNavGroups, moreEntries, REPORTS_ENTRY } from '../../shell/navigation'
import { AppGroup } from '../../shell/Shell'
import { SignOut } from '../SignOut'

export const More = ({ apps }: { apps: ReadonlyArray<AppView> }) => (
  <>
    <ul className="rows" aria-label="More">
      {moreEntries(apps).map((entry) => {
        const Icon = entry.icon
        return (
          <li key={entry.id}>
            <Link to={entry.to} className="nav-link more-link">
              <Icon className="nav-icon" aria-hidden="true" />
              <span className="nav-label">{entry.label}</span>
              {entry.id === REPORTS_ENTRY ? <NewsMark as="count" /> : null}
            </Link>
          </li>
        )
      })}
    </ul>
    {appNavGroups(apps).map((group) => (
      <AppGroup key={group.appId} group={group} compact />
    ))}
    <SignOut />
  </>
)
