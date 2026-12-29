// When the studio cannot answer: say so, and offer to try again.
import { useRouter } from '@tanstack/react-router'
import { Pill } from '../../design/controls'
import { useTabName } from '../../shell/useTabName'

export const Unreachable = () => {
  const router = useRouter()
  useTabName('Not reached')
  return (
    <main className="lone-page" id="main">
      <h1 className="type-headline">The studio could not be reached.</h1>
      <Pill variant="primary" onClick={() => void router.invalidate()}>
        Try again
      </Pill>
    </main>
  )
}
