import '@fontsource-variable/mona-sans/wdth.css'
import 'virtual:room-tokens.css'
import '../design/base.css'
import '../design/controls.css'
import '../shell/shell.css'
import './screens/screens.css'
import '../modules/team/client/team.css'
import '../modules/apps/client/apps.css'
import '../modules/generation/client/generation.css'
import '../modules/make/client/make.css'
import '../modules/library/client/library.css'
import '../modules/brainstorm/client/brainstorm.css'
import '../modules/audition/client/audition.css'
import '../modules/audition/client/narration/narration.css'
import '../modules/audition/client/round/round.css'
import '../modules/audition/client/music/music.css'
import '../modules/audition/client/casting/casting.css'
import '../modules/review/client/review.css'
import '../modules/reports/client/reports.css'
import { RouterProvider } from '@tanstack/react-router'
import { StrictMode } from 'react'
import { createRoot } from 'react-dom/client'
import { ReportForm } from '../modules/reports/client/ReportForm'
import { keepSending } from '../modules/reports/client/reporting'
import { keepFocus } from '../shell/focusKeeper'
import { keepLastErrors } from './lastErrors'
import { createStudioRouter } from './router'

const container = document.getElementById('root')
if (!container) throw new Error('The page has no #root')

keepLastErrors(window)
keepFocus(document)
keepSending(window)

const router = createStudioRouter()

createRoot(container).render(
  <StrictMode>
    <RouterProvider router={router} />
    <ReportForm onReports={() => void router.navigate({ to: '/reports' })} />
  </StrictMode>,
)
