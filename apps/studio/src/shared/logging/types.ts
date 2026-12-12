import { Codec, type Decoder } from '../kernel'

/** Log severity level */
export type LogLevel = 'info' | 'warn' | 'error'

/** A structured log entry for studio request logging */
export type LogEntry = {
  readonly timestamp: string
  readonly level: LogLevel
  readonly category: string
  readonly method: string
  readonly path: string
  readonly status: number
  readonly durationMs: number
  readonly target?: string | undefined
  readonly requestHeaders?: Record<string, string> | undefined
  readonly responseHeaders?: Record<string, string> | undefined
  readonly responseBodyPreview?: string | undefined
  readonly error?: string | undefined
  readonly metadata?: Record<string, unknown> | undefined
}

const headers = Codec.optional(Codec.record(Codec.string))

/** A log entry as the studio's log feed answers it. */
export const decodeLogEntry: Decoder<LogEntry> = Codec.object({
  timestamp: Codec.string,
  level: Codec.oneOf(['info', 'warn', 'error']),
  category: Codec.string,
  method: Codec.string,
  path: Codec.string,
  status: Codec.number,
  durationMs: Codec.number,
  target: Codec.optional(Codec.string),
  requestHeaders: headers,
  responseHeaders: headers,
  responseBodyPreview: Codec.optional(Codec.string),
  error: Codec.optional(Codec.string),
  metadata: Codec.optional(Codec.record(Codec.unknown)),
})
