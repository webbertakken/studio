// A run that failed, on its stage (information-architecture.md, States): why in a few words, and what the machine said
// itself one press further.
import { StateWord } from '../../../design/controls'
import { failureWords } from '../../generation/client/failureWords'

export const RunFailed = ({
  error,
  className = 'stage-art stage-empty',
}: {
  error: string | null
  className?: string
}) => (
  <div className={className}>
    <output>
      <StateWord state="failed">Failed: {failureWords(error)}</StateWord>
    </output>
    {error ? (
      <details className="long-words">
        <summary className="text-link type-label">What the machine said</summary>
        <p className="quiet type-label">{error}</p>
      </details>
    ) : null}
  </div>
)
