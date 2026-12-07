// Home before the modules (information-architecture.md, Before the modules): one sentence until
// Make ships the work in focus, and the owner's one action.
import { Link } from '@tanstack/react-router'
import { useRoom } from '../../design/useRoom'
import type { Me } from '../../shared/team'

export const Home = ({ me }: { me: Me }) => {
  useRoom(null)
  return (
    <section className="empty" aria-labelledby="home-empty">
      <p className="type-headline" id="home-empty">
        Nothing made yet.
      </p>
      {me.role === 'owner' ? (
        <Link className="pill" data-variant="primary" to="/settings">
          Invite your team
        </Link>
      ) : null}
    </section>
  )
}
