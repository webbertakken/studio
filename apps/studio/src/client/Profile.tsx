// The profile at the rail's foot: who is signed in, and Sign out.
import { useRouter } from '@tanstack/react-router'
import { Pill } from '../design/controls'
import { type Me, personName } from '../shared/team'
import { signOut } from './session'

export const useSignOut = () => {
  const router = useRouter()
  return async () => {
    await signOut()
    await router.invalidate()
    await router.navigate({ to: '/sign-in' })
  }
}

export const Profile = ({ me }: { me: Me }) => {
  const leave = useSignOut()
  return (
    <details className="profile">
      <summary className="nav-link">
        <span className="avatar" aria-hidden="true">
          {personName(me).slice(0, 1).toUpperCase()}
        </span>
        <span className="nav-label">{personName(me)}</span>
      </summary>
      <div className="profile-menu">
        <p className="quiet type-label">{me.email}</p>
        <Pill variant="quiet" onClick={() => void leave()}>
          Sign out
        </Pill>
      </div>
    </details>
  )
}
