// When the studio cannot answer: say so, open the page once it does, and offer to try at once.
import { type AnyRouter, useRouter } from '@tanstack/react-router'
import { Pill } from '../../design/controls'
import { useTabName } from '../../shell/useTabName'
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

export const Unreachable = () => {
  const router = useRouter()
  useTabName('Not reached')
  useBeat(tryOnceItAnswers)
  return (
    <main className="lone-page" id="main">
      <h1 className="type-headline">The studio could not be reached.</h1>
      <Pill variant="primary" onClick={() => void router.invalidate()}>
        Try again
      </Pill>
    </main>
  )
}
