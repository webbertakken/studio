// When the studio cannot answer: say so, and offer to try again.
import { useRouter } from '@tanstack/react-router'
import { Pill } from '../../design/controls'

export const Unreachable = () => {
  const router = useRouter()
  return (
    <main className="lone-page" id="main">
      <h1 className="type-headline">The studio could not be reached.</h1>
      <Pill variant="primary" onClick={() => void router.invalidate()}>
        Try again
      </Pill>
    </main>
  )
}
