import { Link } from '@tanstack/react-router'
import { Bug } from 'lucide-react'
import { Pill } from '../../design/controls'
import { openReport } from '../../modules/reports/client/reporting'
import { useTabName } from '../../shell/useTabName'

export const NotFound = () => {
  useTabName('Nothing here')
  return (
    <main className="lone-page" id="main">
      <h1 className="type-headline">There is nothing here.</h1>
      <Link className="text-link" to="/">
        Go home
      </Link>
      <Pill variant="quiet" icon={Bug} aria-haspopup="dialog" onClick={() => openReport('bug')}>
        Report a bug
      </Pill>
    </main>
  )
}
