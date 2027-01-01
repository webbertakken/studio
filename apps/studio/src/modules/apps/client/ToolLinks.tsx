// The tools of apps, each a press away (connected-apps.md, In the shell): a game's on its page, all of an app's in Apps.
import { Link } from '@tanstack/react-router'
import type { AppTool } from '../../../shared/apps'

export const ToolLinks = ({ of, tools }: { of: string; tools: ReadonlyArray<AppTool> }) =>
  tools.length === 0 ? null : (
    <nav className="tool-links" aria-label={`Tools of ${of}`}>
      {tools.map(({ appId, entryId, label }) => (
        <Link
          key={`${appId}/${entryId}`}
          to="/apps/$appId/$entryId/$"
          params={{ appId, entryId, _splat: '' }}
          className="pill"
          data-variant="secondary"
        >
          {label}
        </Link>
      ))}
    </nav>
  )
