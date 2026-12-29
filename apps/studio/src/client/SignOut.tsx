// Sign out, at the rail's foot and in More on phones. One that fails keeps the page and says that the reader is still
// signed in (information-architecture.md, What a press does).
import { useRouter } from '@tanstack/react-router'
import { useState } from 'react'
import { Pill } from '../design/controls'
import { signOut } from './session'

export const SignOut = () => {
  const router = useRouter()
  const [busy, setBusy] = useState(false)
  const [stayed, setStayed] = useState(false)
  const leave = async () => {
    setBusy(true)
    const left = await signOut()
    setBusy(false)
    setStayed(!left)
    if (!left) return
    await router.invalidate()
    await router.navigate({ to: '/sign-in' })
  }
  return (
    <>
      <Pill variant="quiet" disabled={busy} onClick={() => void leave()}>
        Sign out
      </Pill>
      {stayed ? (
        <p className="row-refusal type-label" role="alert">
          That did not work: you are still signed in. Try again.
        </p>
      ) : null}
    </>
  )
}
