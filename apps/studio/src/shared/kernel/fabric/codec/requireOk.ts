/** Anything that answers with an HTTP status: a `Response`, on any runtime. */
export type StatusAnswer = { readonly ok: boolean; readonly status: number }

/**
 * A call the server answered with a status outside 2xx: the one failure a client throws for an
 * answer it does not read further, carrying `status` for the caller that routes on it.
 */
export class HttpStatusError extends Error {
  override readonly name = 'HttpStatusError'
  readonly status: number

  constructor(what: string, status: number) {
    super(`${what} failed: HTTP ${status}`)
    this.status = status
  }
}

/**
 * The answer when it is ok, or throws `HttpStatusError('<what> failed: HTTP <status>')`: the status
 * check before `requireDecodedBody` reads the body, for a client that reads a refusal's status only.
 */
export function requireOk<Answer extends StatusAnswer>(answer: Answer, what: string): Answer {
  if (!answer.ok) throw new HttpStatusError(what, answer.status)
  return answer
}
