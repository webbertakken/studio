// Rules: architecture.md (Sign in for development): the first sign-ins of a fresh studio, made at once (the five
// widths of an end-to-end run), each sign in as the one person they name.
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { OWNER_EMAIL, type StudioWorker, startStudioWorker } from '../../test/worker/studioWorker'

let worker: StudioWorker

beforeAll(async () => {
  worker = await startStudioWorker()
})

afterAll(() => worker.dispose())

describe('sign in for development', () => {
  it('signs in every one of five first sign-ins made at once, as one person', async () => {
    const answers = await Promise.all(
      Array.from({ length: 5 }, async () =>
        worker.request('/api/v1/development/sign-in', {
          method: 'POST',
          body: JSON.stringify({ email: OWNER_EMAIL }),
        }),
      ),
    )
    expect(answers.map((answer) => answer.status)).toEqual([200, 200, 200, 200, 200])
    const { results } = await worker.env.STUDIO_DB.prepare('SELECT id FROM user WHERE email = ?')
      .bind(OWNER_EMAIL)
      .all()
    expect(results).toHaveLength(1)
  })
})
