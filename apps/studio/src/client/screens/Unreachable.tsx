// When the studio cannot answer: say so, try again on a beat, and offer to at once.
import { type AnyRouter, useRouter } from '@tanstack/react-router'
import { Pill } from '../../design/controls'
import { useTabName } from '../../shell/useTabName'
import { useBeat } from '../useRefresh'

const readEverything = (router: AnyRouter) => router.invalidate()

export const Unreachable = () => {
  const router = useRouter()
  useTabName('Not reached')
  useBeat(readEverything)
  return (
    <main className="lone-page" id="main">
      <h1 className="type-headline">The studio could not be reached.</h1>
      <Pill variant="primary" onClick={() => void router.invalidate()}>
        Try again
      </Pill>
    </main>
  )
}
