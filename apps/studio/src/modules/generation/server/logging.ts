import { LogBuffer, type LogEntry, type LogLevel } from '../../../shared/logging'

const buffer = new LogBuffer(250)

type LogParams = {
  readonly level?: LogLevel | undefined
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

export function workerLog(params: LogParams): void {
  buffer.push({
    timestamp: new Date().toISOString(),
    ...params,
    level: params.level ?? (params.status >= 400 ? 'error' : 'info'),
  })
}

export function getWorkerLogs(): readonly LogEntry[] {
  return buffer.getAll()
}

export function clearWorkerLogs(): void {
  buffer.clear()
}
