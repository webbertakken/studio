/**
 * A reason: why something was withdrawn (docs/specs/015-studio/agent-access.md#withdrawals-and-reasons).
 * Trimmed text of 1 to `REASON_MAX_LENGTH` characters; blank counts as none.
 */

import { REASON_MAX_LENGTH } from './constants'

export type ReasonRefusalCode = 'reasonRequired' | 'reasonInvalid' | 'reasonTooLong'

export type ReasonRead =
  | { readonly ok: true; readonly reason: string | null }
  | { readonly ok: false; readonly code: Exclude<ReasonRefusalCode, 'reasonRequired'> }

const REFUSALS: Record<ReasonRefusalCode, string> = {
  reasonRequired: 'A reason is required',
  reasonInvalid: 'A reason must be text',
  reasonTooLong: `A reason is at most ${REASON_MAX_LENGTH} characters`,
}

export const Reason = {
  /** A request's reason: none, trimmed text, or why it cannot be read. */
  read: (value: unknown): ReasonRead => {
    if (value === undefined || value === null) return { ok: true, reason: null }
    if (typeof value !== 'string') return { ok: false, code: 'reasonInvalid' }
    const trimmed = value.trim()
    if (trimmed.length === 0) return { ok: true, reason: null }
    if (trimmed.length > REASON_MAX_LENGTH) return { ok: false, code: 'reasonTooLong' }
    return { ok: true, reason: trimmed }
  },

  /** The body a refused reason answers with. */
  refusal: (
    code: ReasonRefusalCode,
  ): { readonly error: string; readonly code: ReasonRefusalCode } => ({
    error: REFUSALS[code],
    code,
  }),
} as const
