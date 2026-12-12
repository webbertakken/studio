/**
 * Why a studio call failed, in a shape an agent can correct from
 * (docs/specs/015-studio/agent-access.md#the-studio-cli): what was wrong, one command that fixes it,
 * and the kind that decides the CLI's exit code.
 */
import { decodedBody, isPlainObject, type Decoder } from '../../src/shared/kernel'

export type StudioErrorKind =
  | 'usage'
  | 'notFound'
  | 'auth'
  | 'conflict'
  | 'rateLimited'
  | 'network'
  | 'unexpected'

export class StudioError extends Error {
  readonly kind: StudioErrorKind
  /** One command or step that fixes it, when there is one. */
  readonly fix: string | null
  /** The studio's HTTP status, for a refused request. */
  readonly status: number | null
  /** The studio's answer, for a refused request. */
  readonly body: unknown

  constructor(
    kind: StudioErrorKind,
    message: string,
    options: { fix?: string | null; status?: number | null; body?: unknown } = {},
  ) {
    super(message)
    this.name = 'StudioError'
    this.kind = kind
    this.fix = options.fix ?? null
    this.status = options.status ?? null
    this.body = options.body ?? null
  }
}

/** The kind of a refused request, from its status. */
const kindOfStatus = (status: number): StudioErrorKind => {
  if (status === 400 || status === 405 || status === 415 || status === 413) return 'usage'
  if (status === 401 || status === 403) return 'auth'
  if (status === 404 || status === 410) return 'notFound'
  if (status === 409) return 'conflict'
  if (status === 429) return 'rateLimited'
  if (status >= 500) return 'network'
  return 'unexpected'
}

const SIGN_IN = 'yarn studio auth login'

/** A refused request as a StudioError, with the studio's own words. */
export async function errorFromResponse(
  method: string,
  path: string,
  response: Response,
): Promise<StudioError> {
  const text = await response.text().catch(() => '')
  let body: unknown = text
  try {
    body = text ? JSON.parse(text) : null
  } catch {
    // Not JSON: keep the text.
  }
  const said =
    isPlainObject(body) && typeof body.error === 'string'
      ? body.error
      : text.slice(0, 200) || response.statusText
  const kind = kindOfStatus(response.status)
  const fix = response.status === 401 ? SIGN_IN : null
  return new StudioError(kind, `${method} ${path} -> ${response.status}: ${said}`, {
    fix,
    status: response.status,
    body,
  })
}

/**
 * An answer read through `decoder`, or a StudioError naming `what` was asked (`POST /path`) and
 * why its answer does not read: a misshapen answer is the failed call it is.
 */
export async function readAnswer<T>(
  response: Response,
  decoder: Decoder<T>,
  what: string,
): Promise<T> {
  const decoded = await decodedBody(response, decoder)
  if (decoded.ok) return decoded.value
  throw new StudioError('unexpected', `${what}: the answer does not read: ${decoded.reason}`, {
    status: response.status,
  })
}
