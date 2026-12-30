import { constants } from 'node:fs'
import { mkdir, open, readFile, rename, rm, stat, writeFile } from 'node:fs/promises'
import { homedir } from 'node:os'
import { dirname, join, resolve } from 'node:path'
import { errorCode } from '../../src/shared/errorCode'
/**
 * The agent token file, `~/.secrets/studio-agent-token` or the one `STUDIO_TOKEN_FILE` names (docs/specs/015-studio/agent-access.md#the-studio-cli):
 * mode 600, written atomically, refreshed under an exclusive lock so two processes never trade
 * one refresh token twice (which would revoke it). It is never printed.
 */
import { isPlainObject, sleep, Text } from '../../src/shared/kernel'
import { StudioError } from './errors'

/** Where the agent token lives: the file `STUDIO_TOKEN_FILE` names, else one among the person's secrets. */
export const tokenPath = (env: Readonly<Record<string, string | undefined>>): string => {
  const named = Text.nonEmpty(env.STUDIO_TOKEN_FILE)
  return named === undefined ? join(homedir(), '.secrets', 'studio-agent-token') : resolve(named)
}

/** What the system answers where nothing can be written, as in a sandbox. */
const UNWRITABLE: ReadonlySet<unknown> = new Set(['EROFS', 'EACCES', 'EPERM'])

/** A lock older than this was left by a crashed process. */
const CLI_LOCK_STALE_MS = 30_000
const LOCK_WAIT_MS = 10_000
const LOCK_POLL_MS = 100

/** The token file's contents. */
export type StoredAgentToken = {
  readonly version: 1
  /** The studio the token was approved on; it is never sent to another. */
  readonly studio: string
  readonly tokenId: string
  readonly label: string
  readonly accessToken: string
  readonly accessExpiresAt: string
  readonly refreshToken: string
  readonly refreshExpiresAt: string
}

const isStored = (value: unknown): value is StoredAgentToken => {
  if (!isPlainObject(value)) return false
  const token = value
  return (
    token.version === 1 &&
    [
      'studio',
      'tokenId',
      'label',
      'accessToken',
      'accessExpiresAt',
      'refreshToken',
      'refreshExpiresAt',
    ].every((key) => typeof token[key] === 'string')
  )
}

export class TokenFile {
  readonly path: string

  constructor(path: string = tokenPath(process.env)) {
    this.path = path
  }

  /** The stored token, or null when there is none. Refuses a file others may read. */
  async read(): Promise<StoredAgentToken | null> {
    let mode: number
    try {
      mode = (await stat(this.path)).mode
    } catch (error) {
      if (errorCode(error) === 'ENOENT') return null
      throw error
    }
    if ((mode & 0o077) !== 0) {
      throw new StudioError('auth', `${this.path} is readable by others; nothing was sent`, {
        fix: `chmod 600 ${this.path}`,
      })
    }
    let parsed: unknown
    try {
      parsed = JSON.parse(await readFile(this.path, 'utf8'))
    } catch {
      parsed = null
    }
    if (!isStored(parsed)) {
      throw new StudioError('auth', `${this.path} is not an agent token file; nothing was sent`, {
        fix: `delete ${this.path}, or name another file in STUDIO_TOKEN_FILE; then yarn studio auth login`,
      })
    }
    return parsed
  }

  /**
   * Refuses a place that cannot take a token, before a person is asked to approve one: a folder that cannot be written
   * to, a file others may read, and a file that holds something else.
   */
  async prove(): Promise<void> {
    await this.read()
    const probe = `${this.path}.${process.pid}.tmp`
    await this.#inFolder(() => writeFile(probe, '', { mode: 0o600 }))
    await rm(probe)
  }

  /** Runs `work` in the token's folder, which is made when it is not there. */
  async #inFolder<T>(work: () => Promise<T>): Promise<T> {
    const folder = dirname(this.path)
    try {
      await mkdir(folder, { recursive: true, mode: 0o700 })
      return await work()
    } catch (error) {
      if (!UNWRITABLE.has(errorCode(error))) throw error
      throw new StudioError('auth', `Nothing can be written in ${folder}, so no token fits there`, {
        fix: 'STUDIO_TOKEN_FILE=<a file of your own, outside any repository> yarn studio auth login, and the same for every command after it',
      })
    }
  }

  /** Stores `token`: a temporary file of mode 600, renamed over the old one. */
  async write(token: StoredAgentToken): Promise<void> {
    await this.#inFolder(async () => {
      const temporary = `${this.path}.${process.pid}.tmp`
      await writeFile(temporary, `${JSON.stringify(token, null, 2)}\n`, { mode: 0o600 })
      await rename(temporary, this.path)
    })
  }

  /** Deletes the token file; true when there was one. */
  async remove(): Promise<boolean> {
    try {
      await rm(this.path)
      return true
    } catch (error) {
      if (errorCode(error) === 'ENOENT') return false
      throw error
    }
  }

  /** Runs `work` holding the file's exclusive lock (`<file>.lock`). */
  async withLock<T>(work: () => Promise<T>, now: () => number = Date.now): Promise<T> {
    const lock = `${this.path}.lock`
    const deadline = now() + LOCK_WAIT_MS
    for (;;) {
      try {
        const handle = await this.#inFolder(() =>
          open(lock, constants.O_CREAT | constants.O_EXCL | constants.O_WRONLY, 0o600),
        )
        await handle.close()
        break
      } catch (error) {
        if (errorCode(error) !== 'EEXIST') throw error
        const age = await stat(lock).then(
          (info) => now() - info.mtimeMs,
          () => 0,
        )
        if (age > CLI_LOCK_STALE_MS) {
          await rm(lock, { force: true })
          continue
        }
        if (now() > deadline) {
          throw new StudioError('conflict', `${lock} is held by another studio command`, {
            fix: `wait for it, or delete ${lock} if no studio command runs`,
          })
        }
        await sleep(LOCK_POLL_MS)
      }
    }
    try {
      return await work()
    } finally {
      await rm(lock, { force: true })
    }
  }
}
