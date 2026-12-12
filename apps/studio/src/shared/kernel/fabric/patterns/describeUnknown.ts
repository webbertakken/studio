/**
 * Turning an unknown value into a readable string.
 *
 * Every error path in the codebase ends up needing this: a `catch` binds
 * `unknown`, a rejection reason is `any`, a wire field is `unknown` until it is
 * parsed. The obvious `String(value)` reduces a plain object to
 * `[object Object]`, which is exactly the case where the message was needed.
 * `describeUnknown` keeps the object; `messageOf` reads just the message.
 */

import { isPlainObject } from '../codec/Decoder'

/**
 * `true` for anything that carries a `name` and a `message` — real `Error`s,
 * `DOMException`s, and the structurally-similar objects that cross a worker or
 * postMessage boundary and arrive without their prototype.
 */
export function isErrorLike(value: unknown): value is { name: string; message: string } {
  if (value instanceof Error) return true
  if (typeof DOMException !== 'undefined' && value instanceof DOMException) return true
  return isPlainObject(value) && typeof value.name === 'string' && typeof value.message === 'string'
}

/**
 * Describe an arbitrary value for a log line or an error message.
 *
 * Guaranteed never to produce `[object Object]`: error-likes become
 * `name: message`, other objects are JSON-serialised (falling back to a list of
 * their keys when they are circular), and primitives pass through.
 */
export function describeUnknown(value: unknown): string {
  if (value === null) return 'null'
  if (value === undefined) return 'undefined'
  if (typeof value === 'string') return value
  if (isErrorLike(value)) return `${value.name}: ${value.message}`
  if (typeof value === 'object') {
    try {
      return JSON.stringify(value)
    } catch {
      // Circular or otherwise non-serialisable: describe it by its keys, which
      // stays more useful than a bare `[object Object]`.
      return `[unserialisable object: ${Object.keys(value).join(', ')}]`
    }
  }
  // Symbols throw on implicit conversion and functions stringify to their whole
  // source, so neither goes through `String()`.
  if (typeof value === 'symbol') return value.toString()
  if (typeof value === 'function') return `[function ${value.name || 'anonymous'}]`
  // Only a number, a bigint or a boolean can still be here, and `String` is
  // exactly right for all three. Naming them keeps that provable rather than
  // implied by everything above.
  if (typeof value === 'number' || typeof value === 'bigint' || typeof value === 'boolean') {
    return String(value)
  }
  return `[${typeof value}]`
}

/**
 * The message of a caught value, for when only the message is wanted.
 *
 * Differs from `describeUnknown` only for error-likes, where it drops the
 * `name:` prefix — `'boom'` rather than `'Error: boom'`.
 *
 * With a `fallback`, the text is meant for a person (a toast, a response
 * body): anything that is not an error-like, or one with a blank message,
 * reads as the fallback instead of being described.
 */
export function messageOf(value: unknown, fallback?: string): string {
  if (fallback === undefined) return isErrorLike(value) ? value.message : describeUnknown(value)
  return isErrorLike(value) && value.message.trim() !== '' ? value.message : fallback
}
