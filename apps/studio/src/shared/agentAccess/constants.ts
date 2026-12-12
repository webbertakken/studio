/**
 * Agent access constants (docs/specs/015-studio/agent-access.md).
 * Shared by the studio Worker, the dashboard and the CLI.
 */

import { MINUTE_MS, DAY_MS } from '../kernel'

/** Prefix of an agent access token: the bearer credential, one hour. */
export const AGENT_ACCESS_TOKEN_PREFIX = 'msa_'
/** Prefix of an agent refresh token. */
export const AGENT_REFRESH_TOKEN_PREFIX = 'msr_'
/** Prefix of a sign-in request's device code. */
export const AGENT_DEVICE_CODE_PREFIX = 'msd_'

/**
 * How long an access token lasts.
 * Safe range 5 minutes to 12 hours (spec: one hour).
 */
export const AGENT_ACCESS_TTL_MS = 60 * MINUTE_MS
/**
 * How long a refresh token lasts after its last use.
 * Safe range 1 to 90 days (spec: 30 days).
 */
export const AGENT_REFRESH_TTL_MS = 30 * DAY_MS
/**
 * How long a sign-in request waits for approval.
 * Safe range 2 to 30 minutes (spec: ten minutes).
 */
export const AGENT_LOGIN_TTL_MS = 10 * MINUTE_MS
/**
 * How often the CLI polls a sign-in request: ten a minute, the rate limit per request.
 * Safe range 6 to 15 s (spec: six seconds).
 */
export const AGENT_LOGIN_POLL_INTERVAL_MS = 6_000
/**
 * The CLI refreshes an access token this close to its expiry.
 * Safe range 1 to 15 minutes (spec: five minutes).
 */
export const AGENT_REFRESH_MARGIN_MS = 5 * MINUTE_MS
/**
 * `lastUsedAt` is written at most this often.
 * Safe range 1 to 60 minutes (default).
 */
export const AGENT_LAST_USED_THROTTLE_MS = 5 * MINUTE_MS
/**
 * Sign-in requests older than this are deleted when a new one is created.
 * Safe range 1 to 7 days (default).
 */
export const AGENT_LOGIN_RETENTION_MS = DAY_MS

/** The label an agent token gets when the CLI is not given one. */
export const AGENT_DEFAULT_LABEL = 'agent-cli'
/**
 * Longest agent token label.
 * Safe range 16 to 80 (default).
 */
export const AGENT_LABEL_MAX = 40

/**
 * Longest reason, in characters, after trimming.
 * Safe range 200 to 2,000 (spec).
 */
export const REASON_MAX_LENGTH = 500

/**
 * Most audit entries one read answers.
 * Safe range 10 to 200 (spec: the latest 50).
 */
export const STUDIO_AUDIT_PAGE_MAX = 50

/**
 * Most photo sets an id-prefix lookup answers.
 * Safe range 5 to 20 (default).
 */
export const RESOLVE_MATCHES_MAX = 10
/**
 * Shortest id prefix the studio resolves.
 * Safe range 4 to 8 (spec).
 */
export const RESOLVE_PREFIX_MIN = 4
