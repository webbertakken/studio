// Home before the modules (information-architecture.md, Before the modules): one sentence until
// Make ships the work in focus.
import { useRoom } from '../../design/useRoom'

export const Home = () => {
  useRoom(null)
  return (
    <section className="empty" aria-labelledby="home-empty">
      <p className="type-headline" id="home-empty">
        Nothing made yet.
      </p>
    </section>
  )
}
