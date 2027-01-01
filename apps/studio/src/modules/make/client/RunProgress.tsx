// Where a run stands (information-architecture.md, States): it waits for a team machine, with how many others; or one
// has it, for how long, beside the time it usually takes. The time moves on by itself and is not announced.
import { lasting } from '../../../client/time'
import { StateWord } from '../../../design/controls'
import { Pace } from '../../../shared/types/pace'

export const RunProgress = ({
  startedAt,
  model,
  pace,
  now,
}: {
  /** When a machine took it (ISO); null while it waits for one. */
  startedAt: string | null
  /** The registry id of the model it runs. */
  model: string | null
  pace: Pace
  now: Date
}) => {
  const waiting = Pace.waitingWords(pace)
  const usual = Pace.words(pace, model)
  const beside =
    startedAt === null
      ? waiting
      : `For ${lasting(startedAt, now)}${usual === null ? '' : `, usually ${usual}`}`
  return (
    <>
      <output>
        {startedAt === null ? (
          <StateWord state="waiting">Waiting for a machine</StateWord>
        ) : (
          <StateWord state="running">On a machine</StateWord>
        )}
      </output>
      {beside === null ? null : <p className="quiet">{beside}.</p>}
    </>
  )
}
