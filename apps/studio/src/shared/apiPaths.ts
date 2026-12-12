// Where the API answers (public-api.md, Shape). Every module's routes live under the versioned base;
// only the studio-worker wire keeps the path every released worker speaks (DECISIONS.md, the split).

/** The public API's base path. */
export const API_V1 = '/api/v1'

/** The frozen studio-worker wire: registration, the job socket and job completion. */
export const WORKER_WIRE_BASE = '/graphics/api'

/** A module's API base, e.g. `moduleApi('playground')` is `/api/v1/playground`. */
export const moduleApi = (module: string): string => `${API_V1}/${module}`

/** The studio's public signing keys, for connected apps (connected-apps.md, Session handoff). */
export const JWKS_PATH = '/.well-known/jwks.json'
