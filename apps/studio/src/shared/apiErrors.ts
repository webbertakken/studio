// The public API's stable error codes (public-api.md, Shape): every refusal is { error, code }.

export const apiErrorCodes = [
  'already_member',
  'asset_not_found',
  'bad_asset',
  'bad_key',
  'conflict',
  'files_missing',
  'invalid_sheet',
  'delivery_not_found',
  'destination_not_found',
  'kind_not_accepted',
  'app_exists',
  'app_not_found',
  'app_not_allowed',
  'app_not_installed',
  'app_signature_invalid',
  'not_approved',
  'bad_origin',
  'bad_request',
  'forbidden',
  'gone',
  'internal',
  'invalid_manifest',
  'invite_not_found',
  'last_owner',
  'member_not_found',
  'members_only',
  'no_judge',
  'not_found',
  // A ported module's refusal without a stable code: its words are in `error`.
  'refused',
  'not_invited',
  'not_configured',
  'scope_missing',
  'signed_out',
  'unavailable',
] as const

export type ApiErrorCode = (typeof apiErrorCodes)[number]

export type ApiErrorBody = {
  readonly error: string
  readonly code: ApiErrorCode
  readonly scope?: string
}

export const isApiErrorBody = (value: unknown): value is ApiErrorBody =>
  typeof value === 'object' &&
  value !== null &&
  'code' in value &&
  'error' in value &&
  typeof value.error === 'string' &&
  apiErrorCodes.some((code) => code === value.code)
