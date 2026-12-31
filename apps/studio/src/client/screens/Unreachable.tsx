// When the studio cannot answer: say so, open the page once it does, and offer to try at once.
import { type AnyRouter, type ErrorComponentProps, useRouter } from '@tanstack/react-router'
import { Bug } from 'lucide-react'
import { useEffect } from 'react'
import { Pill } from '../../design/controls'
import { openReport } from '../../modules/reports/client/reporting'
import { telemetry } from '../../shared/telemetry'
import { useTabName } from '../../shell/useTabName'
import { UNREACHABLE } from '../api'
import { signedIn } from '../session'
import { useBeat } from '../useRefresh'

/** How long a page that fails while the studio answers waits for its next try; each one takes the focus. */
const NEXT_TRY_MS = 60_000

/** The last try this page made by itself; kept here, because every try draws the page anew. */
let tried: { readonly href: string; readonly at: number } | undefined

/** Tries again once the studio answers; asking it draws nothing, so the page stands still until then. */
const tryOnceItAnswers = async (router: AnyRouter) => {
  try {
    await signedIn.askAgain()
  } catch {
    // Still away, as this page says already (callApi logged why).
    tried = undefined
    return
  }
  const { href } = router.state.location
  if (tried?.href === href && Date.now() - tried.at < NEXT_TRY_MS) return
  tried = { href, at: Date.now() }
  await router.invalidate()
}

export const Unreachable = ({ error }: ErrorComponentProps) => {
  const router = useRouter()
  useTabName('Not reached')
  useBeat(tryOnceItAnswers)
  useEffect(() => telemetry.degraded('client', 'a page could not be shown', { error }), [error])
  return (
    <main className="lone-page" id="main">
      <h1 className="type-headline">
        {error instanceof Error && error.message === UNREACHABLE.error
          ? 'The studio could not be reached.'
          : 'This page could not be shown.'}
      </h1>
      <div className="row-actions">
        <Pill variant="primary" onClick={() => void router.invalidate()}>
          Try again
        </Pill>
        <Pill icon={Bug} aria-haspopup="dialog" onClick={() => openReport('bug')}>
          Report a bug
        </Pill>
      </div>
    </main>
  )
}
