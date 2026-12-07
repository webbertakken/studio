import type { Context } from 'hono'
import type { ContentfulStatusCode } from 'hono/utils/http-status'
import type { ApiErrorBody, ApiErrorCode } from '../shared/apiErrors'
import type { Scope } from '../shared/scopes'

/** A refusal the API means to give: thrown anywhere in a route, answered as { error, code }. */
export class ApiRefusal extends Error {
  readonly status: ContentfulStatusCode
  readonly code: ApiErrorCode
  readonly scope: Scope | undefined

  constructor(status: ContentfulStatusCode, code: ApiErrorCode, message: string, scope?: Scope) {
    super(message)
    this.name = 'ApiRefusal'
    this.status = status
    this.code = code
    this.scope = scope
  }
}

export const refuse = (
  status: ContentfulStatusCode,
  code: ApiErrorCode,
  message: string,
  scope?: Scope,
): never => {
  throw new ApiRefusal(status, code, message, scope)
}

/** A transient failure says when to come back (public-api.md, Shape). */
const RETRY_AFTER_SECONDS = '30'

export const answerRefusal = (context: Context, refusal: ApiRefusal): Response => {
  const body: ApiErrorBody = {
    error: refusal.message,
    code: refusal.code,
    ...(refusal.scope ? { scope: refusal.scope } : {}),
  }
  if (refusal.status === 503) context.header('Retry-After', RETRY_AFTER_SECONDS)
  return context.json(body, refusal.status)
}
