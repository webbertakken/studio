/**
 * Production's database for the scripts that look at it. They only read, with the Cloudflare token in
 * `~/.secrets/cloudflare-api-token`, so an agent needs no sign-in to the studio.
 */
import { readFile } from 'node:fs/promises'
import { homedir } from 'node:os'
import { join } from 'node:path'

const DATABASE_ID = 'd513ca5a-e4da-4bfd-a109-016294bac307'
const CLOUDFLARE = 'https://api.cloudflare.com/client/v4'

type Answer<Result> = {
  readonly success: boolean
  readonly errors: unknown
  readonly result: Result
}

export type ReadProduction = <Row>(sql: string, params?: readonly string[]) => Promise<Row[]>

export const openProduction = async (): Promise<ReadProduction> => {
  const token = (await readFile(join(homedir(), '.secrets', 'cloudflare-api-token'), 'utf8')).trim()

  const ask = async <Result>(path: string, init: RequestInit = {}): Promise<Result> => {
    const response = await fetch(`${CLOUDFLARE}${path}`, {
      ...init,
      headers: { authorization: `Bearer ${token}`, 'content-type': 'application/json' },
    })
    const answer: Answer<Result> = await response.json()
    if (!answer.success)
      throw new Error(`Cloudflare ${response.status}: ${JSON.stringify(answer.errors)}`)
    return answer.result
  }

  const [account] = await ask<{ readonly id: string }[]>('/accounts')
  if (!account) throw new Error('The Cloudflare token reads no account')

  return async <Row>(sql: string, params: readonly string[] = []): Promise<Row[]> => {
    const [answer] = await ask<{ readonly results: Row[] }[]>(
      `/accounts/${account.id}/d1/database/${DATABASE_ID}/query`,
      { method: 'POST', body: JSON.stringify({ sql, params }) },
    )
    return answer?.results ?? []
  }
}
