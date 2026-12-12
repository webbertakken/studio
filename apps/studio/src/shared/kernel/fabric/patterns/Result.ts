/**
 * A `Result<T, V>` is the outcome of testing an action against the rules: either
 * a success carrying a value `T`, or a failure carrying a rule violation `V`.
 *
 * Unlike `string | null`, `Result` makes success and failure distinguishable in
 * the type system, so a caller cannot accidentally treat a failure as success.
 * Rule methods return `Result`; the edge (command handler) renders the violation
 * to prose via each game's `describe` table only at the very last moment.
 */
import { isPlainObject } from '../codec/Decoder'
export type Result<T, V> =
  | { readonly ok: true; readonly value: T }
  | { readonly ok: false; readonly violation: V }

/** Construct a success result. */
export const ok = <T>(value: T): Result<T, never> => ({ ok: true, value })

/** Construct a failure result carrying a rule violation. */
export const fail = <V>(violation: V): Result<never, V> => ({ ok: false, violation })

/** Type guard: narrows a result to its success branch. */
export const isOk = <T, V>(result: Result<T, V>): result is { ok: true; value: T } => result.ok

/** Type guard: narrows a result to its failure branch. */
export const isFail = <T, V>(result: Result<T, V>): result is { ok: false; violation: V } =>
  !result.ok

/** Transform the success value, leaving a failure untouched. */
export const map = <T, U, V>(result: Result<T, V>, transform: (value: T) => U): Result<U, V> =>
  result.ok ? { ok: true, value: transform(result.value) } : result

/** Transform the violation, leaving a success untouched. */
export const mapViolation = <T, V, W>(
  result: Result<T, V>,
  transform: (violation: V) => W,
): Result<T, W> => (result.ok ? result : { ok: false, violation: transform(result.violation) })

/**
 * The success value, or a thrown `Error` naming `what` and the violation. For a value the code
 * itself spells (a constant, a registration), where a failure is a programming error found the
 * moment the module loads; input from outside handles the failure instead.
 */
export const valueOrThrow = <T, V>(result: Result<T, V>, what: string): T => {
  if (result.ok) return result.value
  const violation = result.violation
  const detail =
    isPlainObject(violation) && 'message' in violation
      ? String(violation.message)
      : String(violation)
  throw new Error(`${what}: ${detail}`)
}

/** FP-namespace bundle mirroring the free functions above. */
export const Result = {
  ok,
  fail,
  isOk,
  isFail,
  map,
  mapViolation,
  valueOrThrow,
} as const
