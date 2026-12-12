import { isPlainObject } from './kernel'

/** The `code` a system or network error carries (`ENOENT`, `EPERM`), or undefined when it has none. */
export const errorCode = (error: unknown): unknown =>
  isPlainObject(error) ? error.code : undefined

/** The `code` of the error that caused this one (a fetch failure's socket error), if any. */
export const causeCode = (error: unknown): unknown =>
  isPlainObject(error) ? errorCode(error.cause) : undefined
