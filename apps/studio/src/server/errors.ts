import type { Context } from 'hono'
import type { ContentfulStatusCode } from 'hono/utils/http-status'
import type { ApiErrorBody, ApiErrorCode } from '../shared/apiErrors'

/** A refusal the API means to give: thrown anywhere in a route, answered as { error, code }. */
export class ApiRefusal extends Error {
  readonly status: ContentfulStatusCode
  readonly code: ApiErrorCode

  constructor(status: ContentfulStatusCode, code: ApiErrorCode, message: string) {
    super(message)
    this.name = 'ApiRefusal'
    this.status = status
    this.code = code
  }
}

export const refuse = (
  status: ContentfulStatusCode,
  code: ApiErrorCode,
  message: string,
): never => {
  throw new ApiRefusal(status, code, message)
}

export const answerRefusal = (context: Context, refusal: ApiRefusal): Response => {
  const body: ApiErrorBody = { error: refusal.message, code: refusal.code }
  if (refusal.code === 'unavailable') context.header('Retry-After', '30')
  return context.json(body, refusal.status)
}
