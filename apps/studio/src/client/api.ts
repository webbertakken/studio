// The app's one way to the public API: every answer is validated with the schema both sides share.
import type { z } from 'zod'
import { type ApiErrorBody, isApiErrorBody } from '../shared/apiErrors'
import { type Decoder, describeDecodeFailure } from '../shared/kernel/fabric/codec/Decoder'
import { telemetry } from '../shared/telemetry'

export type ApiResult<Value> =
  | { readonly ok: true; readonly value: Value }
  | { readonly ok: false; readonly status: number; readonly error: ApiErrorBody }

export const UNREACHABLE: ApiErrorBody = {
  error: 'The studio could not be reached',
  code: 'unavailable',
}
const MALFORMED: ApiErrorBody = {
  error: 'The studio answered something unexpected',
  code: 'internal',
}

const send = async (path: string, init: RequestInit): Promise<Response | undefined> => {
  try {
    return await fetch(`/api/v1${path}`, {
      ...init,
      credentials: 'same-origin',
      // A string body is JSON; a form sets its own multipart type and boundary.
      headers: typeof init.body === 'string' ? { 'content-type': 'application/json' } : {},
    })
  } catch (error) {
    telemetry.transient('http', 'request failed', { path, error })
    return undefined
  }
}

const refusal = async (response: Response, path: string): Promise<ApiResult<never>> => {
  const body: unknown = await response.json().catch(() => undefined)
  if (isApiErrorBody(body)) return { ok: false, status: response.status, error: body }
  if (
    typeof body === 'object' &&
    body !== null &&
    'error' in body &&
    typeof body.error === 'string'
  )
    return { ok: false, status: response.status, error: { error: body.error, code: 'refused' } }
  telemetry.degraded('http', 'refusal without an error body', { path, status: response.status })
  return { ok: false, status: response.status, error: MALFORMED }
}

/** Calls a route that answers JSON and validates the answer. */
export const callApi = async <Schema extends z.ZodType>(
  path: string,
  schema: Schema,
  init: RequestInit = {},
): Promise<ApiResult<z.infer<Schema>>> => {
  const response = await send(path, init)
  if (!response) return { ok: false, status: 0, error: UNREACHABLE }
  if (!response.ok) return refusal(response, path)
  const parsed = schema.safeParse(await response.json().catch(() => undefined))
  if (parsed.success) return { ok: true, value: parsed.data }
  telemetry.incident('http', 'answer does not match its schema', {
    path,
    issues: parsed.error.issues.length,
  })
  return { ok: false, status: response.status, error: MALFORMED }
}

/** Calls a route that answers nothing worth reading (204 and the like). */
export const commandApi = async (path: string, init: RequestInit): Promise<ApiResult<null>> => {
  const response = await send(path, init)
  if (!response) return { ok: false, status: 0, error: UNREACHABLE }
  return response.ok ? { ok: true, value: null } : refusal(response, path)
}

export const jsonBody = (value: unknown): RequestInit => ({ body: JSON.stringify(value) })

/** Calls a module route whose answer the kernel decoders read (the ported modules' wire). */
export const callDecoded = async <Value>(
  path: string,
  decode: Decoder<Value>,
  init: RequestInit = {},
): Promise<ApiResult<Value>> => {
  const response = await send(path, init)
  if (!response) return { ok: false, status: 0, error: UNREACHABLE }
  if (!response.ok) return refusal(response, path)
  const decoded = decode(await response.json().catch(() => undefined))
  if (decoded.ok) return { ok: true, value: decoded.value }
  telemetry.incident('http', 'answer does not match its decoder', {
    path,
    violation: describeDecodeFailure(decoded.violation),
  })
  return { ok: false, status: response.status, error: MALFORMED }
}
