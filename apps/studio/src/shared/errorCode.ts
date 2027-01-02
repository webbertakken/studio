import { isPlainObject } from './kernel'

/** The `code` a system or network error carries (`ENOENT`, `EPERM`), or undefined when it has none. */
export const errorCode = (error: unknown): unknown =>
  isPlainObject(error) ? error.code : undefined
