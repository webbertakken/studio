// Rules: generation-queue.md (Ways in, Retry): a retried run fetches its inputs from the studio as it is now.
import { describe, expect, it } from 'vitest'
import { withRunInputsAt } from './runRole'

const ORIGIN = 'https://studio.takken.io'

describe('withRunInputsAt', () => {
  it("points a picture and a mask at the origin's run-input route", () => {
    const task = JSON.stringify({
      kind: 'image',
      initImageUrl: 'https://studio.minis.gg/playground/api/run-input/r1/picture',
      maskUrl: 'https://studio.minis.gg/playground/api/run-input/r1/mask',
    })

    expect(JSON.parse(withRunInputsAt(task, ORIGIN) ?? '')).toEqual({
      kind: 'image',
      initImageUrl: `${ORIGIN}/api/v1/playground/run-input/r1/picture`,
      maskUrl: `${ORIGIN}/api/v1/playground/run-input/r1/mask`,
    })
  })

  it('leaves other URLs, a current task and a task that is not JSON as they are', () => {
    const asset = JSON.stringify({ kind: 'image', initImageUrl: 'https://cdn.test/a/latest.webp' })
    const current = JSON.stringify({
      kind: 'svg',
      imageUrl: `${ORIGIN}/api/v1/playground/run-input/r2/picture`,
    })

    expect(withRunInputsAt(asset, ORIGIN)).toBe(asset)
    expect(withRunInputsAt(current, ORIGIN)).toBe(current)
    expect(withRunInputsAt('not json', ORIGIN)).toBe('not json')
    expect(withRunInputsAt(null, ORIGIN)).toBeNull()
  })
})
