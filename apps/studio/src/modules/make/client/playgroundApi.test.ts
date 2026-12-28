// Rules: playground.md (Image, Reading): a page reads the newest works, never the whole thread.
import { afterEach, describe, expect, it, vi } from 'vitest'
import { loadThread } from './playgroundApi'

const asked = async (chosenId?: string) => {
  const fetched = vi.fn<typeof fetch>(async () => Response.json({ images: [] }))
  vi.stubGlobal('fetch', fetched)
  await loadThread(chosenId)
  return fetched.mock.calls[0]?.[0]
}

afterEach(() => {
  vi.unstubAllGlobals()
})

describe('the thread a page reads', () => {
  it('is its newest pictures', async () => {
    expect(await asked()).toBe('/api/v1/playground/images?newest=60')
  })

  it('holds the picture the address names', async () => {
    expect(await asked('pic-1')).toBe('/api/v1/playground/images?newest=60&with=pic-1')
  })
})
