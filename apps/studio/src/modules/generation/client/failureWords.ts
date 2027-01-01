// Why a run failed, in a few words its maker can act on (information-architecture.md, States); what the machine said
// itself stays one press away.
const REASONS: ReadonlyArray<readonly [RegExp, string]> = [
  [/cancelled/i, 'it was cancelled'],
  [/out of (device )?memory|\boom\b|failed to allocate/i, 'the machine ran out of memory'],
  [/disconnect|lost its worker|job is unknown/i, 'the machine went away'],
  [/time[ds]?[ -]?out/i, 'it took too long'],
  [/moderat|safety|content policy/i, 'the provider refused it'],
  [/unavailable|overloaded|rate limit|too many requests/i, 'the service was down'],
]

const knownReason = (error: string | null): string | undefined =>
  REASONS.find(([pattern]) => pattern.test(error ?? ''))?.[1]

export const failureWords = (error: string | null): string =>
  knownReason(error) ?? 'it stopped before it was done'

/** The reason as a line of its own, where runs are looked after: a fault nobody has words for is told as it came. */
export const failureLine = (error: string): string => {
  const reason = knownReason(error)
  return reason === undefined ? error : reason.charAt(0).toUpperCase() + reason.slice(1)
}
