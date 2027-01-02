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
