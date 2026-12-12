// Send to review (information-architecture.md, Make and Library): one pill; once sent it says so.
import { Send } from 'lucide-react'
import { useState } from 'react'
import { Pill } from '../../../design/controls'
import { reviewApi } from './reviewApi'

export const SendToReview = ({
  asset,
  title,
  model,
  send = reviewApi.send,
}: {
  asset: string
  title: string
  model: string | null
  send?: typeof reviewApi.send
}) => {
  const [state, setState] = useState<'idle' | 'busy' | 'sent'>('idle')
  const [problem, setProblem] = useState<string | undefined>()
  if (state === 'sent') return <span className="quiet type-label">Waiting for review</span>
  return (
    <>
      <Pill
        icon={Send}
        variant="secondary"
        disabled={state === 'busy'}
        onClick={() => {
          setState('busy')
          void send(asset, title, model).then((result) => {
            setState(result.ok ? 'sent' : 'idle')
            setProblem(result.ok ? undefined : result.error.error)
            return undefined
          })
        }}
      >
        Send to review
      </Pill>
      {problem ? (
        <span className="row-refusal" role="alert">
          {problem}
        </span>
      ) : null}
    </>
  )
}
