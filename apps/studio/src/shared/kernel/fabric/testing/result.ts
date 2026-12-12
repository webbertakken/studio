/**
 * A `Result`'s arms, in a test. A test unwraps the arm it expects through these instead of a
 * hand-written `if (!result.ok) throw` helper per file (dialect gate `result-unwrap-copy`), so a
 * failing test names what the other arm held.
 */

/** A success arm: what every `Result`-shaped answer (`Result`, `Decision`, a ruling) holds. */
type Succeeded<Value> = { readonly ok: true; readonly value: Value }

/** A failure arm, whatever it carries: a `violation`, a `reason`, an `error`. */
type Failed = { readonly ok: false }

/** What the unexpected arm held, for a failing test's message. */
function described(held: unknown): string {
  if (typeof held === 'string') return held
  if (held === undefined) return 'undefined'
  return JSON.stringify(held)
}

/** The result's value, in a test: throws, naming what the failure held, when it failed instead. */
export function expectOk<Value>(result: Succeeded<Value> | Failed): Value {
  if (result.ok) return result.value
  const { ok: _ok, ...failure } = result
  const held = 'violation' in failure ? failure.violation : failure
  throw new Error(`Expected an ok result, got ${described(held)}`)
}

/** The result's violation, in a test: throws, naming the value, when it succeeded instead. */
export function expectViolation<Violation>(
  result: { readonly ok: true } | { readonly ok: false; readonly violation: Violation },
): Violation {
  if (!result.ok) return result.violation
  const held = 'value' in result ? result.value : result
  throw new Error(`Expected a violation, got the value ${described(held)}`)
}
