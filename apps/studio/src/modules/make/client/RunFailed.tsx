// A run that failed, on its stage (information-architecture.md, States): why in a few words, Run again, and what the
// machine said itself one press further.
import { StateWord } from '../../../design/controls'
import { failureWords } from '../../generation/client/failureWords'
import { type Again, useRunAgain } from './RunAgain'

export const RunFailed = ({
  error,
  again,
  onChanged,
  className = 'stage-art stage-empty',
}: {
  error: string | null
  /** How it is run again; none when it cannot be. */
  again: Again | undefined
  /** Reads again what the press changed. */
  onChanged: () => Promise<void>
  className?: string
}) => {
  const { refusal, button } = useRunAgain(again, onChanged)
  return (
    <div className={className}>
      <output>
        <StateWord state="failed">Failed: {failureWords(error)}</StateWord>
      </output>
      {button}
      {refusal ? (
        <p className="row-refusal" role="alert">
          {refusal}
        </p>
      ) : null}
      {error ? (
        <details className="long-words">
          <summary className="text-link type-label">What the machine said</summary>
          <p className="quiet type-label">{error}</p>
        </details>
      ) : null}
    </div>
  )
}
