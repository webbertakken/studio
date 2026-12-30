// Rules: worker-pool.md, "A machine stays with its model".
import { describe, expect, it } from 'vitest'
import { ModelStay, MOST_STAY_MS } from './modelStay'

const SONG = 'song-model'
const PICTURE = 'picture-model'

describe('ModelStay', () => {
  it('begins at the offer of the first job made', () => {
    expect(ModelStay.after(undefined, SONG, 1_000)).toEqual({ model: SONG, since: 1_000 })
  })

  it('counts from the first job of a row', () => {
    const first = ModelStay.after(undefined, SONG, 1_000)

    expect(ModelStay.after(first, SONG, 90_000)).toEqual({ model: SONG, since: 1_000 })
  })

  it('begins anew with a job of another model', () => {
    const song = ModelStay.after(undefined, SONG, 1_000)

    expect(ModelStay.after(song, PICTURE, 90_000)).toEqual({ model: PICTURE, since: 90_000 })
  })

  it('names its model for MOST_STAY_MS, and none after', () => {
    const stay = ModelStay.after(undefined, SONG, 1_000)

    expect(ModelStay.modelAt(stay, 1_000 + MOST_STAY_MS - 1)).toBe(SONG)
    expect(ModelStay.modelAt(stay, 1_000 + MOST_STAY_MS)).toBeNull()
  })

  it('names no model for a machine that made nothing yet', () => {
    expect(ModelStay.modelAt(undefined, 1_000)).toBeNull()
  })
})
