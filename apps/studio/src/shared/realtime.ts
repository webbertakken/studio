// The realtime socket carries invalidations only (architecture.md, Realtime); data travels over HTTP.

export const realtimeTopics = ['jobsChanged', 'workersChanged', 'reviewChanged'] as const

export type RealtimeTopic = (typeof realtimeTopics)[number]

export type RealtimeMessage =
  | { readonly type: 'hello' }
  | { readonly type: 'invalidate'; readonly topic: RealtimeTopic }

export const REALTIME_PATH = '/api/v1/realtime'

/** One WorkerConnections instance serves the whole studio: a small team fits one object. */
export const WORKER_CONNECTIONS_NAME = 'studio'
