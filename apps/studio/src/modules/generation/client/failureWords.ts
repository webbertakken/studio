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

export const failureWords = (error: string | null): string =>
  REASONS.find(([pattern]) => pattern.test(error ?? ''))?.[1] ?? 'it stopped before it was done'
