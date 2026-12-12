// Rules: public-api.md (Shape): a request names its project as `project`.
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import {
  OWNER_EMAIL,
  type StudioWorker,
  startStudioWorker,
} from '../../../test/worker/studioWorker'

let worker: StudioWorker
let cookie: string

beforeAll(async () => {
  worker = await startStudioWorker()
  cookie = await worker.signIn(OWNER_EMAIL)
})

afterAll(async () => {
  await worker.dispose()
})

describe.each(['sfx', 'music'])('the %s jobs', (module) => {
  it('lists a project by its `project` query', async () => {
    const response = await worker.request(`/api/v1/${module}/jobs?project=poker`, { cookie })
    expect(response.status).toBe(200)
    expect(await response.json()).toEqual({ jobs: [] })
  })

  it('refuses a list without a project', async () => {
    const response = await worker.request(`/api/v1/${module}/jobs?game=poker`, { cookie })
    expect(response.status).toBe(400)
    expect(await response.json()).toEqual({ error: 'project query parameter is required' })
  })

  it('refuses a generation without a project', async () => {
    const response = await worker.request(`/api/v1/${module}/generate`, {
      method: 'POST',
      cookie,
      body: JSON.stringify({ prompt: 'a door creaks', game: 'poker' }),
    })
    expect(response.status).toBe(400)
    expect(await response.json()).toEqual({ error: 'Project is required' })
  })
})
