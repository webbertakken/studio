import { describeUnknown } from './describeUnknown'

/**
 * Ends an exhaustive `switch` (or `if` chain). The parameter is `never`, so a case the code does not
 * handle is a compile error at the call; and when data the types rule out arrives at runtime (a
 * stale client, a corrupt snapshot), it throws an error that names the value instead of letting
 * the function fall through to `undefined`.
 */
export function unreachable(value: never): never {
  throw new Error(`Unhandled value: ${describeUnknown(value)}`)
}
