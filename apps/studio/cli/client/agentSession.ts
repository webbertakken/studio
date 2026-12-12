/**
 * An agent session: the access token from the token file, refreshed when it is within five minutes
 * of expiry, or after the studio refused it (docs/specs/015-studio/agent-access.md#agent-tokens).
 */

import {
  AGENT_REFRESH_MARGIN_MS,
  decodeAgentTokenGrant,
  type AgentTokenGrant,
} from '../../src/shared/agentAccess/index'
import { errorFromResponse, readAnswer, StudioError } from './errors'
import type { StoredAgentToken, TokenFile } from './tokenFile'

/** Where a studio client gets its bearer token. */
export type TokenSource = {
  get(): Promise<string>
  /** Called after the studio refused the token: the next `get` must not hand it out again. */
  invalidate?(): void
}

/** A fixed token: a local studio's development bypass, or a test. */
export const staticToken = (token: string): TokenSource => ({ get: async () => token })

const SIGN_IN = 'yarn studio auth login'

/** The token file's form of a grant. */
export const storedFrom = (studio: string, grant: AgentTokenGrant): StoredAgentToken => ({
  version: 1,
  studio,
  tokenId: grant.tokenId,
  label: grant.label,
  accessToken: grant.accessToken,
  accessExpiresAt: grant.accessExpiresAt,
  refreshToken: grant.refreshToken,
  refreshExpiresAt: grant.refreshExpiresAt,
})

export class AgentSession implements TokenSource {
  private readonly studio: string
  private readonly file: TokenFile
  private readonly fetchImpl: typeof fetch
  private readonly now: () => number
  private current: StoredAgentToken | null = null
  /** The access token the studio refused; never handed out again. */
  private refused: string | null = null

  constructor(options: {
    studio: string
    file: TokenFile
    fetchImpl?: typeof fetch
    now?: () => number
  }) {
    this.studio = options.studio
    this.file = options.file
    this.fetchImpl = options.fetchImpl ?? fetch
    this.now = options.now ?? Date.now
  }

  async get(): Promise<string> {
    const token = this.current ?? (await this.load())
    if (this.isFresh(token)) return token.accessToken
    return (await this.file.withLock(() => this.refreshLocked(), this.now)).accessToken
  }

  invalidate(): void {
    if (this.current) this.refused = this.current.accessToken
    this.current = null
  }

  /** The stored token, refreshed if needed: what `auth status` describes. */
  async token(): Promise<StoredAgentToken> {
    await this.get()
    return this.current ?? (await this.load())
  }

  private isFresh(token: StoredAgentToken): boolean {
    return (
      token.accessToken !== this.refused &&
      Date.parse(token.accessExpiresAt) - this.now() > AGENT_REFRESH_MARGIN_MS
    )
  }

  private async load(): Promise<StoredAgentToken> {
    const token = await this.file.read()
    if (!token) {
      throw new StudioError('auth', `Not signed in to ${this.studio}; nothing was sent`, {
        fix: SIGN_IN,
      })
    }
    if (token.studio !== this.studio) {
      throw new StudioError(
        'auth',
        `The agent token is for ${token.studio}, not ${this.studio}; nothing was sent`,
        { fix: `${SIGN_IN} --studio ${this.studio}` },
      )
    }
    this.current = token
    return token
  }

  /** Holding the lock: another process may have refreshed already, so read again first. */
  private async refreshLocked(): Promise<StoredAgentToken> {
    const latest = await this.load()
    if (this.isFresh(latest)) return latest
    if (Date.parse(latest.refreshExpiresAt) <= this.now()) {
      throw new StudioError('auth', 'The agent token expired; nothing was sent', { fix: SIGN_IN })
    }
    const path = '/api/v1/agents/tokens/refresh'
    let response: Response
    try {
      response = await this.fetchImpl(`${this.studio}${path}`, {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ refreshToken: latest.refreshToken }),
      })
    } catch (error) {
      throw new StudioError('network', `${this.studio} could not be reached: ${String(error)}`)
    }
    if (!response.ok) {
      const error = await errorFromResponse('POST', path, response)
      if (response.status === 401) await this.file.remove()
      throw error
    }
    const grant = await readAnswer(response, decodeAgentTokenGrant, `POST ${path}`)
    const next = storedFrom(this.studio, grant)
    await this.file.write(next)
    this.current = next
    this.refused = null
    return next
  }
}
