/**
 * A hosted call (docs/specs/015-studio/hosted-models.md, "Calls"): one paid request to a hosted
 * provider, refused before sending or sent and settled, with its estimate and cost. The settings
 * page reads these as they are stored.
 */

import type { BenchMode } from '../types/bench'
import type { HostedProvider } from './providers'

export const HOSTED_CALL_STATUSES = ['refused', 'submitted', 'succeeded', 'failed'] as const
export type HostedCallStatus = (typeof HOSTED_CALL_STATUSES)[number]

/** Why a call was never sent. */
export const HOSTED_REFUSALS = ['no-key', 'cap-reached', 'invalid-request'] as const
export type HostedRefusal = (typeof HOSTED_REFUSALS)[number]

/** Why a sent call ended without a picture. */
export const HOSTED_FAILURES = [
  'provider-rejected',
  'unreachable',
  'provider-failed',
  'timed-out',
] as const
export type HostedFailure = (typeof HOSTED_FAILURES)[number]

export type HostedCall = {
  readonly id: string
  readonly provider: HostedProvider
  readonly modelId: string
  readonly endpoint: string
  readonly mode: BenchMode
  readonly gameId: string
  readonly requestedBy: string
  /** Whose the call is (`JobMaker.stored`), as a job keeps it; null on a row that keeps none. */
  readonly maker: string | null
  /** `{game}/{type}/{name}` the picture is stored under. */
  readonly assetName: string
  readonly status: HostedCallStatus
  readonly reason: HostedRefusal | HostedFailure | null
  readonly error: string | null
  readonly estimateMicroUsd: number
  /** Null exactly while the call is submitted. */
  readonly costMicroUsd: number | null
  /** The UTC calendar month the call counts in, `YYYY-MM`. */
  readonly month: string
  readonly taskId: string | null
  readonly pollingUrl: string | null
  /** Provider copies of the inputs, removed when the call settles (Replicate files). */
  readonly uploads: ReadonlyArray<string>
  readonly resultKey: string | null
  readonly createdAt: string
  readonly polledAt: string | null
  readonly settledAt: string | null
}

/** Longest provider message kept on a call. */
const HOSTED_ERROR_MAX = 500

export const trimError = (message: string): string =>
  message.length > HOSTED_ERROR_MAX ? `${message.slice(0, HOSTED_ERROR_MAX - 1)}…` : message
