// The profile at the rail's foot: who is signed in, and Sign out.
import { type Me, personName } from '../shared/team'
import { SignOut } from './SignOut'

export const Profile = ({ me }: { me: Me }) => (
  <details className="profile">
    <summary className="nav-link">
      <span className="avatar" aria-hidden="true">
        {personName(me).slice(0, 1).toUpperCase()}
      </span>
      <span className="nav-label">{personName(me)}</span>
    </summary>
    <div className="profile-menu">
      <p className="quiet type-label">{me.email}</p>
      <SignOut />
    </div>
  </details>
)
