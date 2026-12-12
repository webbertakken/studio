// Rules: public-api.md (Asset reads): a finished job's file is named for listings, never a private one.
import { describe, expect, it } from 'vitest'
import { resultPathOf } from './queue'

const job = { gameId: 'adhoc', kind: 'image', id: 'j1', status: 'done', resultExt: 'webp' }

describe('resultPathOf', () => {
  it('names the latest file of a finished job', () => {
    expect(resultPathOf(job)).toBe('/api/v1/generation/assets/adhoc/image/j1/latest.webp')
  })

  it('names nothing for an unfinished job or one stored before the extension was kept', () => {
    expect(resultPathOf({ ...job, status: 'claimed' })).toBeNull()
    expect(resultPathOf({ ...job, resultExt: null })).toBeNull()
  })
})
