import { chmod, mkdir, mkdtemp, readdir, readFile, stat, utimes, writeFile } from 'node:fs/promises'
import { homedir, tmpdir } from 'node:os'
import { join, resolve } from 'node:path'
import { beforeEach, describe, expect, it } from 'vitest'
import { sleep } from '../../src/shared/kernel'
import { TokenFile, tokenPath, type StoredAgentToken } from './tokenFile'

const token: StoredAgentToken = {
  version: 1,
  studio: 'https://studio.test',
  tokenId: 't1',
  label: 'agent-cli',
  accessToken: 'msa_a',
  accessExpiresAt: '2026-10-04T13:00:00.000Z',
  refreshToken: 'msr_r',
  refreshExpiresAt: '2026-11-03T12:00:00.000Z',
}

let directory: string
let file: TokenFile
beforeEach(async () => {
  directory = await mkdtemp(join(tmpdir(), 'studio-token-'))
  file = new TokenFile(join(directory, 'secrets', 'studio-agent-token'))
})

describe('where the token lies', () => {
  it('is among the secrets of a person, or where STUDIO_TOKEN_FILE says', () => {
    expect(tokenPath({})).toBe(join(homedir(), '.secrets', 'studio-agent-token'))
    expect(tokenPath({ STUDIO_TOKEN_FILE: '' })).toBe(tokenPath({}))
    expect(tokenPath({ STUDIO_TOKEN_FILE: 'harbour/token' })).toBe(resolve('harbour/token'))
  })
})

describe('TokenFile', () => {
  it('reads nothing before a sign-in', async () => {
    expect(await file.read()).toBeNull()
  })

  it('writes the token readable by its owner only, and reads it back', async () => {
    await file.write(token)

    expect((await stat(file.path)).mode & 0o777).toBe(0o600)
    expect(await file.read()).toEqual(token)
  })

  it('refuses a file others may read', async () => {
    await file.write(token)
    await chmod(file.path, 0o644)

    await expect(file.read()).rejects.toMatchObject({ kind: 'auth', fix: `chmod 600 ${file.path}` })
  })

  it('refuses a file that is not a token file', async () => {
    await file.write(token)
    await writeFile(file.path, '{"nope":1}', { mode: 0o600 })

    await expect(file.read()).rejects.toMatchObject({
      kind: 'auth',
      fix: expect.stringContaining(`delete ${file.path}`) as unknown,
    })
  })

  it('takes a token where there is none yet, or an old one, and leaves nothing of the trial', async () => {
    await file.prove()
    await file.write(token)
    await file.prove()

    expect(await readdir(join(directory, 'secrets'))).toEqual(['studio-agent-token'])
    expect(await file.read()).toEqual(token)
  })

  it.each([
    ['a file others may read', 0o640, JSON.stringify(token)],
    ['a file that holds something else', 0o600, 'a diary'],
  ])('takes no token over %s', async (_, mode, text) => {
    await mkdir(join(directory, 'secrets'))
    await writeFile(file.path, text)
    await chmod(file.path, mode)

    await expect(file.prove()).rejects.toMatchObject({ kind: 'auth' })
    expect(await readFile(file.path, 'utf8')).toBe(text)
  })

  it('says how to name another file where nothing can be written', async () => {
    await mkdir(join(directory, 'secrets'), { mode: 0o500 })
    const refused = { kind: 'auth', fix: expect.stringMatching(/^STUDIO_TOKEN_FILE=/) as unknown }

    await expect(file.prove()).rejects.toMatchObject(refused)
    await expect(file.write(token)).rejects.toMatchObject(refused)
    await expect(file.withLock(async () => 'ran')).rejects.toMatchObject(refused)
  })

  it('removes the token once', async () => {
    await file.write(token)
    expect(await file.remove()).toBe(true)
    expect(await file.remove()).toBe(false)
  })

  it('runs one holder of the lock at a time', async () => {
    const order: string[] = []
    const hold = (name: string) =>
      file.withLock(async () => {
        order.push(`${name} in`)
        await sleep(30)
        order.push(`${name} out`)
      })

    await Promise.all([hold('a'), hold('b')])

    // Either may go first; the other waits for it to finish.
    const [first] = order[0]?.split(' ') ?? []
    const second = first === 'a' ? 'b' : 'a'
    expect(order).toEqual([`${first} in`, `${first} out`, `${second} in`, `${second} out`])
  })

  it('takes over a lock left by a crashed process', async () => {
    await file.write(token)
    const lock = `${file.path}.lock`
    await writeFile(lock, '')
    const old = new Date(Date.now() - 60_000)
    await utimes(lock, old, old)

    expect(await file.withLock(async () => 'ran')).toBe('ran')
    await expect(readFile(lock)).rejects.toMatchObject({ code: 'ENOENT' })
  })
})
